// The erasure of the stores of the ingest by document, by document and by person: what each removes and rewrites, and in which order. By
// project there is nothing to write here: the worker deletes a project marked deleted, the stores' keys reaching core.projects
// (deletions.ts, tools/db/deletes.sql). BY DOCUMENT: its row locked first and deleted, its rows taken by the keys, the writes they named
// retired where no row names them any more, its upkeep asked. BY PERSON,
// as the masker asks it, by her tags and the keys the masker hands, which the core never derives: the project's erasure mark moved first, so that no
// writer that masked before the erasure writes after it (sealedIngestFacts.ts, erasureMarkHeld); her documents locked before the catalog's versions and
// their rows, as a deletion takes them, so that an erasure and a commit or a deletion wait for each other rather than deadlock; a record of which she is
// the only subject gone, every other row rewritten without her and what is derived of its texts cleared, a chat's thread's among them; every bound the
// schema puts on a text kept, [REDACTED] counted as one, so that an erasure fails on no row the schema admitted. storeErasure.test.ts holds each rule; the
// erasure's runner calls it (services/core/src/worker/erasureRunner.ts), and the inventory says what reaches the rest (erasureInventory.ts).

import { and, asc, eq, exists, inArray, isNotNull, isNull, not, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { REDACTED, TIER12_TYPES, parseTags, tagAt, tier12Tag } from '../../../../packages/gbtag/src/index.ts';
import { MAX_CONTENT_UNITS, STEP_PART_BYTES, alone, recordLines, type TextInPlace } from '../../../../packages/masker-wire/src/index.ts';
import { DESCRIPTION_MAX, NAME_MAX } from '../../../../packages/surface/src/schemas/projects.ts';
import {
    API_KEY_NAME_MAX, APP_NAME_MAX, conversationMessages, documents, entityIdentity, erasureMarks, ingestJobs, memories, passageLexicon, passages, projects, recordParticipants, recordTypes,
    recordVectors, tableLines, urlWritings, vocabularyUnits, writtenAsOne,
} from '../schema/index.ts';
import { UNIT_MOST_ENTRIES } from '../schema/clear-vocabulary.ts';
import { NAME_TYPES } from '../schema/columns.ts';
import { cellsOf, placesOf } from '../ingest/document/cut.ts';
import { handlesOf, isNameTag, isPersonTag } from '../ingest/document/derived.ts';
import { namedByType, namesBeside, typedAttribution } from '../ingest/document/subjects.ts';
import { lexicalText, spaceKeyOf } from '../search/lexical.ts';
import { VERSION_INCOMPLETE, idsOf, retireUnnamed } from './documentStages.ts';
import { changesGone, changesRewritten, tombstonesOf, unlinkedChanges } from './documentChanges.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { anyOf, overlaps } from './listParameter.ts';
import { tagsOfColumn } from './nameTags.ts';
import { ATTEMPTS, inTransaction, triedAgain } from './postgresError.ts';
import { ErasureMarkMissing, erasureLine } from './sealedIngestFacts.ts';
import { batchAdded, keyed, requestKeyed } from './stepAsks.ts';
import { createdBy, withdrawUnnamed } from './createdTypes.ts';
import { NOTHING_TAKEN, counterMoved, derivedWrites, retireDerived, walkHeld, type MemoryPlace, type Taken, type WalkCounted } from './derivedAnswers.ts';
import { tagEntity } from './clearMaterial.ts';
import { askUpkeep, upkeepAsk, type UpkeepAsked } from './upkeep.ts';
import type { SessionProof } from '../session/ports.ts';
import {
    ADMINISTERING_CALLER, administrationCallerCte, administrationCallerOf, CALLER_COLUMNS, instant, type AdministrationCaller, type AdministrationCallerRow,
} from './administration.ts';

/** Who is erased, in which project: the masker's handles of a person. */
export type PersonErasure = {
    readonly projectId: string;
    /** Her identities' tags, Tier 1 and 2 of gbtag/1: a person's tag, and any other identity the masker knows as hers. */
    readonly tags: readonly string[];
    /** The erasure keys of the names of hers a profile left in clear (ek1_). */
    readonly erasureKeys: readonly string[];
    /** The pieces' keys (ec1_) the masker answered for her names: their words', which go with the names, and padding keys no row holds. */
    readonly pieceKeys: readonly string[];
};

/**
 * A text the masker rewrote: every name of hers left in clear written [REDACTED], the keys of the pieces of the names still in clear in it,
 * and the entries of every phrase and every word it shows in clear (core.vocabulary_units), each once.
 */
export type RewrittenText = { readonly text: string; readonly pieceKeys: readonly string[]; readonly entries: readonly string[] };

/**
 * The masker's rewrite of a row's texts, which knows her names where the core does not: each text in order, read in its place in its document, [REDACTED]
 * for each name of hers that touches it and nothing else, so that none grows by the schema's measure; another's whole name of `others`, the keys not hers of the
 * row or of its document read whole, left whole; and, of an `unkeyed` row, which no key of hers says holds her, a form in small letters.
 */
export type ClearFormsRewrite = (texts: readonly TextInPlace[], others: readonly string[], unkeyed: boolean) => Promise<readonly RewrittenText[]>;

/** A table of the texts an administrator writes of a project (ADMINISTERED). */
export type AdministeredTable = 'projects' | 'clusters' | 'apps' | 'api_keys';

/**
 * Where a reading of the project's texts found a name of hers that no key says (erasureReading.ts), for the next erasure of her rows to take: the
 * documents, read whole, the threads' messages by their keys, the held pages by their jobs, and the rows of an administrator's texts by their keys.
 */
export type FoundUnkeyed = {
    readonly documents: readonly string[]; readonly messages: ReadonlyArray<readonly [clusterId: string, conversationId: string, position: number]>; readonly pages: readonly string[];
    readonly administered: ReadonlyArray<readonly [table: AdministeredTable, key: string]>;
};
export const NOTHING_FOUND: FoundUnkeyed = Object.freeze({ documents: [], messages: [], pages: [], administered: [] });

/** A table of the texts an administrator writes: its rows' key, and each text's column with the most its writer bounds it to. */
export type Administered = { readonly table: AdministeredTable; readonly key: string; readonly texts: ReadonlyArray<{ readonly column: string; readonly most: number }> };

/**
 * The texts an administrator writes of a project, which no masking reads and no mark stamps, by table, each with its most -- a creation's, or its
 * column's CHECK --, past which her name rewritten in it leaves it [REDACTED] whole.
 */
export const ADMINISTERED: readonly Administered[] = [
    { table: 'projects', key: 'project_id', texts: [{ column: 'project_name', most: NAME_MAX }] },
    { table: 'clusters', key: 'cluster_id', texts: [{ column: 'cluster_name', most: NAME_MAX }, { column: 'description', most: DESCRIPTION_MAX }] },
    { table: 'apps', key: 'app_id', texts: [{ column: 'name', most: APP_NAME_MAX }] },
    { table: 'api_keys', key: 'key_id', texts: [{ column: 'name', most: API_KEY_NAME_MAX }] },
];

/** A row of ADMINISTERED as read: its key, and its texts in their order. */
export type AdministeredRow = { readonly key: string; readonly texts: ReadonlyArray<string | null> };

/** `of`'s rows of `projectId` that `which` keeps, `then` after it, each text a column of its own. */
export async function administeredRows(db: Executor, of: Administered, projectId: string, which: SQL, then: SQL = sql``): Promise<AdministeredRow[]> {
    const read = await db.execute<Record<string, string | null>>(sql`SELECT x.${sql.identifier(of.key)} AS key,
    ${sql.join(of.texts.map(({ column }, i) => sql`x.${sql.identifier(column)} AS ${sql.identifier(`t${i}`)}`), sql`, `)} FROM core.${sql.identifier(of.table)} x
    WHERE x.project_id = ${projectId} AND ${which}${then}`);
    return read.map((row) => ({ key: String(row.key), texts: of.texts.map((_, i) => row[`t${i}`] ?? null) }));
}

/** `of`'s next `rows` rows of `projectId` past the key `after`, in their keys' order: a page of a reading of the project's texts, or of a keeping's. */
export function administeredPage(db: Executor, of: Administered, projectId: string, after: string, rows: number): Promise<AdministeredRow[]> {
    const key = sql`x.${sql.identifier(of.key)}`;
    return administeredRows(db, of, projectId, sql`${key} > ${after}`, sql` ORDER BY ${key} LIMIT ${rows}`);
}

/** What an erasure did, by store; and what the others lose, each value once, by its tag. */
export type PersonErasureReport = {
    /** The project's erasure mark it moved to: a writer that read an older one writes nothing it masked (sealedIngestFacts.ts, erasureMarkHeld); null with no project. */
    readonly mark: number | null;
    /** When it moved it, its transaction's instant by the database's clock: a message written since is no older (erasureReading.ts); null with no project. */
    readonly markedAt: string | null;
    /** The rows that went: the records of which she was the only subject, written or in flight, every participant row that went -- hers, those of her records --, her forms. */
    readonly deleted: { readonly records: number; readonly participants: number; readonly forms: number };
    readonly rewritten: {
        /** The messages of a chat's threads that named her, each rewritten in its row. */
        readonly messages: number;
        readonly documents: number; readonly passages: number; readonly tableLines: number; readonly records: number; readonly participants: number;
        /** The versions of the catalog's types whose text held a name of hers. */
        readonly types: number;
        /** The rows whose texts an administrator wrote held a name of hers (ADMINISTERED). */
        readonly administered: number;
    };
    /**
     * Her handles the erasure found in the rows, which it wrote [REDACTED] or the masker rewrote, or which went with their rows; and, where
     * the masker rewrote the catalog's text or an administrator's, every key of hers, the masker not saying which of her names it found there.
     */
    readonly redacted: { readonly tags: readonly string[]; readonly erasureKeys: readonly string[] };
    /** The values of which she was the only subject, gone with her. */
    readonly valuesHers: readonly string[];
    /** The values nobody owned of the rows that held her, gone with her: what the others lose. */
    readonly valuesUnowned: readonly string[];
    /** What the records of which she was the only subject took from the others as they went: their values of no person, their participant rows not hers. */
    readonly lostWithRecords: { readonly values: readonly string[]; readonly participants: number };
    /** The keys of a brief's maps, or of the maps inside a unit key's fields, that, rewritten, were one the map already held: the entry went, its value with it. */
    readonly keysMerged: number;
    /** The names the catalog's types whose name held hers were given, and the number of fields so renamed: their records followed. */
    readonly renamed: { readonly types: readonly string[]; readonly fields: number };
    /**
     * The writes whose last rows went with her, by their namespaces, in their order: the derived writes of the records she was the only
     * subject of and the writes of her held pages, that no row names any more, retired with their dictionaries.
     */
    readonly retired: readonly string[];
    /** The held pages of the documents that held her, and those whose masked request named her -- a tag of hers, or a key --, ended refused, masked_before_an_erasure. */
    readonly pagesEnded: number;
    /** The transactions it took: 1, or more where a document had to be locked first, or Postgres broke a deadlock or refused a serialization. */
    readonly attempts: number;
    /** The passages it rewrote, their vectors cleared with their text: what the identity step's archives were computed from. */
    readonly vectorsCleared: ReadonlyArray<{ readonly documentId: string; readonly ordinal: number }>;
    /** The Spaces whose passages it rewrote, by id, each once in order: their BM25 indexes rebuilt by the upkeep it asks (erasureUpkeep). */
    readonly spacesTouched: readonly string[];
    /**
     * The Spaces whose passages' or records' vectors it cleared or deleted, by id, each once in order: their partitions vacuumed, their
     * indexes cleaned, by the upkeep it asks (erasureUpkeep), once no snapshot older than its transaction is there, a Space of records alone
     * as one whose words changed.
     */
    readonly vectorSpaces: readonly string[];
    /**
     * The writes of the rows it rewrote or deleted and every derived write masked from one of them, by their namespaces, each once, in
     * order, none it retired: their dictionaries may seal her forms -- a derived write's, whatever its rows kept of the texts it masked --,
     * which the masker seals again without her.
     */
    readonly writes: readonly string[];
};

/** What two passes of an erasure's stores' step did, `before` and then `after`, which took the rows a writer left between the two, as one. */
export function reportsMerged(before: PersonErasureReport, after: PersonErasureReport): PersonErasureReport {
    const once = (a: readonly string[], b: readonly string[]): string[] => [...new Set([...a, ...b])].sort();
    const [was, is] = [before.rewritten, after.rewritten];
    const cleared = new Map([...before.vectorsCleared, ...after.vectorsCleared].map((p) => [`${p.documentId}/${p.ordinal}`, p]));
    return {
        mark: after.mark, markedAt: after.markedAt,
        deleted: {
            records: before.deleted.records + after.deleted.records, participants: before.deleted.participants + after.deleted.participants, forms: before.deleted.forms + after.deleted.forms,
        },
        rewritten: {
            documents: was.documents + is.documents, passages: was.passages + is.passages, tableLines: was.tableLines + is.tableLines, records: was.records + is.records,
            participants: was.participants + is.participants, types: was.types + is.types, messages: was.messages + is.messages, administered: was.administered + is.administered,
        },
        redacted: { tags: once(before.redacted.tags, after.redacted.tags), erasureKeys: once(before.redacted.erasureKeys, after.redacted.erasureKeys) },
        valuesHers: once(before.valuesHers, after.valuesHers), valuesUnowned: once(before.valuesUnowned, after.valuesUnowned),
        lostWithRecords: { values: once(before.lostWithRecords.values, after.lostWithRecords.values), participants: before.lostWithRecords.participants + after.lostWithRecords.participants },
        keysMerged: before.keysMerged + after.keysMerged,
        renamed: { types: once(before.renamed.types, after.renamed.types), fields: before.renamed.fields + after.renamed.fields },
        retired: once(before.retired, after.retired), pagesEnded: before.pagesEnded + after.pagesEnded, attempts: before.attempts + after.attempts,
        vectorsCleared: [...cleared.values()], spacesTouched: once(before.spacesTouched, after.spacesTouched), vectorSpaces: once(before.vectorSpaces, after.vectorSpaces),
        writes: once(before.writes, after.writes),
    };
}

/**
 * What an erasure does with each store's columns, each classified (storeErasure.test.ts): `text`, `json`, `cells` rewritten; `handles`,
 * her taken out; `unit`, gone where it held her; `identifier`, a catalog's name, renamed where hers; `derived`, cleared; `key`, gone where hers;
 * `none`, no person; `owner`, a writer's or an actor's id, left to their own erasure.
 */
export type ErasureClass = 'text' | 'json' | 'cells' | 'handles' | 'unit' | 'identifier' | 'derived' | 'key' | 'owner' | 'none';
export const ERASURE_COLUMNS: { readonly [table: string]: { readonly [column: string]: ErasureClass } } = {
    documents: {
        project_id: 'none', cluster_id: 'none', document_id: 'none', owner_kind: 'none', owner_id: 'owner', source_doc: 'none', received_version: 'none',
        version: 'none', stage: 'none', source_fingerprint: 'none', erasure_mark: 'none', records_mark: 'none', space_publication: 'owner', brief: 'json', typed_records: 'json',
        document_period: 'none', document_period_label: 'text', tags: 'handles', erasure_keys: 'handles', piece_keys: 'handles', value_subjects: 'handles',
        personal_tags: 'handles', created_at: 'none',
        // The write a brief names, what its stage 3 wrote of the tables' lines and left of its records, and what stage 2 left of its brief:
        // an erasure by person leaves each as it is -- the namespace a key of the write whose dictionary holds the brief's forms, which stays
        // named for the erasure's runner to reseal without hers, the coverage and the residues counts --, no person written into any; the
        // erasure by document takes the row, and retires the write with its dictionary where no row names it any more.
        brief_ns: 'none', coverage: 'none', records_residue: 'none', brief_residue: 'none',
        // The receipt's order folded into the row: the pages admitted, the version open and its pages left, the newest version's
        // ticket -- a count, the client's id of a version, a count and a ticket --, no person written into any.
        admitted_order: 'none', open_version: 'none', open_pages: 'none', received_ticket: 'none',
        // The document's session: its id, minted, no person written into it; the names its pages proposed, which every erasure clears on
        // the documents it locks, the masker's later pages of them read against the registry again.
        session_id: 'none', session_known: 'derived',
        // Its Space's key, computed of its project and its Space: no person in it, as in the rows that name it.
        space_key: 'none',
        // The version's receipt and who wrote it: an instant, a ticket, two words, a host's digest and a zone's minutes, no person written into any.
        version_at: 'none', version_ticket: 'none', speaker: 'none', source: 'none', host: 'none', zone: 'none',
        // The day it says it was issued and the day its statements were made, whether the row states it and whether it is attested: dates and flags.
        issued: 'none', stated_day: 'none', day_stated: 'none', day_attested: 'none',
        // The memory its version replaces, by the core's id, the version read and why: an id, a count and a word, no person written into any.
        replaces_document: 'none', replaces_version: 'none', replaces_because: 'none',
        // Whether its writes held the project's mandate and whether it is a copy: flags, no person written into them; the key that wrote it, an actor's id.
        administered: 'none', writer_key: 'owner', copied: 'none',
        // The categories its masking left in clear and when a change of the profile withheld it: names of categories and an instant.
        masked_off: 'none', withheld_at: 'none',
    },
    passages: {
        project_id: 'none', document_id: 'none', version: 'none', ordinal: 'none', page: 'none', text: 'text', is_table: 'none', tags: 'handles',
        erasure_keys: 'handles', piece_keys: 'handles', value_subjects: 'handles', mention_lookup: 'handles', personal_tags: 'handles',
        // The values of other writes its values copy, and its copies: a copy goes as the value it copies went (copiesOf).
        copied_from: 'handles', copied_as: 'handles',
        // The page's write the passage was masked in: an erasure by person leaves it named, for the erasure's runner to reseal that
        // write's dictionary without her forms; the erasure by document takes the passage, and retires the write with its dictionary
        // where no row names it any more.
        tier3_ns: 'none',
        // Its document's Space's key, which its words name it by: no person in it.
        space_key: 'none',
    },
    table_lines: { project_id: 'none', document_id: 'none', table_no: 'none', line_no: 'none', page: 'none', ordinal: 'none', cells: 'cells' },
    passage_lexicon: {
        space_key: 'none', project_id: 'none', cluster_id: 'none', document_id: 'none', ordinal: 'none', owner_kind: 'none', owner_id: 'owner',
        space_publication: 'owner', lexicon: 'text', embedding_model: 'derived', embedding: 'derived', source: 'none', withheld_at: 'none',
    },
    // A record's vector, of its statement and fields, cleared where either changed; its key the record's.
    record_vectors: { space_key: 'none', project_id: 'none', cluster_id: 'none', memory_id: 'none', embedding_model: 'derived', embedding: 'derived' },
    written_as_one: { project_id: 'none', document_id: 'none', version: 'none', long_form: 'key', short_form: 'key' },
    record_participants: {
        project_id: 'none', cluster_id: 'none', memory_id: 'none', ordinal: 'none', participant: 'key', role: 'text', role_period: 'none',
        role_period_label: 'text',
    },
    record_types: {
        // A type's name and its fields' names, and the documents and members that name its fields, renamed where a name held hers; its
        // description, its fields' descriptions and their defaults' texts rewritten; its id, minted, no person in it; its creator's
        // namespace a writer's id, left to its own erasure, the creator's kind, document and class no person's, a version's state none.
        project_id: 'none', type_name: 'identifier', version: 'none', origin: 'none', standard: 'identifier', description: 'text', fields: 'json',
        unit_key: 'identifier', personal_values: 'identifier', period: 'identifier', created_at: 'none', type_id: 'none', succession: 'none',
        subject: 'identifier', reference: 'identifier', common_order: 'none', created_by_kind: 'none', created_by: 'owner', created_by_document: 'none',
        created_by_class: 'none', state: 'none',
    },
    memories: {
        // Every record's address and its life: no person is written into them; its writer's and its deleter's ids, and its publication,
        // which names its writer, theirs; its type, a name of the catalog, renamed with its type.
        project_id: 'none', cluster_id: 'none', memory_id: 'none', owner_kind: 'none', owner_id: 'owner', memory_type: 'identifier',
        space_publication: 'owner', created_at: 'none', deleted_at: 'none', deleted_by: 'owner', expire_at: 'none', deletion_claim: 'none', withheld_at: 'none',
        // The columns of core.memories a record of a document writes: its statement and fields, rewritten as its contract's texts
        // are, a field's name renamed where it held hers; its anchors, its tags again, her handles taken out; its vector and stamp, made of
        // its statement and fields, in core.record_vectors. And its write's namespace, an id: a record that stays keeps it named, for
        // the erasure's runner to reseal that write's dictionary without her; a record that goes takes its name with it, and a write no row
        // names any more is retired with its dictionary in the erasure's transaction.
        content: 'text', extracted_fields: 'json', entity_anchors: 'handles', tier3_ns: 'none',
        // The record's contract.
        type_version: 'none', type_id: 'none', document_id: 'none', document_version: 'none', source_fingerprint: 'none', passage_ordinal: 'none', evidence: 'text',
        evidence_span: 'derived', event_period: 'none', event_period_label: 'text', unit_key: 'unit', value_subjects: 'handles', tags: 'handles',
        erasure_keys: 'handles', piece_keys: 'handles', erasure_mark: 'none',
        // Its mark, a word; the fields an end or a correction acts on, a correction's wrong values rewritten as its fields are, a name renamed.
        asserts: 'none', mark_fields: 'json',
        // Its Space's key, computed of its project and its Space, which its vector names it by: no person in it; what its version is, a word.
        space_key: 'none', source: 'none',
        // A typed record's place and digest, of masked lines: no person in it; its digest taken where its lines are rewritten.
        record_mac: 'derived',
    },
    conversation_messages: {
        // A message's place, its turn's operation, F, speaker and the rows its reply showed: no person written into them; its turn's actor,
        // a writer's id, theirs.
        project_id: 'none', cluster_id: 'none', conversation_id: 'none', position: 'none', role: 'none', family_id: 'none', speaker: 'none', actor_kind: 'none',
        actor_id: 'owner', idempotency_key_digest: 'none', request_fingerprint: 'none', shown: 'none', created_at: 'none',
        // Its texts rewritten as a passage's, its values hers by its attribution with them, an answer's member and its citing them, and with
        // a turn's text its entries; its handles, pairs and attribution without hers; an answer's results and its released answer, sealed
        // where the core cannot rewrite them, cleared. Its turn's write's namespace stays named, for the erasure's runner to reseal its
        // dictionary without her names and values.
        text: 'text', answer: 'json', tags: 'handles', erasure_keys: 'handles', piece_keys: 'handles', mention_lookup: 'handles', value_subjects: 'handles',
        entries: 'derived', results: 'derived', released: 'derived', tier3_ns: 'none', source_writes: 'none', source_versions: 'none', source_facts: 'none',
        source_types: 'none',
    },
};

/** A value's attribution, as value_subjects holds it (services/core/db/value_subjects_ok.sql). */
type Attribution = Record<string, readonly string[] | 'nobody' | 'unowned'>;

/**
 * A row's handles and values after her: what stays of them, the value tags to write [REDACTED] -- hers and the unowned ones --, and the
 * values of no person, which stay where the row stays.
 */
type Reattributed = {
    readonly tags: string[]; readonly erasureKeys: string[]; readonly attribution: Attribution | null;
    readonly hers: readonly string[]; readonly unowned: readonly string[]; readonly nobody: readonly string[]; readonly redacted: readonly string[];
};

/** The types of the names that are a subject: a person's and an organization's, and no place's. */
const SUBJECT_TYPES: readonly string[] = NAME_TYPES.filter((type) => type !== 'LOCATION');

/**
 * A subject a record keeps, beside her: a person -- a person's tag, or the erasure key of a person left in clear -- or an organization (the row
 * goes where she is its only subject, a person or an organization), and the tag of a place that is the name of one (`asPlaces`, subjectsAsPlaces).
 * A place, an e-mail address, a phone, an identifier or a domain is no subject: a locator, or a value, which may well be hers.
 */
function isSubject(handle: string, asPlaces: ReadonlySet<string>): boolean {
    return SUBJECT_TYPES.some((type) => handle.startsWith(`[${type}_`)) || handle.startsWith('ek1_') || asPlaces.has(handle);
}

/**
 * Of the tags of places that `texts` hold, those whose name the project's registry holds as a person's or an organization's: a name has one id
 * whatever its type, and a row written off a card's words alone keeps the type they gave it (nameTags.ts).
 */
async function subjectsAsPlaces(tx: Transaction, projectId: string, texts: readonly string[]): Promise<ReadonlySet<string>> {
    const places = new Set(texts.flatMap((text) => parseTags(text).flatMap((tag) => (tag.kind === 'tier12' && tag.type === 'LOCATION' ? [tag.id] : []))));
    const subjects = await tx.select({ id: entityIdentity.entityId }).from(entityIdentity).where(and(eq(entityIdentity.projectId, projectId),
        anyOf(entityIdentity.entityId, [...places]), inArray(entityIdentity.entityType, [...SUBJECT_TYPES])));
    return new Set(subjects.map(({ id }) => tier12Tag('LOCATION', id)));
}

/**
 * A row whose text holds a name of hers that no key says, as the masker found (hersAmong): `beside` a tag or a participant of hers, which says the
 * row is hers; or `alone`, nothing else saying so: the form goes, a word there perhaps, and nothing else -- no value of the row, and not the record.
 */
type FoundByText = { readonly byText?: 'beside' | 'alone' };

/**
 * A row's attribution as her erasure reads it: a value written as nobody's is hers where it stands with her alone. A write's model is asked for persons, so what belongs
 * to one whose name was read as a place's or an organization's is nobody's to it, as a company's figures are. Whom it stands with says the type, by its personal values
 * (`byType`, namedByType), or else the row's `texts` (namesBeside), but where they name another place or organization: a company's figure stands anywhere, beside its
 * contact's name too, and a company may be read as a place. Every other name is then a person's, whom the model could have named. Where a person's tag of hers is
 * beside it too, the model saw her, and its word stands; and of a row that holds another's name in clear nothing is told, since no tag shows where.
 */
function standingWithHer(row: { readonly valueSubjects: unknown; readonly erasureKeys: readonly string[] }, texts: readonly string[], erasure: PersonErasure,
    byType: ReadonlyMap<string, readonly string[]> = new Map()): unknown {
    const entries = Object.entries(row.valueSubjects as Attribution | null ?? {});
    const hers: readonly string[] = erasure.tags.filter((tag) => isNameTag(tag) && !isPersonTag(tag));
    if (!entries.some(([, entry]) => entry === 'nobody') || !texts.some((text) => hers.some((tag) => text.includes(tag)))
        || row.erasureKeys.some((key) => !erasure.erasureKeys.includes(key))) return row.valueSubjects;
    const another = handlesOf(texts).tags.some((tag) => isNameTag(tag) && !isPersonTag(tag) && !hers.includes(tag));
    return Object.fromEntries(entries.map(([value, entry]) => {
        const names = entry === 'nobody' ? byType.get(value) ?? (another ? [] : namesBeside(value, texts)) : [];
        return [value, names.length > 0 && names.every((name) => hers.includes(name)) ? names : entry];
    }));
}

/**
 * A row's lists and attribution without her. Its values are read off its texts, `texts`, and off its attribution: a value whose entry names her
 * alone is hers; one with no entry, marked unowned, or of a NULL attribution is unowned; both go with her. A shared value
 * keeps its other subjects; one of no person stays. A passage's occurrence a record places is told by that record (withoutOccurrences).
 */
function reattributed(row: { tags: string[]; erasureKeys: string[]; valueSubjects: unknown } & FoundByText, texts: readonly string[], erasure: PersonErasure): Reattributed {
    const handles = new Set([...erasure.tags, ...erasure.erasureKeys]);
    const attributed = row.valueSubjects !== null && row.valueSubjects !== undefined;
    const entries = attributed ? row.valueSubjects as Attribution : {};
    if (row.byText === 'alone') return { tags: row.tags, erasureKeys: row.erasureKeys, attribution: attributed ? entries : null, hers: [], unowned: [], nobody: [], redacted: [] };
    const values = new Set<string>(Object.keys(entries));
    for (const text of texts) for (const tag of parseTags(text)) if (tag.kind === 'tier3') values.add(text.slice(tag.start, tag.end));
    const hers: string[] = [];
    const unowned: string[] = [];
    const nobody: string[] = [];
    const attribution: Attribution = {};
    for (const value of values) {
        const entry = entries[value];
        if (entry === undefined || entry === 'unowned') {
            unowned.push(value);
        } else if (entry === 'nobody') {
            nobody.push(value);
            attribution[value] = entry;
        } else {
            const others = entry.filter((subject) => !handles.has(subject));
            if (others.length === 0) hers.push(value);
            else attribution[value] = others;
        }
    }
    return {
        tags: row.tags.filter((tag) => !erasure.tags.includes(tag)), erasureKeys: row.erasureKeys.filter((key) => !erasure.erasureKeys.includes(key)),
        attribution: attributed ? attribution : null, hers, unowned, nobody, redacted: [...hers, ...unowned],
    };
}

/**
 * A row's keys of pieces after her: of a row the masker rewrote, those of its own the masker handed back as still in clear in its texts,
 * and no other; of a row it did not read, all of them where another name in clear is left, whose words hers may share -- a surname, two
 * persons' --, and else none of hers.
 */
function piecesAfter(row: { pieceKeys: string[] }, erasureKeysAfter: readonly string[], kept: ReadonlySet<string> | null, erasure: PersonErasure): string[] {
    if (kept !== null) return row.pieceKeys.filter((key) => kept.has(key));
    if (erasureKeysAfter.length > 0) return row.pieceKeys;
    const hers = herPieces(erasure);
    return row.pieceKeys.filter((key) => !hers.has(key));
}

/** Her piece keys as a set, made once an erasure: a name's are as many as a canonical makes at the most (PersonErasure.pieceKeys). */
const HER_PIECES = new WeakMap<PersonErasure, ReadonlySet<string>>();
function herPieces(erasure: PersonErasure): ReadonlySet<string> {
    const known = HER_PIECES.get(erasure);
    if (known !== undefined) return known;
    const made = new Set(erasure.pieceKeys);
    HER_PIECES.set(erasure, made);
    return made;
}

/** `(a, b)` among the pairs, read as two arrays in one parameter each, `b`'s of its column's type: no pair holds no row. */
function pairIn(a: AnyColumn, b: AnyColumn, bType: 'text' | 'int4', pairs: ReadonlyArray<readonly [string, string | number]>): SQL {
    return sql`(${a}, ${b}) IN (SELECT * FROM unnest(${sql.param(pairs.map((p) => p[0]))}::pg_catalog.text[], ${sql.param(pairs.map((p) => p[1]))}::pg_catalog.${sql.raw(bType)}[]))`;
}

/** A text with every one of `tags` written [REDACTED]. */
function withoutTags(text: string, tags: readonly string[]): string {
    let out = text;
    for (const tag of tags) out = out.replaceAll(tag, REDACTED);
    return out;
}

/** Which objects of a JSON document hold data in their keys, rewritten as its strings are, by their keys' path from the root, an array's
 * elements under its key. Below the root every key is data, a writer keying maps by a tag or a name: a brief's roles by party, defined terms
 * and votes, a map as a unit key's field's value. The root's keys are the shape a CHECK reads, a brief's six (documents_brief_chk) and a unit
 * key's fields' names (memories_unit_key_chk), never rewritten, for a broken shape refuses the erasure whole on a row the schema admitted: a
 * field's name that held hers is renamed, in the catalog with its records (catalogAfter), in a record whose version lacks it (recordAfter). */
type DataKeys = (path: readonly string[]) => boolean;
const BELOW_ROOT: DataKeys = (path) => path.length > 0;

/** Every string of a JSON document and the keys `keys` says are data, each key before its value, in the order `withStrings` writes them. */
function stringsOf(value: unknown, keys: DataKeys, into: string[] = [], path: readonly string[] = []): string[] {
    if (typeof value === 'string') into.push(value);
    else if (Array.isArray(value)) for (const v of value) stringsOf(v, keys, into, path);
    else if (value !== null && typeof value === 'object') {
        const data = keys(path);
        for (const [k, v] of Object.entries(value)) {
            if (data) into.push(k);
            stringsOf(v, keys, into, [...path, k]);
        }
    }
    return into;
}

/** A JSON document with its strings and the keys `keys` says are data replaced, in `stringsOf`'s order. A key rewritten into one its
 * object already holds -- "[REDACTED]", from an erasure before this one or another of hers -- goes into it: the entry the object held
 * under that key stays, the rewritten one's value goes, and `merged` is told, so that the loss is counted. The object is built
 * by Object.fromEntries, which defines each key as its own, so that a key named `__proto__` stays a key. */
function withStrings(value: unknown, next: () => string, merged: () => void, keys: DataKeys, path: readonly string[] = []): unknown {
    if (typeof value === 'string') return next();
    if (Array.isArray(value)) return value.map((v) => withStrings(v, next, merged, keys, path));
    if (value !== null && typeof value === 'object') {
        const data = keys(path);
        const entries = Object.entries(value).map(([k, v]) => {
            const key = data ? next() : k;
            return { kept: key === k, key, value: withStrings(v, next, merged, keys, [...path, k]) };
        });
        // The keys the rewrite left as they were first, then the rewritten ones, each into a key no entry holds.
        const held = new Set<string>();
        const out: Array<[string, unknown]> = [];
        for (const e of [...entries.filter((x) => x.kept), ...entries.filter((x) => !x.kept)]) {
            if (held.has(e.key)) {
                merged();
            } else {
                held.add(e.key);
                out.push([e.key, e.value]);
            }
        }
        return Object.fromEntries(out);
    }
    return value;
}

/** A brief without the parties that are she: a party whose role is the person goes whole. */
function withoutHerParties(brief: unknown, handles: ReadonlySet<string>): unknown {
    if (brief === null || typeof brief !== 'object' || Array.isArray(brief)) return brief;
    const parties = (brief as { parties?: unknown }).parties;
    if (!Array.isArray(parties)) return brief;
    return { ...brief, parties: parties.filter((p) => !(p !== null && typeof p === 'object' && handles.has(String((p as { tag?: unknown }).tag)))) };
}

/** The masker's answer to `texts` (ClearFormsRewrite), one for each, or the call's failure. */
async function answered(texts: readonly TextInPlace[], others: readonly string[], unkeyed: boolean, rewriteClear: ClearFormsRewrite): Promise<readonly RewrittenText[]> {
    const done = await rewriteClear(texts, others, unkeyed);
    if (done.length !== texts.length) throw new Error(`the masker rewrote ${done.length} texts of ${texts.length}`);
    return done;
}

/** Keys as a call carries them, each in UTF-8 and the comma after it. */
const bytesOf = (keys: readonly string[]): number => keys.reduce((n, key) => n + Buffer.byteLength(JSON.stringify(key), 'utf8') + 1, 0);

/**
 * `asked` in their order, a part a call: texts of at most MAX_CONTENT_UNITS characters together, the words beside them counted, what one text of the wire may
 * hold, and of at most STEP_PART_BYTES of what each carries beside it (`beside`); or one.
 */
export function inCalls<A extends { readonly place: TextInPlace }>(asked: readonly A[], beside: (one: A) => number = () => 0): A[][] {
    const parts: A[][] = [];
    let [units, bytes] = [Infinity, 0];
    for (const one of asked) {
        const own = one.place.before.length + one.place.text.length + one.place.after.length;
        const more = beside(one);
        if (units + own > MAX_CONTENT_UNITS || bytes + more > STEP_PART_BYTES) {
            parts.push([]);
            [units, bytes] = [0, 0];
        }
        parts.at(-1)!.push(one);
        [units, bytes] = [units + own, bytes + more];
    }
    return parts;
}

/**
 * `rewriteClear` with the other names of a call within a part: past STEP_PART_BYTES, each text asked first beside none, which leaves as it was every text no name of
 * hers stands in, beside whatever names (remembering); each other one rewritten beside those of them a stretch of it reads (`beside`, which hands them in parts). Its
 * answers in the order asked.
 */
export function narrowedOthers(rewriteClear: ClearFormsRewrite, beside: RewriteBeside): ClearFormsRewrite {
    return async (texts, others, unkeyed) => {
        if (bytesOf(others) <= STEP_PART_BYTES) return rewriteClear(texts, others, unkeyed);
        const done = [...await answered(texts, [], unkeyed, rewriteClear)];
        const changed = texts.flatMap((place, at) => (done[at]!.text === place.text ? [] : [at]));
        const read = changed.length === 0 ? [] : await beside(changed.map((at) => texts[at]!), (send) => send(others), unkeyed);
        if (read.length !== changed.length) throw new Error(`the masker rewrote ${read.length} texts of ${changed.length}`);
        changed.forEach((at, i) => { done[at] = read[i]!; });
        return done;
    };
}

/**
 * `rewriteClear`, each text asked once in its place for the same other names, keyed or not, in as few calls as hold them (inCalls): what it answered
 * is handed back where it is asked again, and, of a text it left as it was, where it is asked beside more names too, since a name more can only
 * leave more of it.
 */
function remembering(rewriteClear: ClearFormsRewrite): ClearFormsRewrite {
    // Each set of other names once, whichever list holds it, and each list read once: a directory's is as long as its names, and every text of it is asked beside it.
    const sets = new Map<string, ReadonlySet<string>>();
    const lists = new WeakMap<readonly string[], ReadonlySet<string>>();
    const setOf = (others: readonly string[]): ReadonlySet<string> => {
        let set = lists.get(others);
        if (set === undefined) {
            const key = [...others].sort().join();
            set = sets.get(key) ?? new Set(others);
            sets.set(key, set);
            lists.set(others, set);
        }
        return set;
    };
    const known = new Map<string, Map<ReadonlySet<string>, RewrittenText>>();
    return async (texts, others, unkeyed) => {
        const beside = setOf(others);
        const within = new Map<ReadonlySet<string>, boolean>();
        const isWithin = (fewer: ReadonlySet<string>): boolean => {
            const is = within.get(fewer) ?? [...fewer].every((key) => beside.has(key));
            within.set(fewer, is);
            return is;
        };
        const asked = texts.map((place) => ({ key: JSON.stringify([unkeyed, place.before, place.text, place.after]), place }));
        const answerOf = ({ key, place }: typeof asked[number]): RewrittenText | undefined => {
            const answers = known.get(key);
            return answers?.get(beside) ?? [...answers ?? []].find(([fewer, answer]) => answer.text === place.text && isWithin(fewer))?.[1];
        };
        const unknown = new Map(asked.filter((one) => answerOf(one) === undefined).map((one) => [one.key, one]));
        for (const call of inCalls([...unknown.values()])) {
            for (const [i, answer] of (await answered(call.map(({ place }) => place), others, unkeyed, rewriteClear)).entries()) {
                const { key } = call[i]!;
                known.set(key, (known.get(key) ?? new Map<ReadonlySet<string>, RewrittenText>()).set(beside, answer));
            }
        }
        return asked.flatMap((one) => answerOf(one) ?? []);
    };
}

/**
 * The texts of a row, each in its place, rewritten: her tags and the value tags that go written [REDACTED], and, where the row holds a name of
 * hers in clear (`clear`, clearOf's), the masker's rewrite of all of them, `read`, with the keys of the pieces it hands back as still in clear
 * in them, `kept`; both null where the masker did not read the row.
 */
async function rewrite(places: readonly TextInPlace[], tags: readonly string[], clear: Clear | null, rewriteClear: ClearFormsRewrite): Promise<{
    texts: string[]; kept: ReadonlySet<string> | null; read: readonly RewrittenText[] | null;
}> {
    const tagged = places.map((place) => ({ ...place, text: withoutTags(place.text, tags) }));
    if (clear === null || tagged.length === 0) return { texts: tagged.map(({ text }) => text), kept: null, read: null };
    const read = await answered(tagged, clear.others, clear.unkeyed, rewriteClear);
    return { texts: read.map((d) => d.text), kept: new Set(read.flatMap((d) => d.pieceKeys)), read };
}

/**
 * The entries of what `stored`, the texts of a row its unit covers, show in clear as the masker rewrote them, `read`: a text it rewrote that
 * the row keeps otherwise, a name renamed or a map's key gone into another, gives none.
 */
function shownBy(read: readonly RewrittenText[], stored: readonly string[]): string[] {
    const texts = new Set(stored);
    return read.filter((r) => texts.has(r.text)).flatMap((r) => r.entries);
}

/**
 * The unit of texts the masker rewrote, by its owner, as they show from now on (`shown`): what it counted and they still show, counted; what
 * else they show -- a phrase its stage kept apart, a word cut out of a longer one -- apart, so that no count rises and the two vouch for the
 * texts whole, within a unit's bound. But of a unit whose entries say that a record's key shows a word, which no text gives and go here, what it
 * kept apart is counted from then on, the lines of those keys, by which a filter knows that a row may show one (services/masker/src/pipeline/
 * recordKeys.ts, keyEntries). A type's version's with its rewrite, `renamed`, in one statement, whose end checks the key of its name.
 */
async function unitRewritten(tx: Transaction, owner: SQL | undefined, shown: readonly string[],
    renamed?: { readonly version: Parameters<Transaction['with']>[0]; readonly to: string }): Promise<void> {
    const counted = sql`(${vocabularyUnits.entries} || CASE WHEN EXISTS (SELECT FROM pg_catalog.unnest(${vocabularyUnits.entries}) AS e(entry) WHERE e.entry LIKE '2word%')
        THEN ${vocabularyUnits.uncounted} ELSE '{}' END)`;
    await (renamed === undefined ? tx : tx.with(renamed.version)).update(vocabularyUnits).set({
        ...(renamed === undefined ? {} : { typeName: renamed.to }),
        entries: sql`ARRAY(SELECT pg_catalog.unnest(${counted}) INTERSECT SELECT pg_catalog.unnest(s.entries))`,
        uncounted: sql`ARRAY(SELECT pg_catalog.unnest(s.entries) EXCEPT SELECT pg_catalog.unnest(${counted}) LIMIT ${sql.raw(String(UNIT_MOST_ENTRIES))})`,
    }).from(sql`(SELECT ${sql.param([...shown])}::pg_catalog.text[] AS entries) AS s`).where(owner);
}

/** Whether a row holds a name of hers in clear: one of her erasure keys among its own. */
function holdsClear(row: { readonly erasureKeys: readonly string[] }, erasure: PersonErasure): boolean {
    return row.erasureKeys.some((key) => erasure.erasureKeys.includes(key));
}

/** What her rewrite of a row reads its texts by: the keys of its other names whole in clear, which it leaves whole, and whether a key of hers is on it. */
type Clear = { readonly others: readonly string[]; readonly unkeyed: boolean };

/** That of a row that holds a name of hers in clear, by its key or found by its text; of another, null. */
function clearOf(row: { readonly erasureKeys: readonly string[] } & FoundByText, erasure: PersonErasure): Clear | null {
    const unkeyed = row.byText !== undefined;
    return unkeyed || holdsClear(row, erasure) ? { others: row.erasureKeys.filter((key) => !erasure.erasureKeys.includes(key)), unkeyed } : null;
}

/**
 * The records she was found in, split: those of which she is the only subject, which go, and the others, one found by its text alone among them,
 * rewritten; and, of one that stays, the participant rows that are not hers (`theirs`), whose roles are rewritten. A record's subjects: those its
 * handles name, by its CHECKs and its writer's contract, and its participant rows', read too in case its tags left one out.
 */
function partition<R extends { clusterId: string; memoryId: string; tags: string[]; erasureKeys: string[] } & FoundByText,
    P extends { clusterId: string; memoryId: string; participant: string }>(records: readonly R[], participants: readonly P[], handles: ReadonlySet<string>,
    asPlaces: ReadonlySet<string>) {
    const byRecord = new Map<string, P[]>();
    for (const p of participants) gather(byRecord, recordKey(p), [p]);
    const of = (r: R): readonly P[] => byRecord.get(recordKey(r)) ?? [];
    const goes = (r: R): boolean => r.byText !== 'alone' && [...r.tags, ...r.erasureKeys, ...of(r).map((p) => p.participant)]
        .filter((handle) => isSubject(handle, asPlaces)).every((subject) => handles.has(subject));
    const alone = records.filter(goes);
    return { alone, kept: records.filter((r) => !goes(r)), withAlone: alone.flatMap(of), theirs: (r: R) => of(r).filter((p) => !handles.has(p.participant)) };
}

/** What an erasure writes of a row, what went of its values, and the entries its unit's texts show after the masker's rewrite, null with none. */
type After<T> = { readonly set: T; readonly values: Reattributed; readonly shown: readonly string[] | null };

/**
 * A typed write's record in flight as its erasure reads it: the passage it cites, its lines as its third stage states them, the values that go
 * with her; whether she is its only subject, and its values of no person, which go with it (`alone`, `nobody`).
 */
export type InFlight = {
    readonly passage: number | null; readonly lines: string; readonly holds: ReadonlySet<string>; readonly goes: ReadonlySet<string>;
    readonly alone: boolean; readonly nobody: readonly string[]; readonly named: boolean;
};

/** The masker's marks of a passage a typed write's records in flight cite, and its erasure keys, which its stage 3 gives each such record. */
type PassageMarks = { readonly personalTags: readonly string[]; readonly erasureKeys: readonly string[] };

/**
 * Her values among a typed write's records in flight, as their stage 3 will attribute them (subjects.ts, typedAttribution), each record's apart --
 * of one that names her, those hers and those nobody owns, which go as a written record's do (recordAfter), the record too where its handles and
 * keys name her alone (records.ts, typedRows) --; one that names her not keeps its values; and each record's lines, its version's fields in order.
 */
function inFlightValues(records: ReadonlyArray<{ readonly fields?: unknown; readonly passage?: unknown }>, typedOf: TypedOf | null,
    marks: ReadonlyMap<number, PassageMarks>, erasure: PersonErasure, asPlaces: ReadonlySet<string>) {
    const hers = new Set<string>();
    const unowned = new Set<string>();
    const fieldsInOrder = (typedOf?.fields ?? []).map((name) => ({ name }));
    const each = records.map((record): InFlight => {
        const fields = record.fields !== null && typeof record.fields === 'object' ? record.fields as Readonly<Record<string, unknown>> : {};
        const passage = typeof record.passage === 'number' ? record.passage : null;
        const lines = recordLines(fields, fieldsInOrder).text;
        const texts = stringsOf(fields, NO_KEYS);
        const holds = new Set(texts.flatMap((text) => parseTags(text).filter((tag) => tag.kind === 'tier3').map((tag) => text.slice(tag.start, tag.end))));
        const named = texts.some((text) => parseTags(text).some((tag) => tag.kind === 'tier12' && erasure.tags.includes(text.slice(tag.start, tag.end))));
        if (!named) return { passage, lines, holds, goes: new Set(), alone: false, nobody: [], named };
        const cited = passage === null ? undefined : marks.get(passage);
        const attributed = { ...typedAttribution(fields, typedOf?.personalValues, cited?.personalTags ?? []), erasureKeys: cited?.erasureKeys ?? [] };
        const valueSubjects = standingWithHer(attributed, texts, erasure, namedByType(typedOf?.personalValues, fields));
        const after = reattributed({ tags: [], erasureKeys: [], valueSubjects }, texts, erasure);
        for (const v of after.hers) hers.add(v);
        for (const v of after.unowned) unowned.add(v);
        const subjects = [...texts.flatMap((text) => parseTags(text).filter((tag) => tag.kind === 'tier12').map((tag) => text.slice(tag.start, tag.end))),
            ...cited?.erasureKeys ?? []].filter((handle) => isSubject(handle, asPlaces));
        const alone = subjects.every((subject) => erasure.tags.includes(subject) || erasure.erasureKeys.includes(subject));
        return { passage, lines, holds, goes: new Set(after.redacted), alone, nobody: alone ? after.nobody : [], named };
    });
    return { hers, unowned, each };
}

/** The version of a typed write's records in flight, as an erasure reads it in its project's catalog: its personal values and its fields' names in their order. */
type TypedOf = { readonly personalValues: unknown; readonly fields: readonly string[] };

/**
 * A document after her: its brief's strings and the keys of its maps and its period's label rewritten, a party that is she gone, her
 * handles and values out; and a typed write's records in flight, each value its stage 3 writes rewritten as the brief's strings are, her
 * values among them out too (inFlightValues), one of her alone gone, each left at its place in the write, which its digest binds.
 */
async function documentAfter(d: {
    brief: unknown; documentPeriodLabel: string | null; tags: string[]; erasureKeys: string[]; pieceKeys: string[]; valueSubjects: unknown; personalTags: string[];
    typedRecords: unknown; typedOf: TypedOf | null; typedMarks: ReadonlyMap<number, PassageMarks>;
} & FoundByText, erasure: PersonErasure, handles: ReadonlySet<string>, asPlaces: ReadonlySet<string>, rewriteClear: ClearFormsRewrite) {
    const typed = typedRecordsOf(d);
    const own = reattributed(d, [...stringsOf(d.brief, BELOW_ROOT), d.documentPeriodLabel ?? ''], erasure);
    // A row found by its text alone names her by no tag, and so does none of its records: nothing is read of them as hers.
    const flight = typed === null ? null : inFlightValues(typed.records, d.typedOf, d.typedMarks, erasure, asPlaces);
    const hers = [...new Set([...own.hers, ...flight?.hers ?? []])];
    const unowned = [...new Set([...own.unowned, ...flight?.unowned ?? []])].filter((value) => !hers.includes(value));
    const after: Reattributed = { ...own, hers, unowned, redacted: [...hers, ...unowned] };
    const brief = withoutHerParties(d.brief, handles);
    // Each record's values its own: one of hers another record of the write holds too stays there (inFlightValues).
    const typedStrings = typed === null ? [] : typed.records.flatMap((record, k) => stringsOf(record, NO_KEYS).map((text) => withoutTags(text, [...flight!.each[k]!.goes])));
    const { texts: all, kept, read } = await rewrite([...stringsOf(brief, BELOW_ROOT), d.documentPeriodLabel ?? '', ...typedStrings].map(alone),
        [...erasure.tags, ...own.redacted], clearOf(d, erasure), rewriteClear);
    const typedTexts = all.slice(all.length - typedStrings.length);
    const texts = all.slice(0, all.length - typedStrings.length);
    const label = texts.pop() ?? null;
    let j = 0;
    let i = 0;
    let keysMerged = 0;
    const each = flight?.each ?? [];
    const set = {
        brief: d.brief === null ? null : withStrings(brief, () => texts[i++] ?? '', () => { keysMerged += 1; }, BELOW_ROOT),
        documentPeriodLabel: d.documentPeriodLabel === null ? null : label,
        tags: after.tags, erasureKeys: after.erasureKeys, pieceKeys: piecesAfter(d, after.erasureKeys, kept, erasure), valueSubjects: after.attribution,
        // A value written [REDACTED] is in the brief no more, and its mark goes with it.
        personalTags: d.personalTags.filter((tag) => !after.redacted.includes(tag)),
        typedRecords: typed === null ? null : { ...typed, records: leftInPlace(macsVoided(typed.records, withStrings(typed.records, () => typedTexts[j++] ?? '', () => {}, NO_KEYS)), each) },
    };
    // Her records alone in flight went, as written ones do: counted, with their values of no person.
    const taken = each.filter((record) => record.alone);
    return { set, values: after, keysMerged, shown: read && shownBy(read, [...stringsOf(set.brief, BELOW_ROOT), label ?? '']), taken: taken.length,
        lost: taken.flatMap((record) => record.nobody) } satisfies After<typeof set> & { keysMerged: number; taken: number; lost: readonly string[] };
}

/**
 * Records in flight rewritten, without those of her alone, `each` (inFlightValues): each left with its place in its write, which its digest binds
 * (records.ts, typedRows), where one before it went; none left is no write, which its stage 3 ends so (documentStages.ts, STAGE_ENDS.taken).
 */
function leftInPlace(records: unknown, each: readonly InFlight[]): unknown {
    const all = records as ReadonlyArray<Record<string, unknown>>;
    if (!each.some((record) => record.alone)) return all;
    return all.flatMap((record, k) => (each[k]?.alone === true ? [] : [{ ...record, place: typeof record.place === 'number' ? record.place : k }]));
}

/** A document's typed records in flight, as its row holds them; none where it holds none. */
function typedRecordsOf(d: { readonly typedRecords: unknown }): { readonly records: ReadonlyArray<{ readonly fields?: unknown; readonly passage?: unknown }> } | null {
    return d.typedRecords as { readonly records: ReadonlyArray<{ readonly fields?: unknown; readonly passage?: unknown }> } | null;
}

/** Each document's typed records in flight, as its erasure reads them (inFlightValues), by its id. */
function flightsOf(docs: ReadonlyArray<{ readonly documentId: string; readonly typedRecords: unknown; readonly typedOf: TypedOf | null;
    readonly typedMarks: ReadonlyMap<number, PassageMarks> }>, erasure: PersonErasure, asPlaces: ReadonlySet<string>): ReadonlyMap<string, readonly InFlight[]> {
    return new Map(docs.flatMap((d) => {
        const typed = typedRecordsOf(d);
        return typed === null ? [] : [[d.documentId, inFlightValues(typed.records, d.typedOf, d.typedMarks, erasure, asPlaces).each] as const];
    }));
}

/**
 * A record that cites a passage, as the passage's rewrite tells a value's occurrences apart: its stretch of the passage's text, in UTF-16 units,
 * and the values there that go with her; or, a record of hers no stretch places (start -1), the values of hers it holds.
 */
export type Cited = { readonly start: number; readonly end: number; readonly goes: ReadonlySet<string> };

/**
 * A record written that cites a passage, as an erasure reads it: where its evidence stands, by code points, its evidence and its statement, how
 * it attributes its values, and whether it is a typed write's, its lines cut across passages where they are long (pieceHolder).
 */
export type CitingRecord = {
    readonly documentId: string | null; readonly passageOrdinal: number | null; readonly evidenceSpan: string | null; readonly evidence?: string | null;
    readonly content?: string | null; readonly valueSubjects: unknown; readonly tags: string[]; readonly erasureKeys: string[]; readonly typed?: boolean;
};

/** Where `piece` stands in `text`, once: its one stretch, or none where it stands nowhere or twice. */
function onceIn(text: string, piece: string | null | undefined): readonly [number, number] | null {
    if (piece === null || piece === undefined || piece === '') return null;
    const at = text.indexOf(piece);
    return at < 0 || text.indexOf(piece, at + 1) >= 0 ? null : [at, at + piece.length];
}

/**
 * The records that cite the passage `p`, written and in flight, each with its stretch and the values that go with her there: a written record's by
 * its evidence's span, or its evidence found once where an erasure took the span, its attribution where it names her; one in flight's by its lines
 * (inFlightValues); one of hers neither places, with no stretch; a piece of one record's lines alone, a long record's cut, that record's (piecesOf).
 */
export function citedIn(p: { readonly documentId: string; readonly ordinal: number; readonly text: string }, written: readonly CitingRecord[],
    flight: readonly InFlight[], erasure: PersonErasure): Cited[] {
    const unitsAt: number[] = [0];
    for (const char of p.text) unitsAt.push(unitsAt[unitsAt.length - 1]! + char.length);
    const cited: Cited[] = [...piecesOf(p, written, flight, erasure)];
    for (const r of written) {
        if (r.documentId !== p.documentId || r.passageOrdinal !== p.ordinal) continue;
        const names = r.tags.some((tag) => erasure.tags.includes(tag)) || r.erasureKeys.some((key) => erasure.erasureKeys.includes(key));
        const span = r.evidenceSpan === null ? null : /^\[(\d+),(\d+)\)$/.exec(r.evidenceSpan);
        const stretch = span !== null && Number(span[2]) < unitsAt.length ? [unitsAt[Number(span[1])]!, unitsAt[Number(span[2])]!] as const : onceIn(p.text, r.evidence);
        // Its values by its stretch, or, placed nowhere, by its own statement: never another record's of the passage.
        const texts = stretch === null ? [r.content ?? r.evidence ?? ''] : [p.text.slice(stretch[0], stretch[1])];
        const goes: ReadonlySet<string> = names ? new Set(reattributed(r, texts, erasure).redacted) : new Set();
        if (stretch !== null) cited.push({ start: stretch[0], end: stretch[1], goes });
        else if (goes.size > 0) cited.push({ start: -1, end: -1, goes });
    }
    for (const record of flight) {
        if (record.passage !== p.ordinal) continue;
        const stretch = onceIn(p.text, record.lines);
        if (stretch !== null) cited.push({ start: stretch[0], end: stretch[1], goes: record.goes });
    }
    return cited;
}

/**
 * The record of whose lines the passage `p` is a piece, as a long record's cut leaves it: the record its document started last by `p` -- the written
 * ones and those in flight, by the passage each cites; one started in `p` read past its head line --, where its lines hold `p`'s text and it alone
 * does; whether it names her, and its values that go with her there.
 */
function pieceHolder(p: { readonly documentId: string; readonly ordinal: number; readonly text: string }, written: readonly CitingRecord[],
    flight: readonly InFlight[], erasure: PersonErasure): { readonly hers: boolean; readonly goes: ReadonlySet<string> } | null {
    const names = (r: CitingRecord) => r.tags.some((tag) => erasure.tags.includes(tag)) || r.erasureKeys.some((key) => erasure.erasureKeys.includes(key));
    const before = [
        ...written.filter((r) => r.typed === true && r.documentId === p.documentId && r.passageOrdinal !== null && r.passageOrdinal <= p.ordinal).map((r) => ({
            at: r.passageOrdinal!, lines: r.content ?? '', hers: names(r), goes: () => (names(r) ? new Set(reattributed(r, [p.text], erasure).redacted) : new Set<string>()),
        })),
        ...flight.filter((record) => record.passage !== null && record.passage <= p.ordinal)
            .map((record) => ({ at: record.passage!, lines: record.lines, hers: record.named, goes: () => record.goes })),
    ];
    const last = Math.max(-1, ...before.map((r) => r.at));
    const text = last === p.ordinal ? p.text.replace(/^[a-z][a-z0-9_]* [1-9][0-9]*\n/u, '') : p.text;
    const holders = before.filter((r) => r.at === last && r.lines.includes(text));
    return text === '' || holders.length !== 1 ? null : { hers: holders[0]!.hers, goes: holders[0]!.goes() };
}

/** The record of whose lines the passage is a piece (pieceHolder), cited by the passage's whole text. */
function piecesOf(p: { readonly documentId: string; readonly ordinal: number; readonly text: string }, written: readonly CitingRecord[],
    flight: readonly InFlight[], erasure: PersonErasure): Cited[] {
    const holder = pieceHolder(p, written, flight, erasure);
    return holder === null ? [] : [{ start: 0, end: p.text.length, goes: holder.goes }];
}

/**
 * A passage's text with the occurrences of its values that go written [REDACTED]: one within a record's stretch by the records there, which keep it
 * where any of them names it not as hers; one within none by the passage's own attribution, `goes`, as a row's -- one occurrence its subjects'
 * together --, or, a value standing more than once, where a record of hers that holds it as hers stands in no stretch known (citedIn).
 */
export function withoutOccurrences(text: string, goes: ReadonlySet<string>, cited: readonly Cited[]): string {
    let out = text;
    const unplaced = cited.filter((c) => c.start < 0);
    const tags = parseTags(text).filter((tag) => tag.kind === 'tier3');
    const standing = new Map<string, number>();
    for (const tag of tags) standing.set(text.slice(tag.start, tag.end), (standing.get(text.slice(tag.start, tag.end)) ?? 0) + 1);
    for (const tag of tags.reverse()) {
        const value = text.slice(tag.start, tag.end);
        const over = cited.filter((c) => c.start >= 0 && c.start <= tag.start && tag.end <= c.end);
        const went = over.length > 0 ? over.every((c) => c.goes.has(value))
            : goes.has(value) || (standing.get(value)! > 1 && unplaced.some((c) => c.goes.has(value)));
        if (went) out = out.slice(0, tag.start) + REDACTED + out.slice(tag.end);
    }
    return out;
}

/** How many times `value` stands in `text`. */
const occurrences = (text: string, value: string): number => text.split(value).length - 1;

/** A line of a passage's table, as its row holds it. */
type TableLine = { readonly documentId: string; readonly tableNo: number; readonly lineNo: number; readonly cells: readonly string[] };

/**
 * The lines of a passage's table after a rewriting of its `text`, each read off it as its first stage read it (cut.ts, cellsOf), since a rewriting
 * leaves every line's end and every cell's separator where it stands; and whether a line's cells changed. A row past the text's lines, which no
 * first stage writes, keeps none of its cells.
 */
function linesAfter(text: string, own: readonly TableLine[]): Array<TableLine & { readonly cells: string[]; readonly changed: boolean }> {
    const lines = text.split('\n');
    return own.map((l, n) => {
        const line = lines[n];
        const cells = line === undefined ? l.cells.map(() => REDACTED) : cellsOf(line);
        return { documentId: l.documentId, tableNo: l.tableNo, lineNo: l.lineNo, cells, changed: JSON.stringify(cells) !== JSON.stringify(l.cells) };
    });
}

/**
 * A passage after her, read in its `place`, and the lines of its table, `own`: its text rewritten, her handles out, and each occurrence of a value
 * that goes with her, by the records that cite it there (`cited`, citedIn) or else by its own attribution; what went counted, and no other.
 */
async function passageAfter(p: {
    documentId: string; ordinal: number; text: string; tags: string[]; erasureKeys: string[]; pieceKeys: string[]; valueSubjects: unknown; mentionLookup: unknown;
    personalTags: string[]; copiedFrom: string[]; copiedAs: string[];
} & FoundByText, place: TextInPlace, own: readonly TableLine[], cited: readonly Cited[], erasure: PersonErasure, rewriteClear: ClearFormsRewrite) {
    const own_ = reattributed(p, [p.text], erasure);
    const { texts, kept, read } = await rewrite([{ ...place, text: withoutOccurrences(place.text, new Set(own_.redacted), cited) }], erasure.tags, clearOf(p, erasure),
        rewriteClear);
    const text = texts[0] ?? p.text;
    // A value counted where an occurrence of it went, a mark and a copy's place where none is left.
    const went = own_.redacted.filter((value) => occurrences(text, value) < occurrences(p.text, value) || occurrences(p.text, value) === 0);
    const gone = went.filter((value) => !text.includes(value));
    const after: Reattributed = { ...own_, hers: own_.hers.filter((v) => went.includes(v)), unowned: own_.unowned.filter((v) => went.includes(v)), redacted: went };
    const set = {
        text, tags: after.tags, erasureKeys: after.erasureKeys, pieceKeys: piecesAfter(p, after.erasureKeys, kept, erasure),
        valueSubjects: after.attribution, mentionLookup: lookupAfter(p.mentionLookup, erasure),
        personalTags: p.personalTags.filter((tag) => !gone.includes(tag)), ...copiesWithout(p, gone),
    };
    return { set, lines: linesAfter(set.text, own), values: after, shown: read && shownBy(read, [set.text]) } satisfies After<typeof set> & { lines: unknown };
}

/** A passage's copies without those of `gone`, its own tags written [REDACTED]: each value it copies kept beside its copy alone. */
function copiesWithout(p: { readonly copiedFrom: readonly string[]; readonly copiedAs: readonly string[] }, gone: readonly string[]) {
    const copiedFrom: string[] = [];
    const copiedAs: string[] = [];
    p.copiedAs.forEach((tag, i) => {
        if (gone.includes(tag)) return;
        copiedFrom.push(p.copiedFrom[i]!);
        copiedAs.push(tag);
    });
    return { copiedFrom, copiedAs };
}

/** A passage as a copy of a value that went is read: its text, its attribution, its marks and its copies, and its write. */
type CopyingPassage = {
    documentId: string; ordinal: number; tier3Ns: string | null; text: string; valueSubjects: unknown; personalTags: string[]; copiedFrom: string[]; copiedAs: string[];
};

/**
 * The passages that copy a value of `hers` or `unowned`, and those that copy such a copy in turn, whatever they name, in the order of their
 * keys: each copy goes as the value it copies went, hers where it was hers and else unowned, into that set. A read a link of the chain,
 * by the index of the values copied (passages_copied_from_idx); no lock, the attempt locking their documents and rows.
 */
async function copiesOf(tx: Transaction, projectId: string, hers: Set<string>, unowned: Set<string>): Promise<Array<{ documentId: string; ordinal: number }>> {
    const found = new Map<string, { documentId: string; ordinal: number }>();
    for (let link = [...hers, ...unowned]; link.length > 0;) {
        const rows = await tx.select({ documentId: passages.documentId, ordinal: passages.ordinal, copiedFrom: passages.copiedFrom, copiedAs: passages.copiedAs })
            .from(passages).where(and(eq(passages.projectId, projectId), overlaps(passages.copiedFrom, link)));
        const next: string[] = [];
        for (const row of rows) {
            found.set(`${row.documentId}/${row.ordinal}`, { documentId: row.documentId, ordinal: row.ordinal });
            row.copiedFrom.forEach((source, i) => {
                const copy = row.copiedAs[i]!;
                const into = hers.has(source) ? hers : unowned.has(source) ? unowned : null;
                if (into === null || hers.has(copy) || unowned.has(copy)) return;
                into.add(copy);
                next.push(copy);
            });
        }
        link = next;
    }
    return [...found.values()].sort((a, b) => (a.documentId === b.documentId ? a.ordinal - b.ordinal : a.documentId < b.documentId ? -1 : 1));
}

/**
 * A passage that copies values that went, after them, and the lines of its table, `own`: each copy written [REDACTED] in its text as its source was,
 * out of its attribution, its marks and its copies; the rest as it was.
 */
function copyAfter(p: CopyingPassage, own: readonly TableLine[], went: (value: string) => boolean) {
    const gone = p.copiedAs.filter((_, i) => went(p.copiedFrom[i]!));
    const attribution = p.valueSubjects === null ? null : Object.fromEntries(Object.entries(p.valueSubjects as Attribution).filter(([value]) => !gone.includes(value)));
    const set = {
        text: withoutTags(p.text, gone), valueSubjects: attribution, personalTags: p.personalTags.filter((tag) => !gone.includes(tag)), ...copiesWithout(p, gone),
    };
    return { set, lines: linesAfter(set.text, own) };
}

/**
 * The records of the copies' writes, `documentIds`, written and in flight, and their briefs, without the copies that went, `gone`: each written
 * [REDACTED] as its passage writes it (copyAfter), out of an attribution and a document's marks, a record's digest taken (RecordBinding). The
 * records rewritten, whose vectors go: a copy's tag stands in no row once its source went, so that no reader reads it and no writer copies it.
 */
async function copiesTaken(tx: Transaction, projectId: string, documentIds: readonly string[], gone: readonly string[]): Promise<Array<{ clusterId: string; memoryId: string }>> {
    if (gone.length === 0 || documentIds.length === 0) return [];
    const pairs = gone.map((tag): readonly [string, string] => [tag, REDACTED]);
    const without = sql`${sql.param([...gone])}::pg_catalog.text[]`;
    const records = await tx.update(memories).set({
        content: tagsRenamed(memories.content, pairs) as unknown as string, evidence: tagsRenamed(memories.evidence, pairs) as unknown as string,
        extractedFields: tagsRenamedJson(memories.extractedFields, pairs), unitKey: tagsRenamedJson(memories.unitKey, pairs), markFields: tagsRenamedJson(memories.markFields, pairs),
        valueSubjects: sql`${memories.valueSubjects} - ${without}`, evidenceSpan: null,
        recordMac: sql`CASE WHEN ${memories.recordMac} IS NULL THEN NULL ELSE pg_catalog.split_part(${memories.recordMac}, ':', 1) || ':' END` as unknown as string,
    }).where(and(eq(memories.projectId, projectId), anyOf(memories.documentId, documentIds), or(holdsAny(memories.content, gone), holdsAny(memories.evidence, gone),
        holdsAny(memories.extractedFields, gone), holdsAny(memories.unitKey, gone), holdsAny(memories.markFields, gone))))
        .returning({ clusterId: memories.clusterId, memoryId: memories.memoryId });
    await tx.update(documents).set({
        typedRecords: sql`(${tagsRenamed(sql`(${digestsTaken(sql`${documents.typedRecords}`, gone)})::pg_catalog.text`, pairs)})::pg_catalog.jsonb`,
        brief: tagsRenamedJson(documents.brief, pairs), valueSubjects: sql`${documents.valueSubjects} - ${without}`,
        personalTags: sql`ARRAY(SELECT u.x FROM pg_catalog.unnest(${documents.personalTags}) WITH ORDINALITY AS u(x, n) WHERE u.x <> ALL(${without}) ORDER BY u.n)` as unknown as string[],
    }).where(and(eq(documents.projectId, projectId), anyOf(documents.documentId, documentIds), or(holdsAny(documents.typedRecords, gone), holdsAny(documents.brief, gone),
        holdsAny(documents.valueSubjects, gone), overlaps(documents.personalTags, gone))));
    return records;
}

/**
 * No key is data: an answer's member's members are its shape's (packages/masker-wire, the answer's member), and a typed write's fields are
 * named by the catalog, whose own rename an erasure makes apart.
 */
const NO_KEYS: DataKeys = () => false;

/** A message as an erasure reads it: its role, its texts, its handles, pairs and attribution. */
type ErasedMessage = {
    role: string; text: string; entries: string[]; tags: string[]; erasureKeys: string[]; pieceKeys: string[]; mentionLookup: unknown; answer: unknown; valueSubjects: unknown;
};

/** The columns of a thread's message an erasure reads, its key and its write among them. */
const MESSAGE_COLUMNS = {
    clusterId: conversationMessages.clusterId, conversationId: conversationMessages.conversationId, position: conversationMessages.position,
    role: conversationMessages.role, tier3Ns: conversationMessages.tier3Ns, text: conversationMessages.text, entries: conversationMessages.entries,
    tags: conversationMessages.tags, erasureKeys: conversationMessages.erasureKeys, pieceKeys: conversationMessages.pieceKeys,
    mentionLookup: jsonbAsStored(conversationMessages.mentionLookup), answer: jsonbAsStored(conversationMessages.answer),
    valueSubjects: jsonbAsStored(conversationMessages.valueSubjects),
};

/** A message as a person's erasure hands it to the walk's lock, one of its own rows (derivedAnswers.ts, walkHeld): its place and its write; none it takes. */
const OWN_COLUMNS = {
    clusterId: conversationMessages.clusterId, conversationId: conversationMessages.conversationId, position: conversationMessages.position,
    ns: sql<string | null>`${MESSAGE_COLUMNS.tier3Ns}`.as('ns'), place: sql<boolean>`false`.as('place'), going: sql<boolean>`false`.as('going'),
};

/**
 * A turn's values after her, by its attribution as a passage's (reattributed): hers and those nobody attributed go with her; an answer
 * holds none of its own, and its texts cite the turns' values that went.
 */
const messageValues = (m: ErasedMessage & FoundByText, erasure: PersonErasure): Reattributed | null => (m.role === 'turn' ? reattributed(m, [m.text], erasure) : null);

/** Whether a message, by its columns `of`, names her: by her tags and keys; or is one of `found`, where a reading found a name of hers with no key. */
function namingMessage(of: typeof MESSAGE_COLUMNS, erasure: PersonErasure, found: FoundUnkeyed['messages']): SQL {
    const read = sql`(${of.clusterId}, ${of.conversationId}, ${of.position}) IN (SELECT * FROM unnest(
        ${sql.param(found.map((m) => m[0]))}::pg_catalog.text[], ${sql.param(found.map((m) => m[1]))}::pg_catalog.text[], ${sql.param(found.map((m) => m[2]))}::pg_catalog.int4[]))`;
    return sql`(${or(overlaps(of.tags, erasure.tags), overlaps(of.erasureKeys, erasure.erasureKeys), ...(found.length === 0 ? [] : [read]))})`;
}

/** The messages of the project's threads that name her (namingMessage), each locked where `lock`, with each turn's values after her and those of them that went. */
async function herMessages(tx: Transaction, erasure: PersonErasure, found: FoundUnkeyed['messages'], lock = true) {
    const query = tx.select(MESSAGE_COLUMNS).from(conversationMessages).where(and(eq(conversationMessages.projectId, erasure.projectId), namingMessage(MESSAGE_COLUMNS, erasure, found)))
        .orderBy(conversationMessages.clusterId, conversationMessages.conversationId, conversationMessages.position);
    if (lock) query.for('update');
    const read = new Set(found.map((m) => m.join('/')));
    const naming = (await query).map((m): typeof m & FoundByText => {
        if (!read.has(`${m.clusterId}/${m.conversationId}/${m.position}`) || holdsClear(m, erasure)) return m;
        return { ...m, byText: m.tags.some((tag) => erasure.tags.includes(tag)) ? 'beside' : 'alone' };
    });
    const values = naming.map((m) => messageValues(m, erasure));
    return { naming, values, went: [...new Set(values.flatMap((v) => v?.redacted ?? []))].sort() };
}

/**
 * Whether a message, by its columns `of`, is an answer of the threads of her messages as `read` (herMessages) that cites a value of theirs that went, by its
 * tag, or answers a turn whose values went, whose results its question's values may have made; none where no value went.
 */
function citingOf(of: typeof MESSAGE_COLUMNS, read: Awaited<ReturnType<typeof herMessages>>): SQL | undefined {
    if (read.went.length === 0) return undefined;
    const threads = [...new Map(read.naming.map((m) => [`${m.clusterId}/${m.conversationId}`, [m.clusterId, m.conversationId] as const])).values()];
    const answering = read.naming.flatMap((m, i) => ((read.values[i]?.redacted.length ?? 0) > 0 ? [`${m.clusterId}/${m.conversationId}/${m.position + 1}`] : []));
    return and(eq(of.role, 'answer'), pairIn(of.clusterId, of.conversationId, 'text', threads),
        sql`(${of.clusterId} || '/' || ${of.conversationId} || '/' || ${of.position} = ANY(${sql.param(answering)}::pg_catalog.text[])
            OR EXISTS (SELECT 1 FROM pg_catalog.unnest(${sql.param(read.went)}::pg_catalog.text[]) AS w(tag)
                WHERE pg_catalog.strpos(${of.text}, w.tag) > 0 OR pg_catalog.strpos(${of.answer}::pg_catalog.text, w.tag) > 0))`);
}

/**
 * A thread's message after her (conversations.ts): its text and its answer's member rewritten in one reading, as a passage's, her tags and
 * `went` -- its own values hers, or, an answer's, the turns' values it cites that went -- written [REDACTED]; its handles, pairs and
 * attribution without hers; a turn's entries those of its text as the masker rewrote it; its results and its released answer cleared.
 */
async function messageAfter(m: ErasedMessage & FoundByText, values: Reattributed | null, went: readonly string[], erasure: PersonErasure, rewriteClear: ClearFormsRewrite) {
    const strings = m.answer === null ? [] : stringsOf(m.answer, NO_KEYS);
    const { texts, kept, read } = await rewrite([m.text, ...strings].map(alone), [...erasure.tags, ...(values?.redacted ?? went)], clearOf(m, erasure), rewriteClear);
    let next = 1;
    const erasureKeys = m.erasureKeys.filter((key) => !erasure.erasureKeys.includes(key));
    return {
        text: texts[0] ?? m.text, entries: read === null || m.role !== 'turn' ? m.entries : [...read[0]!.entries], tags: m.tags.filter((tag) => !erasure.tags.includes(tag)), erasureKeys,
        pieceKeys: piecesAfter(m, erasureKeys, kept, erasure), mentionLookup: lookupAfter(m.mentionLookup, erasure), valueSubjects: values?.attribution ?? null,
        answer: m.answer === null ? null : withStrings(m.answer, () => texts[next++] ?? '', () => {}, NO_KEYS), results: null, released: null,
    };
}

/** A passage's lookup pairs without hers: a pair whose person is one of her tags goes, the others' stay. */
function lookupAfter(pairs: unknown, erasure: PersonErasure): unknown {
    return Array.isArray(pairs) ? pairs.filter((pair: { readonly anchor?: unknown }) => !erasure.tags.includes(pair.anchor as string)) : pairs;
}

/** A record's unit key, [type, participants, fields] (memories_unit_key_chk), or null for none or another shape. */
function unitOf(unitKey: unknown): [unknown, unknown, unknown] | null {
    return Array.isArray(unitKey) && unitKey.length === 3 ? unitKey as [unknown, unknown, unknown] : null;
}

/**
 * The texts of a record her values may be read off: its evidence, its period's label, its unit key's fields' values, its statement, its
 * fields' values and its mark's wrong values.
 */
function recordTexts(r: { evidence: string | null; eventPeriodLabel: string | null; unitKey: unknown; content: string | null; extractedFields: unknown; markFields: unknown }): string[] {
    const unit = unitOf(r.unitKey);
    return [r.evidence ?? '', r.eventPeriodLabel ?? '', ...(unit === null ? [] : stringsOf(unit[2], BELOW_ROOT)), r.content ?? '',
        ...stringsOf(r.extractedFields, BELOW_ROOT), ...stringsOf(r.markFields, BELOW_ROOT)];
}

/** The names of a record's fields -- of its unit key's third member, or of its fields --, the keys of the document where it is an object. */
function fieldNamesOf(fields: unknown): string[] {
    return fields !== null && typeof fields === 'object' && !Array.isArray(fields) ? Object.keys(fields) : [];
}

/**
 * A record she shares, after her: its texts rewritten in one reading, her values read off them all, and its vector
 * cleared where its statement or fields changed; its fields' names never written back as the masker rewrote them -- `[REDACTED]_share` is
 * no field's name, and the unit key's CHECK would refuse the erasure whole --, but renamed where they held hers (catalogAfter, strayName).
 */
async function recordAfter(r: {
    memoryType: string | null; typeVersion: number | null; evidence: string | null; eventPeriodLabel: string | null; unitKey: unknown;
    content: string | null; extractedFields: unknown; markFields: unknown; entityAnchors: string[] | null; tags: string[]; erasureKeys: string[]; pieceKeys: string[];
    valueSubjects: unknown; recordMac?: string | null;
} & FoundByText, theirs: ReadonlyArray<{ role: string; rolePeriodLabel: string | null }>, erasure: PersonErasure, handles: ReadonlySet<string>,
rewriteClear: ClearFormsRewrite, catalog: CatalogAfter) {
    const roles = theirs.flatMap((p) => [p.role, p.rolePeriodLabel ?? '']);
    const after = reattributed(r, [...recordTexts(r), ...roles], erasure);
    const unit = unitOf(r.unitKey);
    const fields = unit === null ? [] : stringsOf(unit[2], BELOW_ROOT);
    const names = unit === null ? [] : fieldNamesOf(unit[2]);
    // Its statement, and its fields' strings and names, after the texts of its contract: content and extracted_fields, which its writer writes.
    const values = stringsOf(r.extractedFields, BELOW_ROOT);
    const valueNames = fieldNamesOf(r.extractedFields);
    // And its mark's wrong values and the names of the fields it acts on, as its fields' are.
    const marks = stringsOf(r.markFields, BELOW_ROOT);
    const markNames = fieldNamesOf(r.markFields);
    const { texts, kept, read } = await rewrite([r.evidence ?? '', r.eventPeriodLabel ?? '', ...fields, ...roles, ...names, r.content ?? '', ...values, ...valueNames,
        ...marks, ...markNames].map(alone), [...erasure.tags, ...after.redacted], clearOf(r, erasure), rewriteClear);
    const [evidence = null, label = null] = texts;
    const statementAt = 2 + fields.length + roles.length + names.length;
    // The names that held hers and that the rename's statement does not write: of a field the record's version does not have, in its unit
    // key or in its fields -- one new name for one name, none of the record's names.
    const ofVersion = catalog.followed.find((f) => f.typeName === r.memoryType && f.version === r.typeVersion)?.fields;
    const recordNames = [...new Set([...names, ...valueNames, ...markNames])];
    const strays = new Map<string, string>();
    const stray = (name: string, rewritten: string | undefined) => {
        if (rewritten !== name && ofVersion?.has(name) !== true && !strays.has(name)) strays.set(name, strayName(catalog, r.memoryType ?? '', name, recordNames));
    };
    names.forEach((name, i) => stray(name, texts[2 + fields.length + roles.length + i]));
    valueNames.forEach((name, i) => stray(name, texts[statementAt + 1 + values.length + i]));
    const markAt = statementAt + 1 + values.length + valueNames.length;
    markNames.forEach((name, i) => stray(name, texts[markAt + marks.length + i]));
    let next = 2;
    let nextValue = statementAt + 1;
    let keysMerged = 0;
    const merged = () => { keysMerged += 1; };
    const content = r.content === null ? null : texts[statementAt] ?? r.content;
    const extractedFields = withNames(withStrings(r.extractedFields, () => texts[nextValue++] ?? '', merged, BELOW_ROOT), strays);
    let nextMark = markAt;
    const markFields = r.markFields === null ? null : withNames(withStrings(r.markFields, () => texts[nextMark++] ?? '', merged, BELOW_ROOT), strays);
    const vectorCleared = content !== r.content || JSON.stringify(extractedFields) !== JSON.stringify(r.extractedFields);
    // A unit key that held her: her handle among its participants, or her in a key field's value, which the rewrite changed.
    const keyHeldHer = unit !== null && ((unit[1] as string[]).some((handle) => handles.has(handle)) || fields.some((value, i) => texts[2 + i] !== value));
    const set = {
        evidence: r.evidence === null ? null : evidence, eventPeriodLabel: r.eventPeriodLabel === null ? null : label,
        // The unit key: gone where it held her, the record standing alone rather than joined to another's by what is left of it; else
        // kept, a field's name that held hers, its version's none, renamed.
        unitKey: unit === null ? r.unitKey : keyHeldHer ? null
            : [unit[0], unit[1], withNames(withStrings(unit[2], () => texts[next++] ?? '', merged, BELOW_ROOT), strays)],
        content, extractedFields, markFields,
        // Its anchors lose her handles, and the values that go with her.
        entityAnchors: r.entityAnchors === null ? null : r.entityAnchors.filter((anchor) => !handles.has(anchor) && !after.redacted.includes(anchor)),
        valueSubjects: after.attribution, tags: after.tags, erasureKeys: after.erasureKeys, pieceKeys: piecesAfter(r, after.erasureKeys, kept, erasure),
        evidenceSpan: null,
        // A typed record's digest proves its lines as written: rewritten, its place alone (RecordBinding).
        ...(r.recordMac === undefined || r.recordMac === null || !vectorCleared ? {} : { recordMac: voidedMac(r.recordMac) }),
    };
    const rolesAfter = theirs.map((p, i) => ({
        role: texts[2 + fields.length + 2 * i] ?? p.role, rolePeriodLabel: p.rolePeriodLabel === null ? null : texts[3 + fields.length + 2 * i] ?? null,
    }));
    // The texts its unit covers, as its third stage wrote it: its evidence's are its page's, its unit key's and its fields' names none's.
    const shown = read && shownBy(read, [set.content ?? '', ...stringsOf(set.extractedFields, BELOW_ROOT), ...stringsOf(set.markFields, BELOW_ROOT), set.eventPeriodLabel ?? '',
        ...rolesAfter.flatMap((role) => [role.role, role.rolePeriodLabel ?? ''])]);
    return { set, values: after, keysMerged, rolesAfter, vectorCleared, shown } satisfies After<typeof set> & { keysMerged: number; rolesAfter: unknown; vectorCleared: boolean };
}

/** A typed record's place and digest with its digest taken, its place kept: what a rewrite of its lines leaves of it. */
const voidedMac = (mac: string): string => `${mac.split(':')[0]!}:`;

/** An object with the keys `names` maps renamed, in their order. */
function withNames(fields: unknown, names: ReadonlyMap<string, string>): unknown {
    if (names.size === 0 || fields === null || typeof fields !== 'object' || Array.isArray(fields)) return fields;
    return Object.fromEntries(Object.entries(fields).map(([k, v]) => [names.get(k) ?? k, v]));
}

/** A version of a type of the catalog, as an erasure reads it: its fields and the documents and members that name them, as they are stored. */
type TypeRow = {
    typeId: string; typeName: string; version: number; description: string; standard: string | null; fields: Array<{ name: string; type: string; description: string; default?: unknown }>;
    unitKey: unknown; personalValues: unknown; period: unknown; subject: unknown; reference: string | null; createdByDocument: string | null;
};

/** The texts a field's default holds: a string's, a list's; none of a number, a date or a boolean, which hold no name. */
const defaultTexts = (f: TypeRow['fields'][number]): string[] =>
    typeof f.default === 'string' ? [f.default] : Array.isArray(f.default) ? f.default.filter((d): d is string => typeof d === 'string') : [];

/** A version's texts -- its name, its description, its standard, its fields' names, descriptions and defaults --, in the order the masker is handed them. */
const typeTexts = (t: Pick<TypeRow, 'typeName' | 'description' | 'standard' | 'fields'>): string[] =>
    [t.typeName, t.description, t.standard ?? '', ...t.fields.flatMap((f) => [f.name, f.description, ...defaultTexts(f)])];

/** A field's default with its texts as the masker rewrote them, `next` handing them in the order defaultTexts read them. */
const defaultAfter = (f: TypeRow['fields'][number], next: () => string): unknown =>
    typeof f.default === 'string' ? next() : Array.isArray(f.default) ? f.default.map((d) => (typeof d === 'string' ? next() : d)) : f.default;

/** What the catalog's text does after her, before any document is locked: each version rewritten, and the names its records follow. */
type CatalogAfter = {
    /** The versions whose text held her, each under its name before with what is written of it, its name after and the entries its texts then show. */
    readonly versions: ReadonlyArray<{ readonly typeId: string; readonly typeName: string; readonly version: number; readonly to: string; readonly set: Record<string, unknown>; readonly shown: readonly string[] }>;
    /** Of each version a name of which was renamed, its type's name before and after and its fields' renames: its records follow them. */
    readonly followed: ReadonlyArray<{ readonly typeName: string; readonly version: number; readonly to: string; readonly fields: ReadonlyMap<string, string> }>;
    readonly renamed: { readonly types: readonly string[]; readonly fields: number };
    /**
     * Of each type, by its name before: the new name of each field whose name held hers, and every field's name its versions have and
     * each new one, taken. A record's own field that held hers takes its name from here, and adds to it (strayName).
     */
    readonly fields: Map<string, { readonly renames: Map<string, string>; readonly taken: Set<string> }>;
};

/** The versions of the catalog an erasure rewrites (TYPE_VERSION): the answers resting on one are retired with those of her writes. */
const catalogTaken = (catalog: CatalogAfter): string[] => catalog.versions.map((v) => `${v.typeId}:${v.version}`);

/** The catalog where nothing of it held her: a map of its own each time, which a record's field that held hers adds to (strayName). */
const noCatalog = (): CatalogAfter => ({ versions: [], followed: [], renamed: { types: [], fields: 0 }, fields: new Map() });

/**
 * The name a record's field takes that held hers and that its version does not have: its type's new name for a field of that name, where
 * a version has one, else the first redacted_<n> no field of the type has, nor any of the record's -- one name a field of a type, across
 * its versions and its records.
 */
function strayName(catalog: CatalogAfter, typeName: string, name: string, recordNames: readonly string[]): string {
    let ofType = catalog.fields.get(typeName);
    if (ofType === undefined) {
        ofType = { renames: new Map<string, string>(), taken: new Set<string>() };
        catalog.fields.set(typeName, ofType);
    }
    const renamed = ofType.renames.get(name);
    if (renamed !== undefined) return renamed;
    for (const n of recordNames) ofType.taken.add(n);
    const to = redactedName(ofType.taken);
    ofType.renames.set(name, to);
    return to;
}

/** The first name redacted_<n> no name of `taken` is, which it then takes. */
function redactedName(taken: Set<string>): string {
    for (let n = 1; ; n += 1) {
        const name = `redacted_${n}`;
        if (!taken.has(name)) {
            taken.add(name);
            return name;
        }
    }
}

/** A field's name renamed, as a document of the type names it: a list of names, an object of names, or a name. */
function renamedIn(value: unknown, fields: ReadonlyMap<string, string>): unknown {
    if (typeof value === 'string') return fields.get(value) ?? value;
    if (Array.isArray(value)) return value.map((v) => renamedIn(v, fields));
    if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renamedIn(v, fields)]));
    return value;
}

/**
 * The names whole in clear, none of hers, of the documents `documentIds`, by document, each by its erasure key: those of its passages, its brief and its
 * records. What a text of one found with no key of hers is read beside, and a type generated from one, whose own row keeps no key.
 */
export async function othersInClear(db: Executor, erasure: PersonErasure, documentIds: readonly string[]): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
    const others = new Map<string, Set<string>>();
    if (documentIds.length === 0) return others;
    const ofPassages = db.selectDistinct({ documentId: passages.documentId, keys: passages.erasureKeys }).from(passages)
        .where(and(eq(passages.projectId, erasure.projectId), anyOf(passages.documentId, documentIds), sql`pg_catalog.cardinality(${passages.erasureKeys}) > 0`));
    const ofBriefs = db.select({ documentId: documents.documentId, keys: documents.erasureKeys }).from(documents)
        .where(and(eq(documents.projectId, erasure.projectId), anyOf(documents.documentId, documentIds), sql`pg_catalog.cardinality(${documents.erasureKeys}) > 0`));
    const ofRecords = db.selectDistinct({ documentId: sql<string>`${memories.documentId}`, keys: memories.erasureKeys }).from(memories)
        .where(and(eq(memories.projectId, erasure.projectId), anyOf(memories.documentId, documentIds), sql`pg_catalog.cardinality(${memories.erasureKeys}) > 0`));
    for (const { documentId, keys } of await ofPassages.unionAll(ofBriefs).unionAll(ofRecords)) {
        const names = others.get(documentId) ?? new Set<string>();
        for (const key of keys) if (!erasure.erasureKeys.includes(key)) names.add(key);
        others.set(documentId, names);
    }
    return others;
}

/** The keys a row of a text keeps of the names in clear in it, a column of each store and a member of a page's request: the names' (ek1_), their pieces' (ec1_). */
export type TextKeys = 'erasureKeys' | 'pieceKeys';

/** The keys of `kinds` of a row, its columns of them put together. */
const keysIn = (kinds: readonly TextKeys[], columns: Readonly<Record<TextKeys, AnyColumn | SQL>>): SQL => sql.join(kinds.map((kind) => sql`${columns[kind]}`), sql` || `);

/** A lot of a table's rows read for their keys: each row's keys, and its key past the project's, which the next lot reads past. */
type KeyRows = Array<{ readonly keys: string[] | null; readonly last: unknown[] }>;

/**
 * A table whose rows hold the keys of the project's texts, read in lots by its key in its index's order through its table's symbol: the least key, which a
 * first lot reads past, and the next `rows` rows of the project past `after`, each with its keys of `kinds` (erasureMaterial.ts, keptOf and othersAmong). The
 * stores' rows, the threads' messages and the requests of the pages not done, a Space marked deleted's among them: the worker's reads alone.
 */
type KeySource = {
    readonly least: readonly unknown[]; readonly lot: (tx: Executor, projectId: string, after: readonly unknown[], rows: number, kinds: readonly TextKeys[]) => Promise<KeyRows>;
};

/** A table's lot: the next `rows` rows of the project past `after`, by its key. */
type KeyLot = KeySource['lot'];

/** The passages', by their document and their place in it. */
const passagesLot: KeyLot = (tx, projectId, [document, ordinal], rows, kinds) => tx.select({
    keys: sql<string[] | null>`${keysIn(kinds, { erasureKeys: passages.erasureKeys, pieceKeys: passages.pieceKeys })}`,
    last: sql<unknown[]>`pg_catalog.jsonb_build_array(${passages.documentId}, ${passages.ordinal})` }).from(passages)
    .where(and(eq(passages.projectId, projectId), sql`(${passages.documentId}, ${passages.ordinal}) > (${document}::pg_catalog.text, ${ordinal}::pg_catalog.int4)`))
    .orderBy(asc(passages.documentId), asc(passages.ordinal)).limit(rows);

/** The documents', their briefs' keys, by their ids. */
const briefsLot: KeyLot = (tx, projectId, [document], rows, kinds) => tx.select({
    keys: sql<string[] | null>`${keysIn(kinds, { erasureKeys: documents.erasureKeys, pieceKeys: documents.pieceKeys })}`,
    last: sql<unknown[]>`pg_catalog.jsonb_build_array(${documents.documentId})` }).from(documents)
    .where(and(eq(documents.projectId, projectId), sql`${documents.documentId} > ${document}::pg_catalog.text`)).orderBy(asc(documents.documentId)).limit(rows);

/** The records', by their Space and their ids. */
const recordsLot: KeyLot = (tx, projectId, [space, memory], rows, kinds) => tx.select({
    keys: sql<string[] | null>`${keysIn(kinds, { erasureKeys: memories.erasureKeys, pieceKeys: memories.pieceKeys })}`,
    last: sql<unknown[]>`pg_catalog.jsonb_build_array(${memories.clusterId}, ${memories.memoryId})` }).from(memories)
    .where(and(eq(memories.projectId, projectId), sql`(${memories.clusterId}, ${memories.memoryId}) > (${space}::pg_catalog.text, ${memory}::pg_catalog.text)`))
    .orderBy(asc(memories.clusterId), asc(memories.memoryId)).limit(rows);

/** The threads' messages', by their Space, their conversation and their place. */
const messagesLot: KeyLot = (tx, projectId, [space, conversation, position], rows, kinds) => tx.select({
    keys: sql<string[] | null>`${keysIn(kinds, { erasureKeys: conversationMessages.erasureKeys, pieceKeys: conversationMessages.pieceKeys })}`,
    last: sql<unknown[]>`pg_catalog.jsonb_build_array(${conversationMessages.clusterId}, ${conversationMessages.conversationId}, ${conversationMessages.position})` })
    .from(conversationMessages).where(and(eq(conversationMessages.projectId, projectId), sql`(${conversationMessages.clusterId}, ${conversationMessages.conversationId},
        ${conversationMessages.position}) > (${space}::pg_catalog.text, ${conversation}::pg_catalog.text, ${position}::pg_catalog.int4)`))
    .orderBy(asc(conversationMessages.clusterId), asc(conversationMessages.conversationId), asc(conversationMessages.position)).limit(rows);

/** A page's request, kept until the page is done, by the index of the jobs that keep one (ingest_jobs_requests_idx). */
const heldPagesLot: KeyLot = (tx, projectId, [job], rows, kinds) => tx.select({
    keys: sql<string[] | null>`ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${keysIn(kinds, {
        erasureKeys: sql`COALESCE(${ingestJobs.request} -> 'source' -> 'erasureKeys', '[]'::pg_catalog.jsonb)`,
        pieceKeys: sql`COALESCE(${ingestJobs.request} -> 'source' -> 'pieceKeys', '[]'::pg_catalog.jsonb)`,
    })}))`,
    last: sql<unknown[]>`pg_catalog.jsonb_build_array(${ingestJobs.jobId})` }).from(ingestJobs)
    .where(and(eq(ingestJobs.projectId, projectId), isNotNull(ingestJobs.request), sql`${ingestJobs.jobId} > ${job}::pg_catalog.text`)).orderBy(asc(ingestJobs.jobId)).limit(rows);

/** The tables of the project's texts, each with its least key: the stores' rows, the threads' messages and the requests of the pages not done. */
export const KEY_SOURCES: readonly KeySource[] = [
    { least: ['', -2147483648], lot: passagesLot },
    { least: [''], lot: briefsLot },
    { least: ['', ''], lot: recordsLot },
    { least: ['', '', -2147483648], lot: messagesLot },
    { least: [''], lot: heldPagesLot },
];

/**
 * Each of `texts`, which no key and no document places -- an administrator's --, rewritten in its order as no key of hers says it holds her (unkeyed), beside the
 * names whole in clear among the project's texts a stretch of it reads (erasureMaterial.ts, othersAmong), so that another's whole name in it holding hers stays whole.
 */
export type OthersBeside = (texts: readonly TextInPlace[]) => Promise<readonly RewrittenText[]>;

/**
 * The masker's rewrite of `texts`, each beside the names of the keys `lots` hands `send` a stretch of it reads, keyed or `unkeyed`: the keys handed in parts of an
 * operation (erasure.others), each part read whatever an earlier one found, and the texts rewritten once (erasure.rewrite, `staged`), no name a text reads told.
 */
export type RewriteBeside = (texts: readonly TextInPlace[], lots: (send: (keys: readonly string[]) => Promise<void>) => Promise<void>, unkeyed: boolean)
    => Promise<readonly RewrittenText[]>;

/** A version of a type as an erasure reads it (TypeRow), each document of it as stored. */
const TYPE_COLUMNS = {
    typeId: recordTypes.typeId, typeName: recordTypes.typeName, version: recordTypes.version, description: recordTypes.description, standard: recordTypes.standard, fields: jsonbAsStored(recordTypes.fields).as('fields'),
    unitKey: jsonbAsStored(recordTypes.unitKey).as('unit_key'), personalValues: jsonbAsStored(recordTypes.personalValues).as('personal_values'),
    period: jsonbAsStored(recordTypes.period).as('period'), subject: jsonbAsStored(recordTypes.subject).as('subject'), reference: recordTypes.reference,
    createdByDocument: recordTypes.createdByDocument,
};

/** The versions of a project's types, in their names' order, under no lock: as an erasure reads them ahead. */
const typeRows = (tx: Transaction, projectId: string) => tx.select(TYPE_COLUMNS).from(recordTypes).where(eq(recordTypes.projectId, projectId))
    .orderBy(recordTypes.typeName, recordTypes.version);

/**
 * The same, each locked FOR NO KEY UPDATE in their ids' order, as every deletion takes them (createdTypes.ts), once her documents are held: no other
 * change of a version passes that lock, a record's key to its type does (memories_type_fk), so that a record of another document, written by no stage,
 * is not held at its commit by an erasure's catalog; a version renamed is locked FOR UPDATE by its rename, a record of it written meanwhile refused.
 */
async function typesLocked(tx: Transaction, projectId: string): Promise<TypeRow[]> {
    const locked = tx.$with('locked').as(tx.select(TYPE_COLUMNS).from(recordTypes).where(eq(recordTypes.projectId, projectId))
        .orderBy(recordTypes.typeId, recordTypes.version).for('no key update'));
    return await tx.with(locked).select({
        typeId: locked.typeId, typeName: locked.typeName, version: locked.version, description: locked.description, standard: locked.standard, fields: locked.fields, unitKey: locked.unitKey,
        personalValues: locked.personalValues, period: locked.period, subject: locked.subject, reference: locked.reference, createdByDocument: locked.createdByDocument,
    }).from(locked).orderBy(locked.typeName, locked.version) as TypeRow[];
}

/**
 * Each version of `rows` with its texts as the masker rewrites them; one that held a form of hers again, with the other names of the document it was
 * generated from, so that another's whole name holding one is left whole.
 */
async function typesRead(db: Executor, erasure: PersonErasure, rows: readonly TypeRow[], rewriteClear: ClearFormsRewrite): Promise<Array<{ readonly t: TypeRow; readonly rewritten: readonly RewrittenText[] }>> {
    const asked = rows.map((t) => ({ t, texts: typeTexts(t).map(alone) }));
    // A type keeps no key of its names, and writes them in its own in small letters: read in any.
    const done = await answered(asked.flatMap(({ texts }) => texts), [], false, rewriteClear);
    let from = 0;
    const first = asked.map(({ t, texts }) => ({ t, texts, read: done.slice(from, from += texts.length) }));
    const held = new Set(first.filter(({ texts, read }) => read.some((r, i) => r.text !== texts[i]!.text)));
    const others = await othersInClear(db, erasure, [...new Set([...held].flatMap(({ t }) => t.createdByDocument ?? []))]);
    const rewritten = [];
    for (const one of first) {
        const theirs = held.has(one) ? [...others.get(one.t.createdByDocument ?? '') ?? []] : [];
        rewritten.push({ t: one.t, rewritten: theirs.length === 0 ? one.read : await answered(one.texts, theirs, false, rewriteClear) });
    }
    return rewritten;
}

/** The catalog's text after her, where a name of hers was left in clear (a tag no type holds, by record_types_no_tag_or_key_chk): every
 * version of the project's types, `rows`, as the masker, which knows her names, rewrites it (typesRead). A name that held hers is renamed
 * redacted_<n>, no room in it for a placeholder: a type's the first no type of the project has, all its versions alike; a field's the first no
 * field of any version of its type has, one name one field across them, the type's documents naming it following. */
async function catalogAfter(db: Executor, erasure: PersonErasure, rows: readonly TypeRow[], rewriteClear: ClearFormsRewrite): Promise<CatalogAfter> {
    const read = (await typesRead(db, erasure, rows, rewriteClear)).map(({ t, rewritten }) => {
        let at = 0;
        const next = (): string => rewritten[at++]!.text;
        const [name, description, aligned] = [next(), next(), next()];
        return { t, name, description, standard: t.standard === null || aligned === t.standard ? t.standard : null, fieldTexts: t.fields.map((f): readonly [string, string, unknown] => [next(), next(), defaultAfter(f, next)]), rewritten };
    });
    const typeNames = new Set(rows.map((t) => t.typeName));
    const typeRenames = new Map<string, string>();
    for (const r of read) if (r.name !== r.t.typeName && !typeRenames.has(r.t.typeName)) typeRenames.set(r.t.typeName, redactedName(typeNames));
    // A field whose name held hers in a version of its type: one new name for it in every version, free in all of them.
    const fieldsOf = new Map<string, { renames: Map<string, string>; taken: Set<string> }>();
    const byType = new Map<string, typeof read>();
    for (const r of read) gather(byType, r.t.typeName, [r]);
    for (const [typeName, ofType] of byType) {
        const taken = new Set(ofType.flatMap((r) => r.t.fields.map((f) => f.name)));
        const renames = new Map<string, string>();
        for (const r of ofType) {
            r.t.fields.forEach((f, i) => { if (r.fieldTexts[i]![0] !== f.name && !renames.has(f.name)) renames.set(f.name, redactedName(taken)); });
        }
        fieldsOf.set(typeName, { renames, taken });
    }
    const versions: Array<CatalogAfter['versions'][number]> = [];
    const followed: Array<{ typeName: string; version: number; to: string; fields: Map<string, string> }> = [];
    let fieldsRenamed = 0;
    for (const { t, description, standard, fieldTexts, rewritten } of read) {
        const to = typeRenames.get(t.typeName) ?? t.typeName;
        const ofType = fieldsOf.get(t.typeName)?.renames ?? new Map<string, string>();
        const fieldRenames = new Map<string, string>();
        for (const f of t.fields) {
            const renamed = ofType.get(f.name);
            if (renamed !== undefined) fieldRenames.set(f.name, renamed);
        }
        const fields = t.fields.map((f, i) => ({ ...f, name: fieldRenames.get(f.name) ?? f.name, description: fieldTexts[i]![1],
            ...(f.default === undefined ? {} : { default: fieldTexts[i]![2] }) }));
        const changed = to !== t.typeName || description !== t.description || standard !== t.standard || fields.some((f, i) => f.name !== t.fields[i]!.name || f.description !== t.fields[i]!.description
            || JSON.stringify(f.default) !== JSON.stringify(t.fields[i]!.default));
        if (!changed) continue;
        fieldsRenamed += fieldRenames.size;
        versions.push({
            typeId: t.typeId, typeName: t.typeName, version: t.version, to, shown: shownBy(rewritten, typeTexts({ typeName: to, description, standard, fields })), set: {
                typeName: to, description, standard, fields, unitKey: renamedIn(t.unitKey, fieldRenames), personalValues: renamedIn(t.personalValues, fieldRenames),
                period: t.period === null ? null : renamedIn(t.period, fieldRenames), subject: renamedIn(t.subject, fieldRenames),
                reference: t.reference === null ? null : renamedIn(t.reference, fieldRenames),
            },
        });
        if (to !== t.typeName || fieldRenames.size > 0) followed.push({ typeName: t.typeName, version: t.version, to, fields: fieldRenames });
    }
    return { versions, followed, renamed: { types: [...new Set(typeRenames.values())].sort(), fields: fieldsRenamed }, fields: fieldsOf };
}

/** The catalog after her of its versions as an attempt locks them (typesLocked), its texts asked again where they changed since; none with no key of hers. */
async function catalogLocked(tx: Transaction, erasure: PersonErasure, rewriteClear: ClearFormsRewrite): Promise<CatalogAfter> {
    return erasure.erasureKeys.length === 0 ? noCatalog() : catalogAfter(tx, erasure, await typesLocked(tx, erasure.projectId), rewriteClear);
}

/** A record's key, its Space and its id. */
function recordKey(r: { clusterId: string; memoryId: string }): string {
    return JSON.stringify([r.clusterId, r.memoryId]);
}

/** The namespaces of `rows`, each once, none for a row that names none. */
const namespacesOf = (rows: ReadonlyArray<{ readonly ns: string | null }>): string[] => [...new Set(rows.map((row) => row.ns).filter((ns): ns is string => ns !== null))];

/**
 * Her identities by their ids, and every tag a held request can name them with: an id does not depend on its type, and a request keeps
 * the types its masking proposed, the registry's verdict beside them in its type map (maskedIngest.ts). Each of her tags as given, too.
 */
function heldSpellings(tags: readonly string[]): { readonly ids: string[]; readonly tags: string[] } {
    const ids = [...new Set(tags.flatMap((tag) => parseTags(tag)).flatMap((tag) => (tag.kind === 'tier12' ? [tag.id] : [])))];
    return { ids, tags: [...new Set([...tags, ...ids.flatMap((id) => TIER12_TYPES.map((type) => tier12Tag(type, id)))])] };
}

/**
 * A held page's masked request, by its job's columns its caller's statement reads, naming an identity of hers by its id under whatever type
 * it spells it -- a key of its type map, a tag of its anchors or its text --, or a key of hers.
 */
function namingHer(erasure: PersonErasure, job: { readonly typeMap: AnyColumn; readonly request: AnyColumn }): SQL {
    const held = heldSpellings(erasure.tags);
    const herTags = sql`${sql.param(held.tags)}::pg_catalog.text[]`;
    return sql`(${job.typeMap} ?| ${sql.param(held.ids)}::pg_catalog.text[]
        OR ${job.request} -> 'source' -> 'entityAnchors' ?| ${herTags}
        OR EXISTS (SELECT 1 FROM pg_catalog.unnest(${herTags}) AS t(tag) WHERE pg_catalog.strpos(${job.request} -> 'source' ->> 'content', t.tag) > 0)
        OR COALESCE(${job.request} -> 'source' -> 'erasureKeys', '[]'::pg_catalog.jsonb) ?| ${sql.param([...erasure.erasureKeys])}::pg_catalog.text[])`;
}

/** What an erasure by document did: whether the document was there; and, asked by an administrator, the caller its first statement read. */
export type DocumentErasureReport = { readonly erased: boolean; readonly caller?: AdministrationCaller };

/**
 * What a document's deletion writes, the upkeep's roots: its row, whose delete takes every row of it by the keys' cascades; its held pages
 * ended; the writes it retired; the vocabulary's counts and parts its units' trigger counts down; its project's row, its step and batch; its fence.
 */
export const DOCUMENT_ROOTS: readonly string[] = ['documents', 'ingest_jobs', 'tier3_namespaces', 'vocabulary_counts', 'vocabulary_parts', 'identity_steps', 'document_fences', 'document_changes'];

/** What a document's deletion reads of its row under its lock: what its retirements, its walk and its upkeep name, and its source, which its fence keys. */
export const SOURCE_COLUMNS = {
    briefNs: documents.briefNs, version: documents.version, clusterId: documents.clusterId, ownerKind: documents.ownerKind, ownerId: documents.ownerId,
    sourceDoc: documents.sourceDoc,
};

/** A document's source as its deletion read it, its row locked FOR UPDATE (SOURCE_COLUMNS). */
export type SourceHeld = {
    readonly briefNs: string | null; readonly version: number; readonly clusterId: string; readonly ownerKind: string; readonly ownerId: string; readonly sourceDoc: string;
};

/** A document by its project and its id, and, where an administrator asks, the Space it must be in and the session's proof. */
export type DocumentErased = {
    readonly projectId: string; readonly documentId: string; readonly asked?: { readonly proof: SessionProof; readonly clusterId: string };
};

/** The rollback of a document's deletion that found nothing it may take: its Space's counter, where it moved it, moved back with it. */
class NothingErased extends Error {}

/**
 * A document's deletion, one transaction: its Space's counter moved first (counterMoved), an administrator's only where she may delete it there (askedDocument);
 * its row locked with the documents bound to it (heldWithBinders); its held pages ended at `now`; the row deleted with its rows, what named it replaced cleared,
 * the writes it named retired; every answer derived from it retired; last, its fence, its project's rows and the upkeep (deleteSource). Then, committed, a memory's settling.
 */
export async function eraseDocument(db: Database, document: DocumentErased, now: () => Date = () => new Date()): Promise<DocumentErasureReport> {
    let caller: AdministrationCaller | undefined;
    let space: string | null | undefined;
    let memories: string[] = [];
    for (let attempt = 1; space === undefined; attempt += 1) {
        try {
            space = await db.transaction(async (tx) => {
                const theDocument = and(eq(documents.projectId, document.projectId), eq(documents.documentId, document.documentId));
                const locked = document.asked === undefined
                    ? await counterMoved(tx, document.projectId, tx.select({ cluster_id: documents.clusterId }).from(documents).where(theDocument))
                        .then(async () => boundOf(await heldWithBinders(tx, document.projectId, sql`SELECT ${document.documentId}::pg_catalog.text AS document_id`)))
                    : await askedDocument(tx, document.projectId, document.asked, theDocument).then((asked) => {
                        caller = asked.caller;
                        return asked.locked;
                    });
                const [held] = locked.held;
                if (held === undefined) throw new NothingErased();
                await deleteSource(tx, document.projectId, [held], now(), locked.bindings);
                memories = memoriesAmong([held]);
                return held.clusterId;
            });
        } catch (error) {
            if (error instanceof NothingErased) {
                space = null;
                break;
            }
            // Where Postgres breaks a deadlock or refuses a serialization, the one it ended runs again, up to ATTEMPTS, every transaction's rule.
            if (attempt >= ATTEMPTS || !triedAgain(error)) throw error;
        }
    }
    if (space !== null) await bindingsSettled(db, document.projectId, memories);
    return { erased: space !== null, ...(caller === undefined ? {} : { caller }) };
}

/** A document a deletion of its source holds: its id, and its row as SOURCE_COLUMNS reads it. */
export type SourceDocument = SourceHeld & { readonly documentId: string };

/**
 * Documents' deletion as one set in the transaction that holds their rows, as `held` reads them, with what their lock found bound to them: deleted at `at` with
 * their rows, what named them replaced cleared (deleteDocuments), every answer derived from them retired, a fact unlisted (documentsWalked); last, in one statement,
 * each one's fence by its source's key, a fact's id's row but a published copy's, its project's row, its step asked and what they left born added to the batch, the upkeep.
 */
export async function deleteSource(tx: Transaction, projectId: string, held: readonly SourceDocument[], at: Date, bindings: Bindings): Promise<DocumentsTaken> {
    const taking = held.map((d) => ({ documentId: d.documentId, briefNs: d.briefNs, version: d.version, clusterId: d.clusterId, sourceDoc: d.sourceDoc }));
    const taken = await deleteDocuments(tx, projectId, taking, bindings, at, taking.map((d) => d.documentId));
    const { written } = await documentsWalked(tx, projectId, taking, taken.taken);
    // A fact's id's row goes with it, its writer and its turn; a copy's stays, bound to its gesture's turn: a fact is published once (turnRoute.ts).
    const facts = factsOf(taking);
    const roots = [...DOCUMENT_ROOTS, ...(taken.typesChanged.length === 0 ? [] : ['record_types']), ...(written === 0 ? [] : ['conversations']),
        ...(facts.length === 0 ? [] : ['memory_ids'])];
    const batch = batchAdded(projectId, instant(at.getTime()), sql`SELECT pg_catalog.unnest(${sql.param(taken.born)}::pg_catalog.text[])`,
        { deletion: true, counted: sql`false`, after: ['fence', 'ids'] });
    const ask = upkeepAsk({ roots, spaces: [...new Set(held.map((d) => d.clusterId))].sort().map((clusterId) => ({ projectId, clusterId })) }, sql`batch_added`);
    const column = (of: (d: SourceDocument) => string | null) => sql`pg_catalog.unnest(${sql.param(held.map(of))}::pg_catalog.text[])`;
    await tx.execute(sql`WITH fence AS (
    INSERT INTO core.document_fences AS f (project_id, cluster_id, source_key, ticket, open_versions)
    SELECT ${projectId}, h.cluster_id, core.document_fence_key(h.owner_kind, h.owner_id, h.source_doc), pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass),
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(h.unfinished::pg_catalog.jsonb))
    FROM ROWS FROM (${column((d) => d.clusterId)}, ${column((d) => d.ownerKind)}, ${column((d) => d.ownerId)}, ${column((d) => d.sourceDoc)},
        ${column((d) => JSON.stringify(taken.unfinished.get(d.documentId)!))}) AS h(cluster_id, owner_kind, owner_id, source_doc, unfinished)
    ON CONFLICT (project_id, cluster_id, source_key)
        DO UPDATE SET ticket = GREATEST(f.ticket, excluded.ticket), open_versions = f.open_versions || excluded.open_versions
    RETURNING f.ticket
),
ids AS (
    DELETE FROM core.memory_ids m WHERE m.project_id = ${projectId} AND m.published_from IS NULL AND (m.cluster_id, m.memory_id) IN (
        SELECT * FROM ROWS FROM (pg_catalog.unnest(${sql.param(facts.map((f) => f.space))}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(facts.map((f) => f.id))}::pg_catalog.text[])))
    RETURNING 1
),
${batch.cte},
${ask.cte}
SELECT (SELECT pg_catalog.count(*) FROM fence)::pg_catalog.int4 AS "fenced", (SELECT pg_catalog.count(*) FROM ids)::pg_catalog.int4 AS "ids",
    (SELECT pg_catalog.count(*) FROM upkeep_asked)::pg_catalog.int4 AS "asked", ${batch.told} AS "batchTold", ${ask.told} AS "told"`);
    return taken;
}

/**
 * A document a deletion holds, its row locked FOR UPDATE: its id, its brief's namespace, which its retirement names, its newest version, and its
 * Space and its id there, which say whether it is a fact a chat's turn remembered.
 */
export type DocumentHeld = {
    readonly documentId: string; readonly briefNs: string | null; readonly version: number; readonly clusterId: string; readonly sourceDoc: string;
};

/** A document bound to those a deletion takes, locked with them: its id, and the memory its version replaces, none where a held page's job alone binds it. */
export type Binder = { readonly documentId: string; readonly replaces: string | null };

/**
 * What the lock of the documents a deletion takes found bound to them (heldWithBinders): whether a job of any state names one of them as the memory
 * its write replaces, and the documents bound to them, which it locked with them.
 */
export type Bindings = { readonly bound: boolean; readonly binders: readonly Binder[] };

/** A row of heldWithBinders: its document's source, its id, the memory its version replaces, whether the deletion takes it and, taken, whether a job names it. */
export type BoundRow = SourceHeld & { readonly documentId: string; readonly replaces: string | null; readonly taken: boolean; readonly bound: boolean };

/**
 * The lock of the documents a deletion takes, `taken` a SELECT of their ids as `document_id` read with no lock, and of those bound to them by their version or a held
 * page's job, found by the replacements' indexes, one set FOR UPDATE in their ids' order, as a stage and a person's erasure lock documents, so that their clearing takes
 * none out of that order (bindingsTaken). Each row as BoundRow reads it, its column tested outside every subquery, so that no table of one reads it as its own.
 */
export function heldWithBinders(tx: Executor, projectId: string, taken: SQL) {
    const set = tx.$with('taken_set', { documentId: sql<string>`document_id`.as('document_id') }).as(taken);
    const ofSet = tx.select({ documentId: set.documentId }).from(set);
    const byRow = tx.select({ documentId: documents.documentId }).from(documents)
        .where(and(eq(documents.projectId, projectId), inArray(documents.replacesDocument, ofSet)));
    const byJob = sql`SELECT j.document_id FROM core.ingest_jobs j WHERE j.project_id = ${projectId} AND j.replaces_document IN ${ofSet} AND j.kind = 'page' AND j.state = 'held'`;
    const naming = sql`SELECT j.replaces_document FROM core.ingest_jobs j WHERE j.project_id = ${projectId} AND j.replaces_document IN ${ofSet}`;
    return tx.with(set).select({
        ...SOURCE_COLUMNS, documentId: documents.documentId, replaces: documents.replacesDocument,
        taken: sql<boolean>`${documents.documentId} IN ${ofSet}`.as('taken'), bound: sql<boolean>`${documents.documentId} IN (${naming})`.as('bound'),
    }).from(documents).where(and(eq(documents.projectId, projectId), sql`${documents.documentId} IN (${ofSet} UNION ${byRow} UNION ${byJob})`))
        .orderBy(asc(documents.documentId)).for('update');
}

/** The documents a deletion's lock took and what it found bound to them, off its rows (heldWithBinders). */
export function boundOf(rows: readonly BoundRow[]): { readonly held: BoundRow[]; readonly bindings: Bindings } {
    const held = rows.filter((row) => row.taken);
    return { held, bindings: { bound: held.some((row) => row.bound), binders: rows.filter((row) => !row.taken).map((row) => ({ documentId: row.documentId, replaces: row.replaces })) } };
}

/**
 * What names the documents `ids` a deletion takes as the memory a write replaces cleared, in one statement: the versions of `binders`, locked with them
 * (heldWithBinders), and their live change rows (unlinkedChanges), then every job that bound one, whatever its state, its request's `replaces` with it, its
 * reason kept, so that the request asked again answers unbound, as for a memory none holds. The gestures' copies among those it cleared (factsUnlisted).
 */
async function bindingsTaken(tx: Transaction, projectId: string, ids: readonly string[], binders: readonly Binder[]): Promise<MemoryPlace[]> {
    const rows = tx.update(documents).set({ replacesDocument: null, replacesVersion: null, replacesBecause: null })
        .where(and(eq(documents.projectId, projectId), inArray(documents.documentId, binders.map((b) => b.documentId)), inArray(documents.replacesDocument, [...ids])))
        .returning({ clusterId: documents.clusterId, sourceDoc: documents.sourceDoc, documentId: documents.documentId });
    return [...await tx.execute<MemoryPlace>(sql`WITH unbound_rows AS (${rows.getSQL()}),
${unlinkedChanges(projectId, sql`SELECT u.document_id FROM unbound_rows u`, sql`${sql.param([...ids])}::pg_catalog.text[]`)},
unbound_jobs AS (
    UPDATE core.ingest_jobs j SET replaces_document = NULL, replaces_version = NULL,
        request = CASE WHEN j.request ? 'replaces' THEN j.request - 'replaces' ELSE j.request END
    WHERE j.project_id = ${projectId} AND j.replaces_document = ANY (${sql.param([...ids])}::pg_catalog.text[]) AND (SELECT pg_catalog.count(*) FROM unbound_rows) >= 0
    RETURNING j.cluster_id, j.memory_id
)
SELECT m.cluster_id AS "space", m.memory_id AS "id" FROM core.memory_ids m
WHERE m.project_id = ${projectId} AND m.published_from IS NOT NULL AND (m.cluster_id, m.memory_id) IN (
    SELECT r.cluster_id, pg_catalog.substr(r.source_doc, 5) FROM unbound_rows r WHERE r.source_doc LIKE 'mem\\_%'
    UNION SELECT u.cluster_id, u.memory_id FROM unbound_jobs u)`)];
}

/** The memories among documents a deletion took, by their ids: what a write replaces, and so what its settling clears (bindingsSettled). */
export const memoriesAmong = (held: ReadonlyArray<{ readonly documentId: string; readonly sourceDoc: string }>): string[] =>
    held.flatMap((d) => (d.sourceDoc.startsWith('mem_') ? [d.documentId] : []));

/**
 * What names the memories `ids` replaced cleared once their deletion has committed, in one statement of its own, so that a write that bound one in the
 * deletion's flight, past its lock, is taken too: the documents bound to them locked as that lock takes them (heldWithBinders), each after any stage that holds
 * it, their binding cleared as each stands after that wait, their change rows moved, then every job's; the gestures' copies among them walked (derivedAnswers.ts).
 */
export async function bindingsSettled(db: Executor, projectId: string, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const taken = sql`${sql.param([...ids])}::pg_catalog.text[]`;
    const locked = heldWithBinders(db, projectId, sql`SELECT pg_catalog.unnest(${taken}) AS document_id`);
    const named = sql`${documents.replacesDocument} = ANY (${taken})`;
    const rows = db.update(documents).set({
        replacesDocument: sql`CASE WHEN ${named} THEN NULL ELSE ${documents.replacesDocument} END` as unknown as string,
        replacesVersion: sql`CASE WHEN ${named} THEN NULL ELSE ${documents.replacesVersion} END` as unknown as number,
        replacesBecause: sql`CASE WHEN ${named} THEN NULL ELSE ${documents.replacesBecause} END` as unknown as string,
    }).where(and(eq(documents.projectId, projectId), sql`${documents.documentId} IN (SELECT l.document_id FROM settling l)`))
        .returning({ clusterId: documents.clusterId, sourceDoc: documents.sourceDoc, documentId: documents.documentId });
    const copies = [...await db.execute<MemoryPlace>(sql`WITH settling AS (${locked.getSQL()}),
settled_rows AS (${rows.getSQL()}),
${unlinkedChanges(projectId, sql`SELECT r.document_id FROM settled_rows r`, taken)},
settled_jobs AS (
    UPDATE core.ingest_jobs j SET replaces_document = NULL, replaces_version = NULL,
        request = CASE WHEN j.request ? 'replaces' THEN j.request - 'replaces' ELSE j.request END
    WHERE j.project_id = ${projectId} AND j.replaces_document = ANY (${taken}) AND (SELECT pg_catalog.count(*) FROM settled_rows) >= 0
    RETURNING j.cluster_id, j.memory_id
)
SELECT m.cluster_id AS "space", m.memory_id AS "id" FROM core.memory_ids m
WHERE m.project_id = ${projectId} AND m.published_from IS NOT NULL AND (m.cluster_id, m.memory_id) IN (
    SELECT r.cluster_id, pg_catalog.substr(r.source_doc, 5) FROM settled_rows r WHERE r.source_doc LIKE 'mem\\_%'
    UNION SELECT u.cluster_id, u.memory_id FROM settled_jobs u)`)];
    if (copies.length > 0) await retireDerived(db, projectId, { ...NOTHING_TAKEN, copies }, 'deleted');
}

/** A fact's document's id in its Space: `mem_` and an id of the core's reserved form, which only a chat's turn writes (core.memory_ids_fact_chk). */
const FACT_SOURCE = /^mem_([89a-f][0-9a-f]{31})$/;
/** The first `count` versions of a document, each as an answer's source names it (DOCUMENT_VERSION). */
const versionsOf = (documentId: string, count: number): string[] => Array.from({ length: count }, (_, v) => `${documentId}:${v + 1}`);

/** The facts among `held`, by their Space and their ids there. */
const factsOf = (held: readonly DocumentHeld[]): MemoryPlace[] => held.flatMap((d) => { const id = FACT_SOURCE.exec(d.sourceDoc)?.[1]; return id === undefined ? [] : [{ space: d.clusterId, id }]; });

/**
 * The rows `a` of the project's threads that list one of `facts`, a FROM list and its condition: each fact's turn's answer, or a turn of rows's own row, which
 * lists the facts it kept and the copy its gesture published, `l.ids` those of `facts` it lists. What the walk locks and the unlisting writes (documentsWalked).
 */
const listingOf = (projectId: string, facts: readonly MemoryPlace[]): SQL => sql`(
    SELECT t.cluster_id, t.conversation_id, t.position, pg_catalog.array_agg(g.memory_id) AS ids FROM core.memory_ids g
    JOIN core.conversation_messages t ON t.project_id = ${projectId} AND t.cluster_id = g.cluster_id AND t.conversation_id = g.conversation_id AND t.family_id = g.turn_message
    WHERE g.project_id = ${projectId} AND g.conversation_id IS NOT NULL AND (g.cluster_id, g.memory_id) IN (
        SELECT * FROM ROWS FROM (pg_catalog.unnest(${sql.param(facts.map((f) => f.space))}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(facts.map((f) => f.id))}::pg_catalog.text[])))
    GROUP BY t.cluster_id, t.conversation_id, t.position
) l JOIN core.conversation_messages a ON a.project_id = ${projectId} AND a.cluster_id = l.cluster_id AND a.conversation_id = l.conversation_id
    AND ((a.position = l.position + 1 AND a.role = 'answer') OR (a.position = l.position AND a.role = 'turn'))
WHERE a.answer IS NOT NULL AND a.answer ? 'memory'`;

/**
 * The `facts` taken out of the rows that list them, in one statement (listingOf): each lists them by their ids and masked texts, which go with the fact; its
 * tags kept where its text or what is left of its member still names them. Its rows held already by the walk, in their places' order (documentsWalked).
 */
async function factsUnlisted(tx: Transaction, projectId: string, facts: readonly MemoryPlace[]): Promise<number> {
    return (await tx.execute(sql`WITH held AS (
    SELECT a.ctid AS at, l.ids, a.answer FROM ${listingOf(projectId, facts)}
    ORDER BY a.cluster_id, a.conversation_id, a.position FOR UPDATE OF a
),
written AS (
    SELECT h.at, CASE WHEN h.answer -> 'memory' -> 'publication' ->> 'memoryId' = ANY (h.ids) THEN k.answer #- '{memory,publication}' ELSE k.answer END AS answer
    FROM held h CROSS JOIN LATERAL (SELECT pg_catalog.jsonb_set(h.answer, '{memory,remembered}', coalesce((SELECT pg_catalog.jsonb_agg(e.value ORDER BY e.n)
        FROM pg_catalog.jsonb_array_elements(coalesce(h.answer -> 'memory' -> 'remembered', '[]'::pg_catalog.jsonb)) WITH ORDINALITY AS e(value, n)
        WHERE NOT (e.value ->> 'memoryId' = ANY (h.ids))), '[]'::pg_catalog.jsonb)) AS answer) k
)
UPDATE core.conversation_messages a SET answer = w.answer,
    tags = ARRAY(SELECT g.tag FROM pg_catalog.unnest(a.tags) AS g(tag) WHERE pg_catalog.strpos(a.text, g.tag) > 0 OR pg_catalog.strpos(w.answer::pg_catalog.text, g.tag) > 0)
FROM written w WHERE a.ctid = w.at RETURNING 1`)).length;
}

/**
 * What a deletion of documents took: the types it withdrew or kept without its text, by name; the writes, versions, facts and copies its walk
 * reads, the copies' replacement cleared; the identities its rows named, which its last statement adds to its project's day's batch (stepAsks.ts,
 * batchAdded); whether a passage it took or a held page's request held a key of a name in clear; and, by document, the versions sent whole that it
 * left short of their last page (unfinishedVersions), which its source's fence names.
 */
export type DocumentsTaken = {
    readonly typesChanged: string[]; readonly taken: Taken; readonly born: readonly string[]; readonly keyed: boolean; readonly unfinished: ReadonlyMap<string, readonly string[]>;
};

/**
 * The versions sent whole of a document that is deleted that are short of their last page, by their ids: those whose receipts are incomplete, the one open on it among them, and
 * those no later page of which is taken (core.overtaken_versions). With the document go the rows that say so, and a page of one that came after would make the source anew as a
 * version whose first pages are gone. Read in the statement that deletes, past the row's lock, so that what a page in flight wrote of them is read too. One SQL in another, so that
 * the row's columns are named with their table inside the sub-select.
 */
const unfinishedVersions = (d: { readonly projectId: AnyColumn; readonly documentId: AnyColumn }) => sql<string[]>`${sql`ARRAY(
    SELECT r.version_id FROM core.document_receipts AS r WHERE r.project_id = ${d.projectId} AND r.document_id = ${d.documentId} AND NOT r.complete
    UNION SELECT o.version_id FROM core.overtaken_versions AS o WHERE o.project_id = ${d.projectId} AND o.document_id = ${d.documentId} ORDER BY 1)`}`;

/**
 * The walk of the documents `held` a deletion took, and of what it `taken` (derivedAnswers.ts), counting as `counted` says: every answer derived from them retired, the
 * rows that list a fact among them locked in its one set, as every taker of the threads' rows takes them, then those facts taken out of them (factsUnlisted). How many
 * rows of the threads it wrote, the copies' turns of rows among them, and whether an answer it retired held a key. Not a chat's deletion's: a fact's listing is its thread's.
 */
export async function documentsWalked(tx: Transaction, projectId: string, held: readonly DocumentHeld[], taken: Taken, counted: WalkCounted = 'never'):
    Promise<{ readonly written: number; readonly keyed: boolean }> {
    const facts = factsOf(held);
    if (facts.length === 0) {
        const walked = await retireDerived(tx, projectId, taken, 'deleted', undefined, counted);
        return { written: walked.retired + taken.copies.length, keyed: walked.keyed };
    }
    const walked = await retireDerived(tx, projectId, taken, 'deleted', sql`SELECT a.cluster_id, a.conversation_id, a.position, NULL::pg_catalog.text AS ns, false AS place,
    false AS going FROM ${listingOf(projectId, facts)}`, counted);
    return { written: walked.retired + await factsUnlisted(tx, projectId, facts) + taken.copies.length, keyed: walked.keyed };
}

/**
 * What a deletion of documents read of those whose rows it locked before it deletes them: the documents, the namespaces their passages and their
 * records name, the automatic types they may leave with no user, locked, and the ids their records' tags hold.
 */
export type DocumentsTyped = {
    readonly held: readonly DocumentHeld[]; readonly written: ReadonlyArray<{ readonly ns: string | null }>; readonly typeIds: readonly string[]; readonly named: readonly string[];
    /** Whether a passage of theirs holds a key of a name in clear, read with its namespace: their briefs and records keep in clear no name it does not (derived masking's rule 2). */
    readonly keyed: boolean;
};

/**
 * The documents whose rows a deletion locked, as one set, read in its transaction: their passages' namespaces, and in one statement their records' and
 * the ids their tags hold, and the automatic types they may leave with no user, locked in their ids' order (createdTypes.ts) -- the catalog after the
 * documents and before any thread's row, as every deletion and a person's erasure take them. Nothing where it holds none.
 */
export async function documentsTyped(tx: Transaction, projectId: string, held: readonly DocumentHeld[]): Promise<DocumentsTyped> {
    if (held.length === 0) return { held, written: [], typeIds: [], named: [], keyed: false };
    const ids = held.map((d) => d.documentId);
    const pages = await tx.selectDistinct({ ns: passages.tier3Ns, keyed: sql<boolean>`${keyed(passages.erasureKeys, passages.pieceKeys)}` }).from(passages)
        .where(and(eq(passages.projectId, projectId), inArray(passages.documentId, ids)));
    const created = createdBy(tx, projectId, ids);
    const ofRecords = await tx.with(created).select({ ns: sql<string | null>`NULL::pg_catalog.text`, typeId: sql<string | null>`${created.typeId}`,
        ids: sql<string[] | null>`NULL::pg_catalog.text[]` }).from(created)
        .unionAll(tx.selectDistinct({ ns: memories.tier3Ns, typeId: sql<string | null>`NULL::pg_catalog.text`,
            ids: sql<string[] | null>`ARRAY(SELECT ${tagEntity(sql`t.tag`)} FROM pg_catalog.unnest(${memories.tags}) AS t(tag))` }).from(memories)
            .where(and(eq(memories.projectId, projectId), inArray(memories.documentId, ids))));
    return {
        held, written: [...pages, ...ofRecords.filter((r) => r.typeId === null)], typeIds: ofRecords.flatMap((r) => (r.typeId === null ? [] : [r.typeId])),
        named: ofRecords.flatMap((r) => r.ids ?? []), keyed: pages.some((r) => r.keyed),
    };
}

/**
 * What a deletion does to the documents `typed` read, with those bound to them as its lock found them (`bindings`), in its transaction: held pages ended
 * at `at`; what names them replaced cleared (bindingsTaken); their rows deleted, the ids they name read, the change rows of `tombstoned`, all or none, turned
 * into tombstones and the others' deleted (a Space's) in that statement; the types withdrawn and the namespaces retired where no row names them.
 */
export async function documentsDeleted(tx: Transaction, projectId: string, typed: DocumentsTyped, bindings: Bindings, at: Date,
    tombstoned: readonly string[]): Promise<DocumentsTaken> {
    const { held } = typed;
    if (held.length === 0) return { typesChanged: [], taken: NOTHING_TAKEN, born: [], keyed: false, unfinished: new Map() };
    const ids = held.map((d) => d.documentId);
    const heldPages = tx.$with('held_pages').as(tx.select({
        jobId: ingestJobs.jobId, ns: ingestJobs.tier3Ns, ids: sql<string[]>`ARRAY(SELECT pg_catalog.jsonb_object_keys(${ingestJobs.typeMap}))`.as('type_ids'),
        keyed: sql<boolean>`${requestKeyed(ingestJobs.request)}`.as('keyed'),
    }).from(ingestJobs)
        .where(and(eq(ingestJobs.projectId, projectId), inArray(ingestJobs.documentId, ids), eq(ingestJobs.kind, 'page'), eq(ingestJobs.state, 'held')))
        .orderBy(asc(ingestJobs.jobId)).for('update'));
    const ended = await tx.with(heldPages).update(ingestJobs).set({
        state: 'failed', outcome: VERSION_INCOMPLETE, finishedAt: at, request: null, typeMap: null, tier3Ns: null, sealed: null,
    }).from(heldPages).where(eq(ingestJobs.jobId, heldPages.jobId))
        .returning({ ns: heldPages.ns, ids: heldPages.ids, keyed: heldPages.keyed });
    // A statement only where the lock found a job or a document naming one of them: a deletion of memories nothing replaced pays none.
    const copies = bindings.bound || bindings.binders.some((b) => b.replaces !== null && ids.includes(b.replaces)) ? await bindingsTaken(tx, projectId, ids, bindings.binders) : [];
    const writes = namespacesOf([...typed.written, ...held.map((d) => ({ ns: d.briefNs })), ...ended]);
    // The ids their rows name, read in the statement that deletes them: their pages' and their brief's, as their units hold their tags', their writes' URL
    // writings', both of each pair, and their sessions'; with their records' and their held pages', what they may leave born.
    const named = tx.$with('named').as(tx.select({ id: sql<string>`pg_catalog.unnest(${vocabularyUnits.ids})`.as('id') }).from(vocabularyUnits)
        .where(and(eq(vocabularyUnits.projectId, projectId), anyOf(vocabularyUnits.documentId, ids)))
        .unionAll(tx.select({ id: sql<string>`pg_catalog.unnest(ARRAY[${urlWritings.standsFor}, ${urlWritings.writingId}])`.as('id') }).from(urlWritings)
            .where(and(eq(urlWritings.projectId, projectId), anyOf(urlWritings.ns, writes)))));
    // The change rows of the documents no tombstone stands for deleted in the statement that deletes them; none asked where each has its tombstone.
    const untombstoned = ids.filter((id) => !tombstoned.includes(id));
    const gone = await tx.with(named, tombstonesOf(tx, projectId, tombstoned), ...(untombstoned.length === 0 ? [] : [changesGone(tx, projectId, untombstoned)])).delete(documents)
        .where(and(eq(documents.projectId, projectId), anyOf(documents.documentId, ids)))
        .returning({
            documentId: documents.documentId, session: documents.sessionKnown, named: sql<string[]>`ARRAY(SELECT n.id FROM ${named} n)`,
            unfinished: unfinishedVersions({ projectId: documents.projectId, documentId: documents.documentId }),
        });
    const { names: typesChanged, versions: typesTaken } = await withdrawUnnamed(tx, projectId, ids, typed.typeIds);
    await retireUnnamed(tx, projectId, writes);
    const versions = held.flatMap((d) => versionsOf(d.documentId, d.version));
    const facts = held.flatMap((d) => FACT_SOURCE.exec(d.sourceDoc)?.[1] ?? []);
    const born = new Set([...ended.flatMap((p) => p.ids), ...typed.named, ...gone.flatMap((d) => [...d.named, ...d.session])]);
    return {
        typesChanged, taken: { writes, versions, facts, copies, types: typesTaken }, born: [...born].sort(), keyed: typed.keyed || ended.some((p) => p.keyed),
        unfinished: new Map(gone.map((d) => [d.documentId, d.unfinished])),
    };
}

/**
 * The documents whose rows a deletion locked with those bound to them (`bindings`) deleted as one set, in its transaction: read, their types locked
 * (documentsTyped), then deleted (documentsDeleted), the change rows of `tombstoned` turned into tombstones.
 */
export async function deleteDocuments(tx: Transaction, projectId: string, held: readonly DocumentHeld[], bindings: Bindings, at: Date,
    tombstoned: readonly string[]): Promise<DocumentsTaken> {
    return documentsDeleted(tx, projectId, await documentsTyped(tx, projectId, held), bindings, at, tombstoned);
}

/**
 * The first statements of a document's deletion an administrator asks: its Space's counter moved in the statement that reads the caller, only where she
 * administers the project and the document is of that Space; then the document locked with those bound to it (heldWithBinders) and the audit's line
 * written by the subject read. Nothing held, and no counter moved, where the first found none.
 */
async function askedDocument(tx: Transaction, projectId: string, asked: NonNullable<DocumentErased['asked']>, theDocument: SQL | undefined) {
    const ofSpace = tx.select({ clusterId: documents.clusterId }).from(documents).where(and(theDocument, eq(documents.clusterId, asked.clusterId), sql`EXISTS (SELECT 1 FROM admin)`));
    // One row whatever the caller's read finds (administrationCallerCte).
    const row = (await counterMoved<AdministrationCallerRow & { readonly cluster_id: string | null }>(tx, projectId, sql`WITH ${administrationCallerCte(tx, asked.proof, projectId)},
admin AS (${ADMINISTERING_CALLER})
SELECT ${CALLER_COLUMNS}, (${ofSpace.getSQL()}) AS cluster_id FROM caller`))!;
    const caller = administrationCallerOf(row);
    if (row.cluster_id === null || caller.session === null) return { caller, locked: { held: [], bindings: { bound: false, binders: [] } } };
    const locked = heldWithBinders(tx, projectId, tx.select({ documentId: documents.documentId }).from(documents).where(theDocument).getSQL());
    const [lock] = await tx.execute<{ readonly held: BoundRow | null; readonly binders: Binder[] }>(sql`WITH held AS (${locked.getSQL()}),
audited AS (
    INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind)
    SELECT p.project_id, p.incarnation_id, 'subject', ${caller.session.subject}, 'document' FROM held h, core.projects p WHERE p.project_id = ${projectId} AND h.taken
    RETURNING 1
)
SELECT (SELECT pg_catalog.json_build_object('briefNs', h.brief_ns, 'version', h.version, 'clusterId', h.cluster_id, 'ownerKind', h.owner_kind,
    'ownerId', h.owner_id, 'sourceDoc', h.source_doc, 'documentId', h.document_id, 'replaces', h.replaces_document, 'taken', h.taken,
    'bound', h.bound) FROM held h WHERE h.taken) AS "held",
    (SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_object('documentId', h.document_id, 'replaces', h.replaces_document) ORDER BY h.document_id), '[]'::pg_catalog.json)
        FROM held h WHERE NOT h.taken) AS "binders"`);
    const held = lock?.held == null ? [] : [lock.held];
    return { caller, locked: { held, bindings: { bound: held.some((h) => h.bound), binders: lock?.binders ?? [] } } };
}

/**
 * The vectors of `records` cleared in their Spaces' partitions, in one statement that names those Spaces' keys alone, so that no other
 * partition is planned: the Spaces whose partition it changed, each once.
 */
async function clearRecordVectors(tx: Transaction, projectId: string, records: ReadonlyArray<{ readonly clusterId: string; readonly memoryId: string }>): Promise<string[]> {
    if (records.length === 0) return [];
    const cleared = await tx.update(recordVectors).set({ embedding: null, embeddingModel: null })
        .where(and(anyOf(recordVectors.spaceKey, [...new Set(records.map((r) => spaceKeyOf(projectId, r.clusterId)))]), eq(recordVectors.projectId, projectId),
            sql`(${recordVectors.clusterId}, ${recordVectors.memoryId}) IN (SELECT * FROM unnest(${sql.param(records.map((r) => r.clusterId))}::pg_catalog.text[],
                ${sql.param(records.map((r) => r.memoryId))}::pg_catalog.text[]))`))
        .returning({ clusterId: recordVectors.clusterId });
    return [...new Set(cleared.map((c) => c.clusterId))];
}

/** A typed record's lines with each field's name of `renames` renamed where it heads a line (packages/masker-wire, recordLines). */
function linesRenamed(lines: SQL, renames: ReadonlyArray<readonly [string, string]>): SQL {
    return renames.reduce((text, [old, renamed]) => sql`pg_catalog.regexp_replace(${text}, ${`(^|\n)${old}: `}, ${`\\1${renamed}: `}, 'g')`, lines);
}

/** A typed write's passage with its type's name renamed where it heads a record, `<name> <number>`, and each field's where it heads a line. */
function headsRenamed(text: string, typeName: string, to: string, renames: ReadonlyArray<readonly [string, string]>): string {
    const heads = text.replace(new RegExp(`(^|\n)${typeName} ([1-9][0-9]*)(?=\n|$)`, 'gu'), (_all, before: string, n: string) => `${before}${to} ${n}`);
    return renames.reduce((out, [old, renamed]) => out.replace(new RegExp(`(^|\n)${old}: `, 'gu'), (_all, before: string) => `${before}${renamed}: `), heads);
}

/** The records of a version whose type or fields an erasure renamed, which follow the names: `followed`, as CatalogAfter holds it. */
function ofFollowed(followed: CatalogAfter['followed']) {
    return or(...followed.map((f) => and(eq(memories.memoryType, f.typeName), eq(memories.typeVersion, f.version))));
}

/**
 * A document whose typed write's records in flight, `typed` of the statement asking, are of a version named `name` and `version`, read in
 * the catalog of `projectId` by the id and number they name: whatever they name, they follow its fields' names as the records written do.
 */
function inFlightOf(typed: AnyColumn, projectId: string, versions: ReadonlyArray<{ readonly name: string; readonly version: number }>): SQL {
    return sql`(${typed} IS NOT NULL AND EXISTS (SELECT 1 FROM core.record_types AS t WHERE t.project_id = ${projectId}::pg_catalog.text
        AND t.type_id = ${typed} -> 'type' ->> 'id' AND t.version = (${typed} -> 'type' ->> 'version')::pg_catalog.int4
        AND (t.type_name, t.version) IN (SELECT * FROM ROWS FROM (pg_catalog.unnest(${sql.param(versions.map((v) => v.name))}::pg_catalog.text[]),
            pg_catalog.unnest(${sql.param(versions.map((v) => v.version))}::pg_catalog.int4[])))))`;
}

/**
 * The documents of the project's rows that hold her, by id: a document's own lists, its session's names by her ids, a passage's, a
 * record's -- of the document, by her handles or by a participant row of hers --, a form written as one with her tag; and of the
 * records that follow a name of the catalog renamed (`followed`), written or in flight.
 */
async function documentsHolding(tx: Transaction, erasure: PersonErasure, handles: readonly string[], followed: CatalogAfter['followed']): Promise<string[]> {
    const rows = await tx.select({ documentId: documents.documentId }).from(documents).where(and(eq(documents.projectId, erasure.projectId), or(
        overlaps(documents.tags, erasure.tags), overlaps(documents.erasureKeys, erasure.erasureKeys), overlaps(documents.sessionKnown, idsOf(erasure.tags)),
        inArray(documents.documentId, tx.select({ documentId: passages.documentId }).from(passages).where(and(eq(passages.projectId, erasure.projectId),
            or(overlaps(passages.tags, erasure.tags), overlaps(passages.erasureKeys, erasure.erasureKeys))))),
        inArray(documents.documentId, tx.select({ documentId: memories.documentId }).from(memories).where(and(eq(memories.projectId, erasure.projectId),
            or(overlaps(memories.tags, erasure.tags), overlaps(memories.erasureKeys, erasure.erasureKeys),
                inArray(sql`(${memories.clusterId}, ${memories.memoryId})`, tx.select({ clusterId: recordParticipants.clusterId, memoryId: recordParticipants.memoryId })
                    .from(recordParticipants).where(and(eq(recordParticipants.projectId, erasure.projectId), anyOf(recordParticipants.participant, handles)))),
                ...(followed.length > 0 ? [ofFollowed(followed)] : []))))),
        ...(followed.length > 0 ? [inFlightOf(documents.typedRecords, erasure.projectId, followed.map((f) => ({ name: f.typeName, version: f.version })))] : []),
        inArray(documents.documentId, tx.select({ documentId: writtenAsOne.documentId }).from(writtenAsOne).where(and(eq(writtenAsOne.projectId, erasure.projectId),
            or(anyOf(writtenAsOne.longForm, erasure.tags), anyOf(writtenAsOne.shortForm, erasure.tags))))),
    ))).orderBy(documents.documentId);
    return rows.map((r) => r.documentId);
}

/**
 * The documents of `documentIds`, locked, in the order of their ids, each with its version and whether its session names her (`known`); and the names
 * their sessions hold cleared, once they are held.
 */
async function lockDocuments(tx: Transaction, erasure: PersonErasure, documentIds: readonly string[]):
    Promise<Map<string, { readonly clusterId: string; readonly sourceDoc: string; readonly version: number; readonly known: boolean }>> {
    const theirs = and(eq(documents.projectId, erasure.projectId), anyOf(documents.documentId, documentIds));
    const rows = await tx.select({ documentId: documents.documentId, clusterId: documents.clusterId, sourceDoc: documents.sourceDoc, version: documents.version,
        known: sql<boolean>`${overlaps(documents.sessionKnown, idsOf(erasure.tags))}` }).from(documents).where(theirs)
        .orderBy(documents.documentId).for('update');
    if (documentIds.length > 0) {
        await tx.update(documents).set({ sessionKnown: sql`'{}'::pg_catalog.text[]` }).where(and(theirs, sql`pg_catalog.cardinality(${documents.sessionKnown}) > 0`));
    }
    return new Map(rows.map(({ documentId, ...row }) => [documentId, row]));
}

/**
 * The documents whose every text the masker reads under her keys (hersAmong): of `holding`, one a row of which holds a name of hers in clear by its key,
 * which another of its rows may hold with none, its masking not having read it; and those of `found`, where a reading found such a row. None where no
 * name of hers has a key.
 */
async function documentsRead(tx: Transaction, erasure: PersonErasure, holding: readonly string[], found: readonly string[]): Promise<string[]> {
    if (erasure.erasureKeys.length === 0 || holding.length + found.length === 0) return [];
    const rows = await tx.select({ documentId: documents.documentId }).from(documents).where(and(eq(documents.projectId, erasure.projectId), or(
        anyOf(documents.documentId, found), and(anyOf(documents.documentId, holding), or(overlaps(documents.erasureKeys, erasure.erasureKeys),
            inArray(documents.documentId, tx.select({ documentId: passages.documentId }).from(passages).where(and(eq(passages.projectId, erasure.projectId),
                anyOf(passages.documentId, holding), overlaps(passages.erasureKeys, erasure.erasureKeys)))),
            inArray(documents.documentId, tx.select({ documentId: memories.documentId }).from(memories).where(and(eq(memories.projectId, erasure.projectId),
                anyOf(memories.documentId, holding), overlaps(memories.erasureKeys, erasure.erasureKeys)))))),
    ))).orderBy(documents.documentId);
    return rows.map((r) => r.documentId);
}

/**
 * Her rows of every store, each locked where `lock`, of the documents `locked` holds and of no document: the documents whose own lists hold her, the passages
 * and the lines of their tables, the records -- hers, and those that follow a name of the catalog renamed --, their participants; and every row
 * of the documents read whole (documentsRead). A row of a document no lock took is found by the search after it, and the transaction starts again.
 */
async function herRows(tx: Transaction, erasure: PersonErasure, handles: readonly string[], locked: readonly string[], whole: readonly string[], followed: CatalogAfter['followed'], lock = true) {
    const held = <Q extends { for(strength: 'update'): unknown }>(query: Q): Q => { if (lock) query.for('update'); return query; };
    // A document's own lists hold her, or it is read whole, or it carries a typed write's records in flight, whose passages a lock found her in.
    const docsRead = await held(tx.select({
        documentId: documents.documentId, briefNs: documents.briefNs, brief: jsonbAsStored(documents.brief), documentPeriodLabel: documents.documentPeriodLabel, tags: documents.tags,
        erasureKeys: documents.erasureKeys, pieceKeys: documents.pieceKeys, valueSubjects: jsonbAsStored(documents.valueSubjects), personalTags: documents.personalTags,
        typedRecords: jsonbAsStored(documents.typedRecords),
        // The version its records in flight are of, read in the erasure's project: its personal values, by which they are attributed, and its fields'
        // names in their order, by which their lines are rendered (inFlightValues).
        typedOf: sql<TypedOf | null>`(SELECT pg_catalog.json_build_object('personalValues', t.personal_values, 'fields', (SELECT pg_catalog.json_agg(f.e ->> 'name' ORDER BY f.n)
                FROM pg_catalog.jsonb_array_elements(t.fields) WITH ORDINALITY AS f(e, n)))
            FROM core.record_types AS t WHERE t.project_id = ${erasure.projectId}::pg_catalog.text AND t.type_id = ${documents.typedRecords} -> 'type' ->> 'id'
            AND t.version = (${documents.typedRecords} -> 'type' ->> 'version')::pg_catalog.int4)`.as('typed_of'),
    }).from(documents).where(and(eq(documents.projectId, erasure.projectId), anyOf(documents.documentId, locked),
        or(overlaps(documents.tags, erasure.tags), overlaps(documents.erasureKeys, erasure.erasureKeys), anyOf(documents.documentId, whole), isNotNull(documents.typedRecords))))
        .orderBy(documents.documentId));
    // The masker's marks of the passages a typed write's records in flight cite, of the version its stages read (documentStages.ts, ofVersion):
    // its stage 3 reads a record's values with its passage's (records.ts), so the erasure of the records in flight does too (inFlightValues).
    const inFlight = docsRead.filter((d) => d.typedRecords !== null).map((d) => d.documentId);
    const marked = inFlight.length === 0 ? [] : await tx.select({
        documentId: passages.documentId, ordinal: passages.ordinal, personalTags: passages.personalTags, erasureKeys: passages.erasureKeys,
    })
        .from(passages).innerJoin(documents, and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId), eq(documents.version, passages.version)))
        .where(and(eq(passages.projectId, erasure.projectId), anyOf(passages.documentId, inFlight)));
    const docs = docsRead.map((d) => ({ ...d, valueSubjects: standingWithHer(d, stringsOf(d.brief, BELOW_ROOT), erasure), typedMarks: new Map<number, PassageMarks>(marked.filter((m) => m.documentId === d.documentId)
        .map((m) => [m.ordinal, { personalTags: m.personalTags, erasureKeys: m.erasureKeys }])) }));
    // A typed write's document holding a record of hers, written or in flight, is read whole: a long record's lines are cut across passages
    // that name her not, each a piece of it (citedIn, piecesOf); of any other record of hers, the passage it cites.
    const typedHers = docs.filter((d) => d.typedRecords !== null && erasure.tags.some((tag) => JSON.stringify(d.typedRecords).includes(tag))).map((d) => d.documentId);
    const passagesRead = await held(tx.select({
        documentId: passages.documentId, ordinal: passages.ordinal, page: passages.page, isTable: passages.isTable, tier3Ns: passages.tier3Ns, text: passages.text, tags: passages.tags, erasureKeys: passages.erasureKeys,
        pieceKeys: passages.pieceKeys, valueSubjects: jsonbAsStored(passages.valueSubjects), mentionLookup: jsonbAsStored(passages.mentionLookup),
        personalTags: passages.personalTags, copiedFrom: passages.copiedFrom, copiedAs: passages.copiedAs,
    }).from(passages).where(and(eq(passages.projectId, erasure.projectId), anyOf(passages.documentId, locked),
        or(overlaps(passages.tags, erasure.tags), overlaps(passages.erasureKeys, erasure.erasureKeys), anyOf(passages.documentId, [...whole, ...typedHers]),
            exists(tx.select({ one: sql`1` }).from(memories).where(and(eq(memories.projectId, erasure.projectId), sql`${memories.documentId} = ${passages.documentId}`,
                or(overlaps(memories.tags, erasure.tags), overlaps(memories.erasureKeys, erasure.erasureKeys)),
                or(isNotNull(memories.recordMac), sql`${memories.passageOrdinal} = ${passages.ordinal}`)))))))
        .orderBy(passages.documentId, passages.ordinal));
    const found = passagesRead.map((p) => ({ ...p, valueSubjects: standingWithHer(p, [p.text], erasure) }));
    const lines = await held(tx.select({
        documentId: tableLines.documentId, tableNo: tableLines.tableNo, lineNo: tableLines.lineNo, ordinal: tableLines.ordinal, cells: tableLines.cells,
    }).from(tableLines).where(and(eq(tableLines.projectId, erasure.projectId),
        sql`(${tableLines.documentId}, ${tableLines.ordinal}) IN (SELECT * FROM unnest(${sql.param(found.map((p) => p.documentId))}::pg_catalog.text[],
            ${sql.param(found.map((p) => p.ordinal))}::pg_catalog.int4[]))`))
        .orderBy(tableLines.documentId, tableLines.tableNo, tableLines.lineNo));
    // A record names her as a participant too, which its tags hold by its writer's contract; read apart, in case one does not.
    const recordsRead = await held(tx.select({
        clusterId: memories.clusterId, memoryId: memories.memoryId, documentId: memories.documentId, tier3Ns: memories.tier3Ns, memoryType: memories.memoryType,
        typeVersion: memories.typeVersion, evidence: memories.evidence, eventPeriodLabel: memories.eventPeriodLabel, unitKey: jsonbAsStored(memories.unitKey),
        // Its type's personal values, which say whom a value of a field belongs to whatever that one's tag (standingWithHer).
        personalValues: sql<unknown>`(SELECT t.personal_values FROM core.record_types AS t WHERE t.project_id = ${erasure.projectId}::pg_catalog.text
            AND t.type_name = ${memories.memoryType} AND t.version = ${memories.typeVersion})`.as('personal_values'),
        content: memories.content, extractedFields: jsonbAsStored(memories.extractedFields), markFields: jsonbAsStored(memories.markFields), entityAnchors: memories.entityAnchors,
        tags: memories.tags, erasureKeys: memories.erasureKeys,
        pieceKeys: memories.pieceKeys, valueSubjects: jsonbAsStored(memories.valueSubjects), recordMac: memories.recordMac,
    }).from(memories).where(and(eq(memories.projectId, erasure.projectId), or(isNull(memories.documentId), anyOf(memories.documentId, locked)),
        or(overlaps(memories.tags, erasure.tags), overlaps(memories.erasureKeys, erasure.erasureKeys), anyOf(memories.documentId, whole),
            inArray(sql`(${memories.clusterId}, ${memories.memoryId})`, tx.select({ clusterId: recordParticipants.clusterId, memoryId: recordParticipants.memoryId })
                .from(recordParticipants).where(and(eq(recordParticipants.projectId, erasure.projectId), anyOf(recordParticipants.participant, handles)))),
            ...(followed.length > 0 ? [ofFollowed(followed)] : []))))
        .orderBy(memories.clusterId, memories.memoryId));
    const records = recordsRead.map(({ personalValues, ...record }) => ({
        ...record, valueSubjects: standingWithHer(record, recordTexts(record), erasure, namedByType(personalValues, record.extractedFields as Readonly<Record<string, unknown>> | null)),
    }));
    const participants = await held(tx.select({
        clusterId: recordParticipants.clusterId, memoryId: recordParticipants.memoryId, ordinal: recordParticipants.ordinal,
        participant: recordParticipants.participant, role: recordParticipants.role, rolePeriodLabel: recordParticipants.rolePeriodLabel,
    }).from(recordParticipants).where(and(eq(recordParticipants.projectId, erasure.projectId),
        sql`(${recordParticipants.clusterId}, ${recordParticipants.memoryId}) IN (SELECT * FROM unnest(
            ${sql.param(records.map((r) => r.clusterId))}::pg_catalog.text[], ${sql.param(records.map((r) => r.memoryId))}::pg_catalog.text[]))`))
        .orderBy(recordParticipants.clusterId, recordParticipants.memoryId, recordParticipants.ordinal));
    // The records written that cite those passages, hers or another's, where their evidence stands and how they attribute its values: what tells a
    // value's occurrences apart in a passage's rewrite (citedIn).
    const attributions = new Map(records.map((record) => [recordKey(record), record.valueSubjects]));
    const citing: CitingRecord[] = (found.length === 0 ? [] : await tx.select({
        clusterId: memories.clusterId, memoryId: memories.memoryId, documentId: memories.documentId, passageOrdinal: memories.passageOrdinal, evidenceSpan: memories.evidenceSpan, evidence: memories.evidence,
        content: memories.content, valueSubjects: jsonbAsStored(memories.valueSubjects), tags: memories.tags, erasureKeys: memories.erasureKeys,
        typed: sql<boolean>`(${memories.recordMac} IS NOT NULL)`,
    }).from(memories).where(and(eq(memories.projectId, erasure.projectId), pairIn(memories.documentId, memories.passageOrdinal, 'int4',
        found.map((p): readonly [string, number] => [p.documentId, p.ordinal]))))).map((r) => ({ ...r, valueSubjects: attributions.get(recordKey(r)) ?? r.valueSubjects }));
    // Who else her records name, written or in flight, by the tag of a place (partition, inFlightValues).
    const asPlaces = await subjectsAsPlaces(tx, erasure.projectId, [...records.flatMap((r) => r.tags), ...participants.map((p) => p.participant), ...docs.flatMap(typedStringsOf)]);
    return { docs, found, lines, records, participants, citing, asPlaces };
}

/** A passage by its document and its ordinal, as the erasure keys it apart. */
const passageKey = (p: { readonly documentId: string; readonly ordinal: number }): string => `${p.documentId}/${p.ordinal}`;

/** `values` added to the list `lists` holds at `key`. */
function gather<T>(lists: Map<string, T[]>, key: string, values: readonly T[]): void {
    const list = lists.get(key);
    if (list === undefined) lists.set(key, [...values]);
    else for (const value of values) list.push(value);
}

/** The texts of a document's brief the masker reads for a name of hers no key says: its strings and its maps' keys, and its period's label. */
export const briefTexts = (d: { readonly brief: unknown; readonly documentPeriodLabel: string | null }): string[] => [...stringsOf(d.brief, BELOW_ROOT), d.documentPeriodLabel ?? ''];

/** Those of a record, its participants' roles after its own. */
export const recordRead = (r: Parameters<typeof recordTexts>[0], roles: readonly string[]): string[] => [...recordTexts(r), ...roles];

/** Records in flight rewritten, `after`, each whose values the rewrite changed without its digest (RecordBinding), which proves them as written. */
function macsVoided(before: ReadonlyArray<{ readonly fields?: unknown }>, after: unknown): unknown {
    return (after as ReadonlyArray<Record<string, unknown>>).map((record, i) => {
        if (JSON.stringify(record.fields) === JSON.stringify(before[i]?.fields)) return record;
        const { mac: _taken, ...left } = record;
        return left;
    });
}

/** A typed write's records in flight on a document, their values' strings in the order documentAfter rewrites them. */
const typedStringsOf = (d: { readonly typedRecords: unknown }): string[] => (d.typedRecords === null ? [] : stringsOf((d.typedRecords as { readonly records: unknown }).records, NO_KEYS));

/** Those of a thread's message: its text, and its answer's member's. */
export const messageTexts = (m: { readonly text: string; readonly answer: unknown }): string[] => [m.text, ...(m.answer === null ? [] : stringsOf(m.answer, NO_KEYS))];

/**
 * Of the rows read (herRows), those that hold her: each with a handle of hers, and, of the documents read whole, each with no key of hers in which
 * the masker finds a name of hers no masking read (FoundByText), each passage read in its place there (`placeOf`) and its document's other names
 * left whole (`rewriteIn`); what each passage shows, `shown`, is its page's unit's.
 */
async function hersAmong(rows: Awaited<ReturnType<typeof herRows>>, whole: readonly string[], erasure: PersonErasure, handles: ReadonlySet<string>, rewriteClear: ClearFormsRewrite) {
    const names = new Map(whole.map((id) => [id, new Set<string>()]));
    for (const row of [...rows.docs, ...rows.found, ...rows.records]) {
        for (const key of row.erasureKeys) if (!handles.has(key)) names.get(row.documentId ?? '')?.add(key);
    }
    // One list a document, which holds every name a row of it does.
    const others = new Map([...names].map(([id, keys]) => [id, [...keys]]));
    const rewriteIn = (documentId: string | null): ClearFormsRewrite => {
        const all = others.get(documentId ?? '');
        return all === undefined ? rewriteClear : (texts, _own, unkeyed) => rewriteClear(texts, all, unkeyed);
    };
    // A passage of a document not read whole holds no name of hers in clear by a key: no masker reads it, and its place is none's.
    const ofDocument = new Map<string, Array<(typeof rows.found)[number]>>();
    for (const p of rows.found) if (others.has(p.documentId)) gather(ofDocument, p.documentId, [p]);
    const places = new Map([...ofDocument.values()].flatMap((of) => placesOf(of).map((place, i): [string, TextInPlace] => [passageKey(of[i]!), place])));
    const placeOf = (p: (typeof rows.found)[number]): TextInPlace => places.get(passageKey(p)) ?? alone(p.text);
    const asked = new Map<string, Array<{ readonly row: object; readonly texts: readonly TextInPlace[]; readonly passage?: string }>>();
    const ask = (documentId: string | null, row: { readonly erasureKeys: readonly string[] }, texts: readonly TextInPlace[], passage?: string) => {
        if (documentId === null || !others.has(documentId) || holdsClear(row, erasure) || texts.every(({ text }) => text === '')) return;
        gather(asked, documentId, [{ row, texts, ...(passage === undefined ? {} : { passage }) }]);
    };
    const lines = new Map<string, Array<(typeof rows.lines)[number]>>();
    for (const l of rows.lines) gather(lines, passageKey(l), [l]);
    const roles = new Map<string, string[]>();
    for (const p of rows.participants) gather(roles, recordKey(p), [p.role, p.rolePeriodLabel ?? '']);
    for (const p of rows.found) ask(p.documentId, p, [placeOf(p)], passageKey(p));
    for (const d of rows.docs) ask(d.documentId, d, [...briefTexts(d), ...typedStringsOf(d)].map(alone));
    for (const r of rows.records) ask(r.documentId, r, recordRead(r, roles.get(recordKey(r)) ?? []).map(alone));
    const holding = new Set<object>();
    const shown = new Map<string, readonly string[]>();
    for (const [documentId, of] of asked) {
        const done = await answered(of.flatMap(({ texts }) => texts), [], true, rewriteIn(documentId));
        let from = 0;
        for (const { row, texts, passage } of of) {
            const own = done.slice(from, from += texts.length);
            if (own.some((r, i) => r.text !== texts[i]!.text)) holding.add(row);
            if (passage !== undefined) shown.set(passage, own[0]!.entries);
        }
    }
    type Handled = { readonly tags: string[]; readonly erasureKeys: string[] };
    const named = new Set(rows.participants.filter((p) => handles.has(p.participant)).map(recordKey));
    const holdsHer = (row: Handled) => [...row.tags, ...row.erasureKeys].some((h) => handles.has(h));
    // A typed write's records in flight hold her tag in a value, which no list of the document's names: their texts say it.
    const spelled = heldSpellings(erasure.tags).tags;
    const typedHolds = (d: { readonly typedRecords: unknown }) => typedStringsOf(d).some((text) => spelled.some((tag) => text.includes(tag)));
    /** A row as hers, where she is in it: `said` by a handle of hers, or found by its text. */
    const asHers = <R extends Handled>(row: R, said: boolean): Array<R & FoundByText> => (holding.has(row) ? [{ ...row, byText: said ? 'beside' : 'alone' }] : said ? [row] : []);
    // A passage a record of hers cites with values of hers there -- by its quote, its lines, or a piece of them its long record's cut left apart,
    // naming her not (citedIn, piecesOf) --, its occurrences told by the records that cite it.
    const flights = flightsOf(rows.docs, erasure, rows.asPlaces);
    const citedByHer = (p: (typeof rows.found)[number]) => citedIn(p, rows.citing, flights.get(p.documentId) ?? [], erasure).some((c) => c.goes.size > 0);
    return {
        docs: rows.docs.flatMap((d) => asHers(d, holdsHer(d) || typedHolds(d))), found: rows.found.flatMap((p) => asHers(p, holdsHer(p) || citedByHer(p))), lines,
        records: rows.records.flatMap((r) => asHers(r, holdsHer(r) || named.has(recordKey(r)))), shown, rewriteIn, placeOf,
    };
}

/**
 * What the masker reads of the catalog, of the threads and of the documents read whole asked before the erasure's transaction, the rows read under no lock and let
 * go first: that transaction, which holds the project's mark against every write of it, asks then only the texts that changed since (`rewriteClear`
 * remembers). The names of the catalog it renames, whose records' documents the first attempt locks before the catalog.
 */
async function readAhead(db: Database, erasure: PersonErasure, unkeyed: FoundUnkeyed, handles: ReadonlySet<string>, rewriteClear: ClearFormsRewrite): Promise<CatalogAfter['followed']> {
    if (erasure.erasureKeys.length === 0) return [];
    const { whole, rows, types, messages } = await inTransaction(db, async (tx) => {
        const ids = await documentsRead(tx, erasure, await documentsHolding(tx, erasure, [...handles], []), unkeyed.documents);
        return {
            whole: ids, rows: await herRows(tx, erasure, [...handles], ids, ids, [], false), types: await typeRows(tx, erasure.projectId) as TypeRow[],
            messages: await herMessages(tx, erasure, unkeyed.messages, false),
        };
    });
    const { followed } = await catalogAfter(db, erasure, types, rewriteClear);
    const { docs, found, lines, records, rewriteIn, placeOf } = await hersAmong(rows, whole, erasure, handles, rewriteClear);
    // What the transaction asks of each row that holds her, by the rewrites it makes there, nothing written of them here.
    for (const d of docs) await documentAfter(d, erasure, handles, rows.asPlaces, rewriteIn(d.documentId));
    const flights = flightsOf(docs, erasure, rows.asPlaces);
    for (const p of found) await passageAfter(p, placeOf(p), lines.get(passageKey(p)) ?? [], citedIn(p, rows.citing, flights.get(p.documentId) ?? [], erasure), erasure,
        rewriteIn(p.documentId));
    const { kept, theirs } = partition(records, rows.participants, handles, rows.asPlaces);
    for (const r of kept) await recordAfter(r, theirs(r), erasure, handles, rewriteIn(r.documentId), noCatalog());
    for (const [i, m] of messages.naming.entries()) await messageAfter(m, messages.values[i]!, messages.went, erasure, rewriteClear);
    return followed;
}

/** Documents whose rows hold her that no lock of the attempt took: it starts again, and locks them first. */
class LateDocuments extends Error {
    readonly documentIds: readonly string[];

    constructor(documentIds: readonly string[]) {
        super('rows of a document no lock took hold her');
        this.documentIds = documentIds;
    }
}

/** The transactions an erasure may take before it gives up: a late document or a broken deadlock each costs one. */
const ERASURE_ATTEMPTS = 5;

/**
 * The statement that writes `n`'s rows of an administrator's table again -- each its key, and each text as read and after it (was<i>, now<i>) --, a
 * row where its texts are still as read, its token moved as an update of the row moves it: an app's revision, which an update names in If-Match.
 * Each table named whole, as the census of the writes reads one (tools/census/killers.test.ts).
 */
function administeredWritten(table: AdministeredTable, projectId: string, n: SQL): SQL {
    switch (table) {
        case 'projects':
            return sql`UPDATE core.projects x SET project_name = n.now0 FROM ${n}
    WHERE x.project_id = ${projectId} AND x.project_id = n.key AND x.project_name IS NOT DISTINCT FROM n.was0 RETURNING 1`;
        case 'clusters':
            return sql`UPDATE core.clusters x SET cluster_name = n.now0, description = n.now1 FROM ${n}
    WHERE x.project_id = ${projectId} AND x.cluster_id = n.key AND x.cluster_name IS NOT DISTINCT FROM n.was0 AND x.description IS NOT DISTINCT FROM n.was1 RETURNING 1`;
        case 'apps':
            return sql`UPDATE core.apps x SET name = n.now0, revision = x.revision + 1 FROM ${n}
    WHERE x.project_id = ${projectId} AND x.app_id = n.key AND x.name IS NOT DISTINCT FROM n.was0 RETURNING 1`;
        case 'api_keys':
            return sql`UPDATE core.api_keys x SET name = n.now0 FROM ${n} WHERE x.project_id = ${projectId} AND x.key_id = n.key AND x.name IS NOT DISTINCT FROM n.was0 RETURNING 1`;
    }
}

/**
 * The texts an administrator wrote that a reading found her in, as the masker rewrites them beside the other names each reads (OthersBeside), each row written
 * again where its texts are still as read, a table a statement and under no mark: a request holds the Space and the project it writes in before the mark
 * (maskedIngest.ts), and would deadlock with a row of theirs written under it. Each statement that writes one counts a deletion. How many rows it wrote.
 */
async function administeredAfter(db: Database, erasure: PersonErasure, unkeyed: ErasureOnRecord['unkeyed']): Promise<number> {
    let written = 0;
    for (const of of ADMINISTERED) {
        const keys = (unkeyed?.found.administered ?? []).flatMap(([table, key]) => (table === of.table ? [key] : []));
        if (keys.length === 0) continue;
        const rows = await administeredRows(db, of, erasure.projectId, anyOf(sql`x.${sql.identifier(of.key)}`, keys));
        const places = rows.flatMap((row) => row.texts.flatMap((text) => (text === null ? [] : [alone(text)])));
        const read = await unkeyed!.others(places);
        if (read.length !== places.length) throw new Error(`the masker rewrote ${read.length} texts of ${places.length}`);
        let at = 0;
        const changed = rows.flatMap((row) => {
            const now = row.texts.map((text, i) => {
                if (text === null) return null;
                const done = read[at++]!.text;
                return done === text || done.length <= of.texts[i]!.most ? done : REDACTED;
            });
            return now.some((text, i) => text !== row.texts[i]) ? [{ key: row.key, was: row.texts, now }] : [];
        });
        const lists = [changed.map((c) => c.key), ...of.texts.flatMap((_, i) => [changed.map((c) => c.was[i]), changed.map((c) => c.now[i])])];
        const n = sql`ROWS FROM (${sql.join(lists.map((list) => sql`pg_catalog.unnest(${sql.param(list)}::pg_catalog.text[])`), sql`, `)})
    AS n(${sql.raw(['key', ...of.texts.flatMap((_, i) => [`was${i}`, `now${i}`])].join(', '))})`;
        // Its project's row last, where a row was written again, the text it changed counted among the deletions of the project's texts (stepAsks.ts, batchAdded).
        const count = batchAdded(erasure.projectId, sql`pg_catalog.statement_timestamp()`, sql`SELECT NULL::pg_catalog.text WHERE false`,
            { deletion: false, counted: sql`EXISTS (SELECT 1 FROM written)`, after: ['written'] });
        written += (await db.execute(sql`WITH written AS (${administeredWritten(of.table, erasure.projectId, n)}),
${count.cte}
SELECT 1 FROM written`)).length;
    }
    return written;
}


/**
 * The upkeep a person's erasure asks in its transaction, the last of its statements: each Space whose partitions it touched, its words'
 * index rebuilt and its partitions vacuumed once no snapshot older than the erasure is there (upkeep.ts), so that none keeps what it took.
 */
export function erasureUpkeep(projectId: string, report: Pick<PersonErasureReport, 'spacesTouched' | 'vectorSpaces'>): UpkeepAsked {
    return { roots: [], spaces: [...new Set([...report.spacesTouched, ...report.vectorSpaces])].sort().map((clusterId) => ({ projectId, clusterId })) };
}

/** A person erased from every store of a project (the header says what it does): her rows, and the upkeep of her Spaces asked with them (erasureUpkeep). */
export async function erasePerson(db: Database, erasure: PersonErasure, rewriteClear: ClearFormsRewrite, now: () => Date = () => new Date()): Promise<PersonErasureReport> {
    return erasePersonRows(db, erasure, rewriteClear, now, { keep: async (tx, done, changes) => { await askUpkeep(tx, erasureUpkeep(erasure.projectId, done), changes); } });
}

/**
 * An erasure as its runner's record knows it: what a reading of the texts found, which this one takes, with the other names an administrator's text it
 * found is rewritten beside; its record held, first in each attempt's transaction, so that no other runner takes it while one lives; and its report kept,
 * last in the one that commits.
 */
export type ErasureOnRecord = {
    readonly unkeyed?: { readonly found: FoundUnkeyed; readonly others: OthersBeside };
    readonly hold?: (tx: Transaction) => Promise<void>;
    /** Its report kept, last in the transaction that commits, by a statement that carries `changes`, its change rows' rewrite, where it has one. */
    readonly keep?: (tx: Transaction, report: PersonErasureReport, changes: SQL | null) => Promise<void>;
    /**
     * A write's values given again, each under a new tag of its dictionary, in `tx`, which holds the dictionary while the masker seals it again
     * (erasureRunner.ts): the tags given, in the order asked. None where no value of hers is held by another row.
     */
    readonly giveAgain?: GiveAgain;
};

/** What gives a write's values again under new tags of its dictionary: its namespace and the tags, in `tx`; the new tags, in their order. */
export type GiveAgain = (tx: Transaction, namespace: string, tags: readonly string[]) => Promise<readonly string[]>;

/**
 * Her rows erased from every store, the texts an administrator wrote that a reading found her in first (administeredAfter); then one transaction an attempt:
 * tried again, its documents known, when a document was found late, or Postgres broke a deadlock or refused a serialization, up to ERASURE_ATTEMPTS. An
 * attempt moves the mark, locks the documents, then the catalog, which it rewrites, then her rows, searches again, and only then deletes and rewrites.
 */
export async function erasePersonRows(db: Database, erasure: PersonErasure, masker: ClearFormsRewrite, now: () => Date = () => new Date(), record: ErasureOnRecord = {}): Promise<PersonErasureReport> {
    const { hold, keep } = record;
    const unkeyed = record.unkeyed?.found ?? NOTHING_FOUND;
    const handles = [...erasure.tags, ...erasure.erasureKeys];
    const handleSet = new Set(handles);
    const rewriteClear = remembering(masker);
    const followed = await readAhead(db, erasure, unkeyed, handleSet, rewriteClear);
    const administered = await administeredAfter(db, erasure, record.unkeyed);
    const known = new Set<string>();
    let report: PersonErasureReport | undefined;
    for (let attempt = 1; report === undefined; attempt += 1) {
        try {
            report = await db.transaction(async (tx) => {
                await hold?.(tx);
                // The mark, first: from here to the commit no writer of the project writes, its hold of the mark waiting on this row; in the
                // erasures' line before it, so that the stages already committing are waited for, and none that comes after.
                const [moved] = await tx.update(erasureMarks).set({ mark: sql`${erasureMarks.mark} + 1` })
                    .where(and(eq(erasureMarks.projectId, erasure.projectId), erasureLine(erasure.projectId, 'whole')))
                    // Its instant one width whatever it is, ISO 8601 in UTC to the microsecond: the text Postgres writes drops a fraction's last zeros.
                    .returning({ mark: erasureMarks.mark, at: sql<string>`pg_catalog.to_char(pg_catalog.timezone('UTC', pg_catalog.now()), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` });
                // No row moved: no project, whose erasure finds nothing of it and names no mark; or a project with no row, a broken database
                // that nothing erases in, read after the move waited for any deletion in flight.
                if (moved === undefined && (await tx.select({ projectId: projects.projectId }).from(projects).where(eq(projects.projectId, erasure.projectId))).length > 0) {
                    throw new ErasureMarkMissing();
                }
                // Her documents, and those whose records follow a name of the catalog as it was read ahead, locked before the catalog, as every
                // deletion takes them: a name renamed since, whose documents no lock took, is found late below.
                const holding = await documentsHolding(tx, erasure, handles, followed);
                const ids = [...new Set([...known, ...unkeyed.documents, ...holding])];
                const spaceOf = await lockDocuments(tx, erasure, ids);
                const catalog = await catalogLocked(tx, erasure, rewriteClear);
                const whole = await documentsRead(tx, erasure, holding, unkeyed.documents);
                const rows = await herRows(tx, erasure, handles, ids, whole, catalog.followed);
                const locked = new Set(ids);
                const late = (await documentsHolding(tx, erasure, handles, catalog.followed)).filter((id) => !locked.has(id));
                if (late.length > 0) throw new LateDocuments(late);
                const { participants, asPlaces } = rows;
                const { docs, found, lines, records, shown: shownAsRead, rewriteIn, placeOf } = await hersAmong(rows, whole, erasure, handleSet, rewriteClear);
                // Her held pages -- of a document that holds her, or their masked request naming an identity of hers by its id, under whatever
                // type it spells it (a key of its type map, a tag of its anchors or its text), a key of hers, or read with a name of hers -- ended as their first stage
                // would end any masked before this mark, their content dropped; one another transaction holds -- a first stage's, which the mark
                // refuses -- skipped, never waited for while this one holds the mark.
                const herPages = tx.$with('her_pages').as(tx.select({ jobId: ingestJobs.jobId, ns: ingestJobs.tier3Ns }).from(ingestJobs)
                    .where(and(eq(ingestJobs.projectId, erasure.projectId), eq(ingestJobs.kind, 'page'), eq(ingestJobs.state, 'held'),
                        or(anyOf(ingestJobs.documentId, ids), anyOf(ingestJobs.jobId, unkeyed.pages), namingHer(erasure, { typeMap: ingestJobs.typeMap, request: ingestJobs.request }))))
                    .orderBy(asc(ingestJobs.jobId)).for('update', { skipLocked: true }));
                const pagesEnded = await tx.with(herPages).update(ingestJobs).set({
                    state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, finishedAt: now(), request: null, typeMap: null, tier3Ns: null, sealed: null,
                }).from(herPages).where(eq(ingestJobs.jobId, herPages.jobId)).returning({ ns: herPages.ns });

                // Her values, and what the others lose, each once by its tag; her handles found, by name.
                const valuesHers = new Set<string>();
                const valuesUnowned = new Set<string>();
                const lostValues = new Set<string>();
                const count = (values: Reattributed) => {
                    for (const v of values.hers) valuesHers.add(v);
                    for (const v of values.unowned) valuesUnowned.add(v);
                };
                const seen = new Set<string>([...docs, ...found, ...records].flatMap((row) => [...row.tags, ...row.erasureKeys]));
                for (const p of participants) seen.add(p.participant);
                // The catalog's text the masker rewrote, or an administrator's, held a name of hers in clear, which of her names the masker does not
                // say: every key of hers is named.
                if (catalog.versions.length > 0 || administered > 0) for (const k of erasure.erasureKeys) seen.add(k);

                // The records of which she is the only subject go, their participants with them, what they held of the others counted, and
                // the writes they named where no row names them any more; her participant rows and her forms go.
                const { alone, kept, withAlone, theirs: othersOf } = partition(records, participants, handleSet, asPlaces);
                for (const r of alone) {
                    const values = reattributed(r, recordTexts(r), erasure);
                    count(values);
                    for (const v of values.nobody) lostValues.add(v);
                }
                const deletedRecords = await tx.delete(memories).where(and(eq(memories.projectId, erasure.projectId),
                    sql`(${memories.clusterId}, ${memories.memoryId}) IN (SELECT * FROM unnest(${sql.param(alone.map((r) => r.clusterId))}::pg_catalog.text[],
                        ${sql.param(alone.map((r) => r.memoryId))}::pg_catalog.text[]))`)).returning({ memoryId: memories.memoryId, ns: memories.tier3Ns });
                // A records derived write is named by its records alone: one whose every record went with her is named by no row
                // any more -- its dictionary sealing her forms --, and goes in this transaction, where a record that stays keeps its write.
                const retired = await retireUnnamed(tx, erasure.projectId, namespacesOf([...deletedRecords, ...pagesEnded]));
                const deletedParticipants = await tx.delete(recordParticipants).where(and(eq(recordParticipants.projectId, erasure.projectId),
                    anyOf(recordParticipants.participant, handles), sql`(${recordParticipants.clusterId}, ${recordParticipants.memoryId}) IN (SELECT * FROM unnest(
                        ${sql.param(kept.map((r) => r.clusterId))}::pg_catalog.text[], ${sql.param(kept.map((r) => r.memoryId))}::pg_catalog.text[]))`))
                    .returning({ memoryId: recordParticipants.memoryId });
                const deletedForms = await tx.delete(writtenAsOne).where(and(eq(writtenAsOne.projectId, erasure.projectId), anyOf(writtenAsOne.documentId, ids),
                    or(anyOf(writtenAsOne.longForm, erasure.tags), anyOf(writtenAsOne.shortForm, erasure.tags))))
                    .returning({ documentId: writtenAsOne.documentId, longForm: writtenAsOne.longForm, shortForm: writtenAsOne.shortForm });
                for (const f of deletedForms) for (const form of [f.longForm, f.shortForm]) if (handleSet.has(form)) seen.add(form);
                // The units of the texts it rewrites, what a later stage sends as their MAC (derived.mask). A text rewritten by tags alone shows
                // the phrases it showed, a tag and [REDACTED] each a stop, and its unit keeps its entries; of one the masker rewrote, a name of
                // hers in clear in it, they are what the masker says the new texts show, a page's over every passage of it (unitRewritten). The
                // ids of her tags leave both, below.
                const unitsOf = (condition: SQL | undefined) => and(eq(vocabularyUnits.projectId, erasure.projectId), condition);
                const ofPage = (documentId: string, page: number) => unitsOf(and(eq(vocabularyUnits.documentId, documentId), eq(vocabularyUnits.page, page)));
                const pages = new Map<string, { readonly documentId: string; readonly page: number; readonly shown: string[]; readonly rewritten: Set<number> }>();
                for (const p of found) {
                    if (!pages.has(`${p.documentId}/${p.page}`)) pages.set(`${p.documentId}/${p.page}`, { documentId: p.documentId, page: p.page, shown: [], rewritten: new Set() });
                }

                // Every other row that holds her, rewritten: the documents, the passages with the lines of their tables, the records she shares
                // with the roles of their other participants, each in its own row.
                let keysMerged = 0;
                let takenInFlight = 0;
                for (const d of docs) {
                    const after = await documentAfter(d, erasure, handleSet, asPlaces, rewriteIn(d.documentId));
                    count(after.values);
                    keysMerged += after.keysMerged;
                    takenInFlight += after.taken;
                    for (const v of after.lost) lostValues.add(v);
                    await tx.update(documents).set(after.set).where(and(eq(documents.projectId, erasure.projectId), eq(documents.documentId, d.documentId)));
                    if (after.shown !== null) await unitRewritten(tx, ofPage(d.documentId, 0), after.shown);
                }
                const vectorsCleared: Array<{ documentId: string; ordinal: number }> = [];
                const cleared = new Set<string>();
                const spacesTouched = new Set<string>();
                let rewrittenLines = 0;
                /** A passage rewritten, and the lines of its table its rewrite changed: a line that names none of what went keeps its cells. */
                const rewritePassage = async (p: { documentId: string; ordinal: number }, set: Partial<typeof passages.$inferInsert> & { text: string },
                    changed: ReadonlyArray<{ documentId: string; tableNo: number; lineNo: number; cells: string[]; changed: boolean }>): Promise<string> => {
                    await tx.update(passages).set(set)
                        .where(and(eq(passages.projectId, erasure.projectId), eq(passages.documentId, p.documentId), eq(passages.ordinal, p.ordinal)));
                    // Its words as BM25 reads them, in its Space's partition, named by its key so that no other partition is planned, and its
                    // vector cleared there, made of the text before.
                    const space = spaceOf.get(p.documentId)!.clusterId;
                    await tx.update(passageLexicon).set({ lexicon: lexicalText(set.text), embedding: null, embeddingModel: null }).where(and(
                        eq(passageLexicon.spaceKey, spaceKeyOf(erasure.projectId, space)), eq(passageLexicon.projectId, erasure.projectId),
                        eq(passageLexicon.documentId, p.documentId), eq(passageLexicon.ordinal, p.ordinal)));
                    spacesTouched.add(space);
                    if (!cleared.has(passageKey(p))) vectorsCleared.push({ documentId: p.documentId, ordinal: p.ordinal });
                    cleared.add(passageKey(p));
                    for (const line of changed.filter((l) => l.changed)) {
                        await tx.update(tableLines).set({ cells: line.cells }).where(and(eq(tableLines.projectId, erasure.projectId),
                            eq(tableLines.documentId, line.documentId), eq(tableLines.tableNo, line.tableNo), eq(tableLines.lineNo, line.lineNo)));
                        rewrittenLines += 1;
                    }
                    return space;
                };
                const flights = flightsOf(docs, erasure, asPlaces);
                for (const p of found) {
                    const cited = citedIn(p, rows.citing, flights.get(p.documentId) ?? [], erasure);
                    const after = await passageAfter(p, placeOf(p), lines.get(passageKey(p)) ?? [], cited, erasure, rewriteIn(p.documentId));
                    count(after.values);
                    await rewritePassage(p, after.set, after.lines);
                    if (after.shown !== null) {
                        const unit = pages.get(`${p.documentId}/${p.page}`)!;
                        unit.shown.push(...after.shown);
                        unit.rewritten.add(p.ordinal);
                    }
                }
                // The units of the pages the masker rewrote a passage of: what each passage so rewritten shows, and what each other showed as it was read.
                const beside = new Map<string, string[]>();
                for (const p of rows.found) {
                    const page = `${p.documentId}/${p.page}`;
                    if (!pages.get(page)?.rewritten.has(p.ordinal)) gather(beside, page, shownAsRead.get(passageKey(p)) ?? []);
                }
                for (const [at, { documentId, page, shown, rewritten }] of pages) {
                    if (rewritten.size > 0) await unitRewritten(tx, ofPage(documentId, page), [...shown, ...beside.get(at) ?? []]);
                }
                let rewrittenRoles = 0;
                const rewrittenVectors: Array<{ clusterId: string; memoryId: string }> = [];
                for (const r of kept) {
                    const theirs = othersOf(r);
                    const after = await recordAfter(r, theirs, erasure, handleSet, rewriteIn(r.documentId), catalog);
                    count(after.values);
                    keysMerged += after.keysMerged;
                    await tx.update(memories).set(after.set)
                        .where(and(eq(memories.projectId, erasure.projectId), eq(memories.clusterId, r.clusterId), eq(memories.memoryId, r.memoryId)));
                    if (after.vectorCleared) rewrittenVectors.push(r);
                    if (after.shown !== null) {
                        await unitRewritten(tx, unitsOf(and(eq(vocabularyUnits.clusterId, r.clusterId), eq(vocabularyUnits.memoryId, r.memoryId))), after.shown);
                    }
                    for (const [i, p] of theirs.entries()) {
                        const set = after.rolesAfter[i]!;
                        if (set.role === p.role && set.rolePeriodLabel === p.rolePeriodLabel) continue;
                        await tx.update(recordParticipants).set(set).where(and(eq(recordParticipants.projectId, erasure.projectId),
                            eq(recordParticipants.clusterId, p.clusterId), eq(recordParticipants.memoryId, p.memoryId), eq(recordParticipants.ordinal, p.ordinal)));
                        rewrittenRoles++;
                    }
                }
                // The vectors of the records it rewrote, in their Spaces' partitions, in one statement that names those Spaces' keys alone.
                const vectorSpaces = new Set<string>([...spacesTouched, ...alone.map((r) => r.clusterId)]);
                for (const space of await clearRecordVectors(tx, erasure.projectId, rewrittenVectors)) vectorSpaces.add(space);
                // The units of the texts it rewrote lose the ids of her tags, and the entries that say where such a tag stands as a record's key
                // (services/masker/src/tags/vocabulary.ts, keyTagEntry, keyFieldEntry): each holds the id after its first character.
                const goneIds = idsOf(erasure.tags);
                if (goneIds.length > 0) {
                    const ofDocuments = [...pages.values(), ...docs.map((d) => ({ documentId: d.documentId, page: 0 }))];
                    await tx.update(vocabularyUnits).set({
                        ids: sql`ARRAY(SELECT x.id FROM pg_catalog.unnest(${vocabularyUnits.ids}) WITH ORDINALITY AS x(id, n)
                            WHERE x.id <> ALL(${sql.param(goneIds)}::pg_catalog.text[]) ORDER BY x.n)`,
                        entries: sql`ARRAY(SELECT x.entry FROM pg_catalog.unnest(${vocabularyUnits.entries}) WITH ORDINALITY AS x(entry, n)
                            WHERE pg_catalog.substr(x.entry, 2, 16) <> ALL(${sql.param(goneIds)}::pg_catalog.text[]) ORDER BY x.n)`,
                    }).where(unitsOf(and(overlaps(vocabularyUnits.ids, goneIds), or(
                        pairIn(vocabularyUnits.documentId, vocabularyUnits.page, 'int4', ofDocuments.map((u) => [u.documentId, u.page])),
                        pairIn(vocabularyUnits.clusterId, vocabularyUnits.memoryId, 'text', kept.map((r) => [r.clusterId, r.memoryId]))))));
                }

                // Every evidence resting on a passage rewritten has its span cleared, the text it pointed into being another; its document is
                // locked since the attempt's start.
                const spansCleared = async (rewritten: ReadonlyArray<{ documentId: string; ordinal: number }>) => {
                    const ordinalsOf = new Map<string, number[]>();
                    for (const p of rewritten) gather(ordinalsOf, p.documentId, [p.ordinal]);
                    for (const documentId of [...ordinalsOf.keys()].sort()) {
                        await tx.update(memories).set({ evidenceSpan: null }).where(and(eq(memories.projectId, erasure.projectId), eq(memories.documentId, documentId),
                            sql`${memories.passageOrdinal} = ANY(${sql.param(ordinalsOf.get(documentId))}::pg_catalog.int4[])`));
                    }
                };
                await spansCleared(found);

                // The catalog's versions whose text held her, and the records that follow a name renamed, those of a document no lock took
                // among them, which only a write of no stage can have committed since the search; a record whose fields hold a name renamed
                // has its vector cleared with its stamp.
                for (const v of catalog.versions) {
                    const version = tx.$with('version').as(tx.update(recordTypes).set(v.set).where(and(eq(recordTypes.projectId, erasure.projectId),
                        eq(recordTypes.typeName, v.typeName), eq(recordTypes.version, v.version))).returning({ version: recordTypes.version }));
                    await unitRewritten(tx, unitsOf(and(eq(vocabularyUnits.typeName, v.typeName), eq(vocabularyUnits.typeVersion, v.version))), v.shown, { version, to: v.to });
                }
                // The typed writes whose passages a name the catalog renames rewrote: changed, as her documents are (changesErased).
                const renamedWrites: string[] = [];
                for (const f of catalog.followed) {
                    const renames = [...f.fields.entries()];
                    const olds = renames.map(([old]) => old);
                    const news = renames.map(([, renamed]) => renamed);
                    /** An object of fields with the names of `olds` renamed those of `news`. */
                    const withRenamedKeys = (fields: SQL) => sql`(SELECT coalesce(pg_catalog.jsonb_object_agg(coalesce(m.new, e.key), e.value), '{}'::jsonb)
                        FROM pg_catalog.jsonb_each(${fields}) AS e LEFT JOIN ROWS FROM (pg_catalog.unnest(${sql.param(olds)}::pg_catalog.text[]),
                        pg_catalog.unnest(${sql.param(news)}::pg_catalog.text[])) AS m(old, new) ON m.old = e.key)`;
                    const fieldsRenamed = sql`(pg_catalog.jsonb_typeof(${memories.extractedFields}) = 'object'
                        AND ${memories.extractedFields} ?| ${sql.param(olds)}::pg_catalog.text[])`;
                    // Their vectors first, while their fields hold the names before: every record of the version whose fields hold one, in
                    // the partitions of the Spaces that have such a record, read first so that no other Space's partition is planned.
                    const holding = await tx.selectDistinct({ clusterId: memories.clusterId }).from(memories)
                        .where(and(eq(memories.projectId, erasure.projectId), eq(memories.memoryType, f.typeName), eq(memories.typeVersion, f.version), fieldsRenamed));
                    if (holding.length > 0) {
                        const cleared = await tx.update(recordVectors).set({ embedding: null, embeddingModel: null }).from(memories)
                            .where(and(anyOf(recordVectors.spaceKey, holding.map((h) => spaceKeyOf(erasure.projectId, h.clusterId))), eq(recordVectors.projectId, erasure.projectId),
                                eq(memories.projectId, recordVectors.projectId), eq(memories.clusterId, recordVectors.clusterId), eq(memories.memoryId, recordVectors.memoryId),
                                isNotNull(recordVectors.embedding), eq(memories.memoryType, f.typeName), eq(memories.typeVersion, f.version), fieldsRenamed))
                            .returning({ clusterId: recordVectors.clusterId });
                        for (const c of cleared) vectorSpaces.add(c.clusterId);
                    }
                    // The typed writes of the version, written and in flight, whose lines -- its records' and its passages' -- carry its names.
                    const typedWrites = [...new Set([
                        ...(await tx.selectDistinct({ documentId: sql<string>`${memories.documentId}` }).from(memories).where(and(eq(memories.projectId, erasure.projectId),
                            eq(memories.memoryType, f.typeName), eq(memories.typeVersion, f.version), isNotNull(memories.recordMac), isNotNull(memories.documentId))))
                            .map((r) => r.documentId),
                        ...(await tx.select({ documentId: documents.documentId }).from(documents).where(and(eq(documents.projectId, erasure.projectId),
                            anyOf(documents.documentId, [...locked]), inFlightOf(documents.typedRecords, erasure.projectId, [{ name: f.to, version: f.version }]))))
                            .map((d) => d.documentId),
                    ])];
                    await tx.update(memories).set({
                        memoryType: f.to,
                        unitKey: sql`CASE WHEN ${memories.unitKey} IS NULL THEN NULL ELSE pg_catalog.jsonb_set(pg_catalog.jsonb_set(${memories.unitKey}, '{0}',
                            pg_catalog.to_jsonb(${f.to}::pg_catalog.text)), '{2}', ${withRenamedKeys(sql`${memories.unitKey} -> 2`)}) END`,
                        extractedFields: sql`CASE WHEN ${fieldsRenamed} THEN ${withRenamedKeys(sql`${memories.extractedFields}`)} ELSE ${memories.extractedFields} END`,
                        markFields: sql`CASE WHEN ${memories.markFields} IS NULL THEN NULL ELSE ${withRenamedKeys(sql`${memories.markFields}`)} END`,
                        // A typed record's lines, a field's name its line's head: renamed where a field is, and, where they changed, its span and digest
                        // taken, which placed and proved the lines before; a type's name alone is none of their text.
                        content: sql`CASE WHEN ${memories.recordMac} IS NULL THEN ${memories.content} ELSE ${linesRenamed(sql`${memories.content}`, renames)} END`,
                        evidence: sql`CASE WHEN ${memories.recordMac} IS NULL THEN ${memories.evidence} ELSE ${linesRenamed(sql`${memories.evidence}`, renames)} END`,
                        evidenceSpan: sql`CASE WHEN ${memories.recordMac} IS NULL OR ${linesRenamed(sql`${memories.content}`, renames)} = ${memories.content}
                            THEN ${memories.evidenceSpan} END` as unknown as string,
                        recordMac: sql`CASE WHEN ${memories.recordMac} IS NULL OR ${linesRenamed(sql`${memories.content}`, renames)} = ${memories.content} THEN ${memories.recordMac}
                            ELSE pg_catalog.split_part(${memories.recordMac}, ':', 1) || ':' END` as unknown as string,
                    }).where(and(eq(memories.projectId, erasure.projectId), eq(memories.memoryType, f.typeName), eq(memories.typeVersion, f.version)));
                    // And a typed write's records in flight of the version, whoever they name, locked with her documents: their stage 3 writes them
                    // under the version as renamed, the catalog renamed above, each whose fields hold a renamed name without the digest of its lines before.
                    if (renames.length > 0) {
                        await tx.update(documents).set({
                            typedRecords: sql`pg_catalog.jsonb_set(${documents.typedRecords}, '{records}', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_set(r.e, '{fields}',
                                ${withRenamedKeys(sql`(r.e -> 'fields')`)}) - CASE WHEN pg_catalog.jsonb_exists_any(r.e -> 'fields',
                                ${sql.param(renames.map(([old]) => old))}::pg_catalog.text[]) THEN 'mac' ELSE '' END ORDER BY r.n), '[]'::pg_catalog.jsonb)
                                FROM pg_catalog.jsonb_array_elements(${documents.typedRecords} -> 'records') WITH ORDINALITY AS r(e, n)))`,
                        }).where(and(eq(documents.projectId, erasure.projectId), anyOf(documents.documentId, [...locked]),
                            inFlightOf(documents.typedRecords, erasure.projectId, [{ name: f.to, version: f.version }])));
                    }
                    // Their passages, each record's head its type's name and its number, each line's its field's name: renamed, with their tables'
                    // cells, their words and vectors, and the spans of the records that cite them taken.
                    const typedPassages = await tx.select({ documentId: passages.documentId, ordinal: passages.ordinal, text: passages.text }).from(passages)
                        .where(and(eq(passages.projectId, erasure.projectId), anyOf(passages.documentId, typedWrites))).orderBy(passages.documentId, passages.ordinal).for('update');
                    const typedLines = await tx.select({
                        documentId: tableLines.documentId, tableNo: tableLines.tableNo, lineNo: tableLines.lineNo, ordinal: tableLines.ordinal, cells: tableLines.cells,
                    }).from(tableLines).where(and(eq(tableLines.projectId, erasure.projectId), anyOf(tableLines.documentId, typedWrites)))
                        .orderBy(tableLines.documentId, tableLines.tableNo, tableLines.lineNo).for('update');
                    const renamedPassages: Array<{ documentId: string; ordinal: number }> = [];
                    for (const p of typedPassages) {
                        const text = headsRenamed(p.text, f.typeName, f.to, renames);
                        if (text === p.text) continue;
                        vectorSpaces.add(await rewritePassage(p, { text }, linesAfter(text, typedLines.filter((l) => l.documentId === p.documentId && l.ordinal === p.ordinal))));
                        renamedPassages.push(p);
                        renamedWrites.push(p.documentId);
                    }
                    await spansCleared(renamedPassages);
                }

                // Her threads' messages read first, their values counted, and the copies of every value that went, a fact's of its source's, and theirs
                // in turn, whatever they name (copiesOf): each written [REDACTED] in its passage as its source was, below, its document locked first --
                // one no lock took starts the attempt again, as a late one does --, its words and vector cleared, its write named to be sealed again without it.
                const ahead = await herMessages(tx, erasure, unkeyed.messages, false);
                for (const values of ahead.values) if (values !== null) count(values);
                // Her values before her copies join them (copiesOf): what another keeps is read of these alone (keepersOf).
                const herValues = new Set([...valuesHers, ...valuesUnowned]);
                const copies = await copiesOf(tx, erasure.projectId, valuesHers, valuesUnowned);
                const unlocked = [...new Set(copies.map((c) => c.documentId))].filter((id) => !locked.has(id));
                if (unlocked.length > 0) throw new LateDocuments(unlocked);
                const copyKeys = copies.map((c): readonly [string, number] => [c.documentId, c.ordinal]);
                const copying: CopyingPassage[] = copies.length === 0 ? [] : await tx.select({
                    documentId: passages.documentId, ordinal: passages.ordinal, tier3Ns: passages.tier3Ns, text: passages.text, valueSubjects: jsonbAsStored(passages.valueSubjects),
                    personalTags: passages.personalTags, copiedFrom: passages.copiedFrom, copiedAs: passages.copiedAs,
                }).from(passages).where(and(eq(passages.projectId, erasure.projectId), pairIn(passages.documentId, passages.ordinal, 'int4', copyKeys)))
                    .orderBy(passages.documentId, passages.ordinal).for('update');
                const copyLines = copies.length === 0 ? [] : await tx.select({
                    documentId: tableLines.documentId, tableNo: tableLines.tableNo, lineNo: tableLines.lineNo, ordinal: tableLines.ordinal, cells: tableLines.cells,
                }).from(tableLines).where(and(eq(tableLines.projectId, erasure.projectId), pairIn(tableLines.documentId, tableLines.ordinal, 'int4', copyKeys)))
                    .orderBy(tableLines.documentId, tableLines.tableNo, tableLines.lineNo).for('update');
                // Her messages and the answers that cite them (citingOf) locked with every row the walk below retires, as one set in their places' order, as
                // every taker of the threads' rows takes them (derivedAnswers.ts, walkHeld), and read again; under the mark no row comes to name her, so that
                // those are among them, and none where none did. Each rewritten in its row with its values hers; a turn's write stays named.
                const facts = [...spaceOf.values()].flatMap((d) => FACT_SOURCE.exec(d.sourceDoc)?.[1] ?? []);
                // Of a document that names her, in a row of it or among the names its pages proposed, the versions before its own too: which of them named her
                // nothing kept says, their writes gone with their rows. Not of one held for a name of the catalog its records follow.
                const ofHers = new Set([...docs, ...found, ...records, ...copying].map((row) => row.documentId));
                const earlier = [...spaceOf].flatMap(([documentId, d]) => (d.known || ofHers.has(documentId) ? versionsOf(documentId, d.version - 1) : []));
                let read = ahead;
                if (ahead.naming.length > 0) {
                    const elsewhere = namespacesOf([...docs.map((d) => ({ ns: d.briefNs })), ...found.map((p) => ({ ns: p.tier3Ns })), ...records.map((r) => ({ ns: r.tier3Ns })),
                        ...copying.map((p) => ({ ns: p.tier3Ns }))]);
                    const naming = tx.select(OWN_COLUMNS).from(conversationMessages)
                        .where(and(eq(conversationMessages.projectId, erasure.projectId), namingMessage(MESSAGE_COLUMNS, erasure, unkeyed.messages)));
                    const cited = citingOf(MESSAGE_COLUMNS, ahead);
                    await walkHeld(tx, erasure.projectId, { writes: elsewhere, versions: earlier, facts, copies: [], types: catalogTaken(catalog) }, (cited === undefined ? naming
                        : naming.union(tx.select(OWN_COLUMNS).from(conversationMessages).where(and(eq(conversationMessages.projectId, erasure.projectId), cited)))).getSQL());
                    read = await herMessages(tx, erasure, unkeyed.messages);
                }
                const { naming, values: valuesOfMessage, went } = read;
                const cited = citingOf(MESSAGE_COLUMNS, read);
                const citing = cited === undefined ? [] : await tx.select(MESSAGE_COLUMNS).from(conversationMessages).where(and(eq(conversationMessages.projectId, erasure.projectId),
                    cited, not(namingMessage(MESSAGE_COLUMNS, erasure, unkeyed.messages))))
                    .orderBy(conversationMessages.clusterId, conversationMessages.conversationId, conversationMessages.position).for('update');
                const messages = [...naming, ...citing];
                for (const [i, m] of messages.entries()) {
                    for (const h of [...m.tags, ...m.erasureKeys]) seen.add(h);
                    const values = valuesOfMessage[i] ?? null;
                    if (values !== null) count(values);
                    await tx.update(conversationMessages).set(await messageAfter(m, values, went, erasure, rewriteClear)).where(and(eq(conversationMessages.projectId, erasure.projectId),
                        eq(conversationMessages.clusterId, m.clusterId), eq(conversationMessages.conversationId, m.conversationId), eq(conversationMessages.position, m.position)));
                }

                // What another person keeps of her values, given again below: a copy of such a value stays, its source named anew; a copy goes where its
                // source went, or its source's source (sourceOf), whatever it names, and leaves no value of hers to seal again.
                const keepers = await keepersOf(tx, erasure, ids, [...herValues], flights);
                const sourceOf = new Map(copying.flatMap((p) => p.copiedAs.map((copy, i): [string, string] => [copy, p.copiedFrom[i]!])));
                const sourceWent = (value: string, depth = 0): boolean => {
                    const source = sourceOf.get(value);
                    return source !== undefined && depth < 64 ? sourceWent(source, depth + 1) : herValues.has(value) && !keepers.kept.includes(value);
                };
                for (const copy of sourceOf.keys()) {
                    if (sourceWent(copy)) continue;
                    valuesHers.delete(copy);
                    valuesUnowned.delete(copy);
                }
                const linesOfCopy = new Map<string, typeof copyLines>();
                for (const l of copyLines) gather(linesOfCopy, passageKey(l), [l]);
                for (const p of copying) {
                    const after = copyAfter(p, linesOfCopy.get(passageKey(p)) ?? [], (value) => sourceWent(value));
                    vectorSpaces.add(await rewritePassage(p, after.set, after.lines));
                }
                await spansCleared(copying);
                // The copies' records, written and in flight, and their documents' briefs, as their passages: none keeps a copy that went, nor stands
                // as a row that keeps it to give it again below (copiesTaken).
                const copiesGone = [...new Set(copying.flatMap((p) => p.copiedAs.filter((_, i) => sourceWent(p.copiedFrom[i]!))))];
                const copyRecords = await copiesTaken(tx, erasure.projectId, [...new Set(copying.map((p) => p.documentId))], copiesGone);
                for (const space of await clearRecordVectors(tx, erasure.projectId, copyRecords)) vectorSpaces.add(space);
                // A value of hers another row still holds -- another person's record of the write, his occurrence in a passage they share --: given
                // again under a new tag of its write, every row of her documents holding it renamed, so that her tag stands nowhere (givenAgain).
                for (const again of await givenAgain(tx, erasure, ids, keepers, record.giveAgain, copying)) {
                    vectorSpaces.add(await rewritePassage(again.passage, again.set, again.lines));
                }
                const herPassages = new Set(found.map(passageKey));
                const copiesOnly = copying.filter((p) => !herPassages.has(passageKey(p))).length;

                const herRowsWithAlone = withAlone.filter((p) => handleSet.has(p.participant)).length;
                const gone = new Set(retired);
                const named = namespacesOf([...docs.map((d) => ({ ns: d.briefNs })), ...found.map((p) => ({ ns: p.tier3Ns })), ...records.map((r) => ({ ns: r.tier3Ns })),
                    ...messages.map((m) => ({ ns: m.tier3Ns })), ...copying.map((p) => ({ ns: p.tier3Ns }))]);
                const writes = (await derivedWrites(tx, erasure.projectId, named.filter((ns) => !gone.has(ns)))).filter((ns) => !gone.has(ns));
                // Every answer derived from a write that named her, or from a fact of hers its thread listed, retired, in any thread and any Space, under the
                // mark it moved (derivedAnswers.ts), its rows held already where a message named her; its project's row last, the erasure counted among the
                // deletions of the project's texts where it took or rewrote a row, or the walk an answer holding a key.
                const rewroteOrTook = deletedRecords.length + docs.length + found.length + kept.length + messages.length + catalog.versions.length + copying.length + pagesEnded.length > 0;
                await retireDerived(tx, erasure.projectId, { writes: named, versions: earlier, facts, copies: [], types: catalogTaken(catalog) }, 'erased', undefined,
                    rewroteOrTook ? 'always' : 'keyed');
                const done: PersonErasureReport = {
                    mark: moved?.mark ?? null, markedAt: moved?.at ?? null,
                    deleted: { records: deletedRecords.length + takenInFlight, participants: withAlone.length + deletedParticipants.length, forms: deletedForms.length },
                    rewritten: {
                        documents: docs.length, passages: found.length + copiesOnly, tableLines: rewrittenLines, records: kept.length, participants: rewrittenRoles,
                        types: catalog.versions.length, messages: messages.length, administered,
                    },
                    redacted: { tags: erasure.tags.filter((t) => seen.has(t)), erasureKeys: erasure.erasureKeys.filter((k) => seen.has(k)) },
                    valuesHers: [...valuesHers].sort(), valuesUnowned: [...valuesUnowned].sort(),
                    lostWithRecords: { values: [...lostValues].sort(), participants: withAlone.length - herRowsWithAlone },
                    keysMerged, renamed: catalog.renamed, retired, pagesEnded: pagesEnded.length, attempts: attempt, vectorsCleared,
                    spacesTouched: [...spacesTouched].sort(),
                    vectorSpaces: [...vectorSpaces].sort(),
                    writes,
                };
                // The change rows of the documents it rewrote, in the statement that keeps it, every rewrite made (changesErased); with nothing to keep, alone.
                const changes = changesErased(tx, erasure.projectId, [...[...docs, ...found, ...kept, ...alone, ...deletedForms, ...copying].map((row) => row.documentId),
                    ...renamedWrites]);
                if (keep !== undefined) await keep(tx, done, changes);
                else if (changes !== null) await tx.execute(sql`WITH ${changes} SELECT 1`);
                return done;
            });
        } catch (error) {
            if (attempt >= ERASURE_ATTEMPTS) throw error;
            if (error instanceof LateDocuments) {
                for (const id of error.documentIds) known.add(id);
                continue;
            }
            if (!triedAgain(error)) throw error;
        }
    }
    return report;
}

/**
 * The change rows of the documents an erasure rewrote -- a document's own lists, a passage, a record kept or gone, a form, a copy of a value, a typed
 * write's passage a rename rewrote --, `erased`, as a common table expression of the statement that ends its transaction (documentChanges.ts,
 * changesRewritten); none where it rewrote none. A document whose records alone a type's rename touched is not among them: it moves no type's id.
 */
function changesErased(tx: Transaction, projectId: string, documentIds: ReadonlyArray<string | null>): SQL | null {
    const ids = [...new Set(documentIds.filter((id): id is string => id !== null))].sort();
    return ids.length === 0 ? null : changesRewritten(tx, projectId, ids);
}

/** Whether `column`, a text or a document of rows of the erasure's, holds any of `tags`: a helper of the query builder's statements, its column theirs. */
const holdsAny = (column: AnyColumn | SQL, tags: readonly string[]): SQL => sql`EXISTS (SELECT 1 FROM pg_catalog.unnest(${sql.param([...tags])}::pg_catalog.text[]) AS h(tag)
    WHERE pg_catalog.strpos(coalesce(${column}::pg_catalog.text, ''), h.tag) > 0)`;

/** `column`, a text, with each pair's first written as its second. */
const tagsRenamed = (column: AnyColumn | SQL, pairs: ReadonlyArray<readonly [string, string]>): SQL =>
    pairs.reduce<SQL>((text, [from, to]) => sql`pg_catalog.replace(${text}, ${from}::pg_catalog.text, ${to}::pg_catalog.text)`, sql`${column}`);

/** `column`, a document, likewise, by its text: a tag holds no character JSON escapes. */
const tagsRenamedJson = (column: AnyColumn, pairs: ReadonlyArray<readonly [string, string]>): SQL => sql`(${tagsRenamed(sql`${column}::pg_catalog.text`, pairs)})::pg_catalog.jsonb`;

/** `column`, a list of texts, likewise, each in its place. */
const tagsRenamedList = (column: AnyColumn, pairs: ReadonlyArray<readonly [string, string]>): SQL =>
    sql`ARRAY(SELECT ${tagsRenamed(sql`u.x`, pairs)} FROM pg_catalog.unnest(${column}) WITH ORDINALITY AS u(x, n) ORDER BY u.n)`;

/** Typed records in flight, `typed`, each that holds one of `tags` without its digest: renamed, its lines are not those the digest proves. */
const digestsTaken = (typed: SQL, tags: readonly string[]): SQL => sql`(SELECT CASE WHEN t.v IS NULL THEN NULL ELSE pg_catalog.jsonb_set(t.v, '{records}',
    (SELECT coalesce(pg_catalog.jsonb_agg(CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.unnest(${sql.param([...tags])}::pg_catalog.text[]) AS g(tag)
        WHERE pg_catalog.strpos(r.e::pg_catalog.text, g.tag) > 0) THEN r.e - 'mac' ELSE r.e END ORDER BY r.n), '[]'::pg_catalog.jsonb)
     FROM pg_catalog.jsonb_array_elements(t.v -> 'records') WITH ORDINALITY AS r(e, n))) END FROM (SELECT ${typed} AS v) AS t)`;

/** A passage of her documents that holds a value given again, as the rename rewrites it: what it writes, and the lines of its table. */
type GivenPassage = {
    readonly passage: { readonly documentId: string; readonly ordinal: number };
    readonly set: Partial<typeof passages.$inferInsert> & { text: string };
    readonly lines: ReturnType<typeof linesAfter>;
};

/** Whether an attribution's entry keeps its value beside her: another subject's, or no person's. */
const keptBy = (entry: unknown, erasure: PersonErasure): boolean =>
    entry === 'nobody' || (Array.isArray(entry) && entry.some((subject) => !erasure.tags.includes(subject) && !erasure.erasureKeys.includes(subject)));

/**
 * Her `values` another keeps after her rewrite -- a record still holding one, one in flight keeping it, a passage whose attribution gives it to another
 * or to no person --, read in her documents, with the rows that keep them: what is given again below, and the copies that stay.
 */
async function keepersOf(tx: Transaction, erasure: PersonErasure, documentIds: readonly string[], values: readonly string[], flights: ReadonlyMap<string, readonly InFlight[]>) {
    const { projectId } = erasure;
    const candidates = [...new Set(values)].filter((value) => tagAt(value, 0)?.kind === 'tier3').sort();
    if (candidates.length === 0 || documentIds.length === 0) return { kept: [] as string[], written: [], held: [], flying: [] };
    const written = await tx.select({
        documentId: memories.documentId, passageOrdinal: memories.passageOrdinal, evidenceSpan: memories.evidenceSpan,
        text: sql<string>`concat_ws(' ', ${memories.content}, ${memories.evidence}, ${memories.extractedFields}::pg_catalog.text, ${memories.unitKey}::pg_catalog.text,
            ${memories.markFields}::pg_catalog.text)`,
    }).from(memories).where(and(eq(memories.projectId, projectId), anyOf(memories.documentId, documentIds), or(holdsAny(memories.content, candidates),
        holdsAny(memories.evidence, candidates), holdsAny(memories.extractedFields, candidates), holdsAny(memories.unitKey, candidates), holdsAny(memories.markFields, candidates))));
    const held = await tx.select({
        documentId: passages.documentId, ordinal: passages.ordinal, text: passages.text, valueSubjects: jsonbAsStored(passages.valueSubjects),
        personalTags: passages.personalTags, copiedFrom: passages.copiedFrom, copiedAs: passages.copiedAs,
    }).from(passages).where(and(eq(passages.projectId, projectId), anyOf(passages.documentId, documentIds), holdsAny(passages.text, candidates)))
        .orderBy(passages.documentId, passages.ordinal);
    const entryOf = (attribution: unknown, value: string): unknown => (attribution !== null && typeof attribution === 'object' ? (attribution as Attribution)[value] : undefined);
    const flying = [...flights.entries()].flatMap(([documentId, records]) => records.map((record) => ({ documentId, ...record })));
    const kept = candidates.filter((value) => written.some((r) => r.text.includes(value)) || flying.some((r) => r.holds.has(value) && !r.goes.has(value))
        || held.some((p) => keptBy(entryOf(p.valueSubjects, value), erasure)));
    return { kept, written, held, flying };
}

/**
 * What another keeps of her values (keepersOf) given again under a new tag of its write (`giveAgain`), the keepers renamed, and every occurrence
 * left in a passage of her documents -- her rewrite wrote hers [REDACTED] where a passage names her, and one that names her not keeps its values --
 * with each copy of it, `copying`, naming the new tag as its source: the passages to rewrite. None without `giveAgain`: refused.
 */
async function givenAgain(tx: Transaction, erasure: PersonErasure, documentIds: readonly string[], keepers: Awaited<ReturnType<typeof keepersOf>>,
    giveAgain: GiveAgain | undefined, copying: readonly CopyingPassage[]): Promise<GivenPassage[]> {
    const { projectId } = erasure;
    const { kept, held } = keepers;
    if (kept.length === 0) return [];
    if (giveAgain === undefined) throw new ValuesHeldBeside();
    const byWrite = new Map<string, string[]>();
    for (const value of kept) gather(byWrite, (tagAt(value, 0) as { readonly namespace: string }).namespace, [value]);
    const pairs = new Map<string, string>();
    for (const [namespace, tags] of byWrite) {
        const given = await giveAgain(tx, namespace, tags);
        if (given.length !== tags.length || given.some((tag) => tagAt(tag, 0)?.kind !== 'tier3')) throw new ValuesHeldBeside();
        tags.forEach((tag, i) => pairs.set(tag, given[i]!));
    }
    const list = [...pairs];
    const olds = [...pairs.keys()];
    // The records that keep them, renamed: their evidence's span went with the text's length, as a record an erasure rewrites keeps none.
    await tx.update(memories).set({
        content: tagsRenamed(memories.content, list) as unknown as string, evidence: tagsRenamed(memories.evidence, list) as unknown as string,
        extractedFields: tagsRenamedJson(memories.extractedFields, list), unitKey: tagsRenamedJson(memories.unitKey, list), markFields: tagsRenamedJson(memories.markFields, list),
        valueSubjects: tagsRenamedJson(memories.valueSubjects, list), evidenceSpan: null,
        recordMac: sql`CASE WHEN ${memories.recordMac} IS NULL THEN NULL ELSE pg_catalog.split_part(${memories.recordMac}, ':', 1) || ':' END` as unknown as string,
    }).where(and(eq(memories.projectId, projectId), anyOf(memories.documentId, documentIds), or(holdsAny(memories.content, olds), holdsAny(memories.evidence, olds),
        holdsAny(memories.extractedFields, olds), holdsAny(memories.unitKey, olds), holdsAny(memories.markFields, olds))));
    await tx.update(documents).set({
        typedRecords: digestsTaken(tagsRenamedJson(documents.typedRecords, list), [...pairs.values()]), brief: tagsRenamedJson(documents.brief, list),
        valueSubjects: tagsRenamedJson(documents.valueSubjects, list),
        personalTags: tagsRenamedList(documents.personalTags, list) as unknown as string[],
    }).where(and(eq(documents.projectId, projectId), anyOf(documents.documentId, documentIds), or(holdsAny(documents.typedRecords, olds), holdsAny(documents.brief, olds))));
    const own = held.length === 0 ? [] : await tx.select({
        documentId: tableLines.documentId, tableNo: tableLines.tableNo, lineNo: tableLines.lineNo, ordinal: tableLines.ordinal, cells: tableLines.cells,
    }).from(tableLines).where(and(eq(tableLines.projectId, projectId), pairIn(tableLines.documentId, tableLines.ordinal, 'int4',
        held.map((p): readonly [string, number] => [p.documentId, p.ordinal])))).orderBy(tableLines.documentId, tableLines.tableNo, tableLines.lineNo);
    const out: GivenPassage[] = [];
    for (const p of held) {
        let text = p.text;
        for (const tag of parseTags(p.text).reverse()) {
            const to = pairs.get(p.text.slice(tag.start, tag.end));
            if (tag.kind === 'tier3' && to !== undefined) text = text.slice(0, tag.start) + to + text.slice(tag.end);
        }
        const renamedTo = (value: string): string | null => {
            const to = pairs.get(value);
            return to === undefined ? value : text.includes(to) ? to : null;
        };
        const attribution = p.valueSubjects === null ? null
            : Object.fromEntries(Object.entries(p.valueSubjects as Attribution).flatMap(([value, entry]) => (renamedTo(value) === null ? [] : [[renamedTo(value)!, entry]])));
        const copies = p.copiedAs.flatMap((copy, i) => (renamedTo(copy) === null ? [] : [[pairs.get(p.copiedFrom[i]!) ?? p.copiedFrom[i]!, renamedTo(copy)!] as const]));
        out.push({
            passage: p, lines: linesAfter(text, own.filter((l) => l.documentId === p.documentId && l.ordinal === p.ordinal)),
            set: {
                text, valueSubjects: attribution, personalTags: p.personalTags.flatMap((tag) => (renamedTo(tag) === null ? [] : [renamedTo(tag)!])),
                copiedFrom: copies.map(([from]) => from), copiedAs: copies.map(([, as]) => as),
            },
        });
    }
    // The copies elsewhere of a value given again, which stay: each names the new tag as its source, so that whoever erases its keeper takes them.
    const heldHere = new Set(held.map(passageKey));
    const renaming = copying.filter((p) => !heldHere.has(passageKey(p)) && p.copiedFrom.some((from) => pairs.has(from)));
    if (renaming.length > 0) {
        await tx.update(passages).set({ copiedFrom: tagsRenamedList(passages.copiedFrom, list) as unknown as string[] }).where(and(eq(passages.projectId, projectId),
            pairIn(passages.documentId, passages.ordinal, 'int4', renaming.map((p): readonly [string, number] => [p.documentId, p.ordinal]))));
    }
    return out;
}

/** A value of hers that another row holds, which no masker was there to give again: the erasure is refused whole, nothing written. */
export class ValuesHeldBeside extends Error {
    constructor() {
        super('a value of hers that another row holds needs the masker to give it again');
    }
}

/** A LIMIT no project's passages reach: a planner's fence, so that a subquery is planned alone, by its own conditions. */
const FENCE = Number.MAX_SAFE_INTEGER;

/** A candidate of a person's erasure, by its tag and the write its relation was recorded at, and the masked passage it stands in. */
export type CandidatePassage = { readonly tag: string; readonly ns: string | null; readonly documentId: string; readonly ordinal: number; readonly text: string };

/**
 * The masked passage each candidate of a person's erasure stands in, read for an administrator as the erasure reads her rows, no reader's
 * rule: the project's first by document and place whose tags hold the candidate's, a name's under any type, of the write its relation names where
 * one does. The passages holding it are found by the tags' index, behind a fence (FENCE) that keeps the order from walking the key instead.
 */
export async function candidatePassages(db: Executor, projectId: string, wanted: ReadonlyArray<{ readonly tag: string; readonly ns: string | null }>): Promise<CandidatePassage[]> {
    if (wanted.length === 0) return [];
    const holding = db.select({ documentId: passages.documentId, ordinal: passages.ordinal }).from(passages)
        .where(and(eq(passages.projectId, projectId), sql`pg_catalog.cardinality(${passages.tags}) > 0`, sql`${passages.tags} && ${tagsOfColumn(sql`c.tag`)}`,
            sql`(c.ns IS NULL OR ${passages.tier3Ns} = c.ns)`))
        .limit(FENCE).as('holding');
    const first = db.select({ documentId: holding.documentId, ordinal: holding.ordinal }).from(holding).orderBy(holding.documentId, holding.ordinal).limit(1).as('first');
    return db.select({ tag: sql<string>`c.tag`, ns: sql<string | null>`c.ns`, documentId: passages.documentId, ordinal: passages.ordinal, text: passages.text })
        .from(sql`ROWS FROM (pg_catalog.unnest(${sql.param(wanted.map((w) => w.tag))}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(wanted.map((w) => w.ns))}::pg_catalog.text[])) AS c(tag, ns)`)
        .innerJoinLateral(first, sql`true`)
        .innerJoin(passages, and(eq(passages.projectId, projectId), eq(passages.documentId, first.documentId), eq(passages.ordinal, first.ordinal)));
}

/**
 * The project's passages that hold one of `tags`, a list of the statement it is a subquery of, by the tags' index, each by its write and its own tags: read for an administrator,
 * under no reader's rule, for what a proposal of an erasure says stands beside her.
 */
export const passagesNaming = (db: Pick<Executor, 'select'>, projectId: string, tags: SQL) => db.select({ ns: passages.tier3Ns, tags: passages.tags }).from(passages)
    .where(and(eq(passages.projectId, projectId), sql`pg_catalog.cardinality(${passages.tags}) > 0`, sql`${passages.tags} && ${tags}`));

/**
 * Whether a row of the stores or a held page still holds her, by an attempt's search: what a writer that read a mark older than the
 * erasure's left past the stores' step, which the erasure's step of her identities asks under the mark it moved again.
 */
export async function holdsPerson(tx: Transaction, erasure: PersonErasure): Promise<boolean> {
    if ((await documentsHolding(tx, erasure, [...erasure.tags, ...erasure.erasureKeys], [])).length > 0) return true;
    // A thread's message that names her: the stores' step rewrote every one it found.
    const [message] = await tx.select({ position: conversationMessages.position }).from(conversationMessages).where(and(eq(conversationMessages.projectId, erasure.projectId),
        or(overlaps(conversationMessages.tags, erasure.tags), overlaps(conversationMessages.erasureKeys, erasure.erasureKeys)))).limit(1);
    if (message !== undefined) return true;
    const [page] = await tx.select({ jobId: ingestJobs.jobId }).from(ingestJobs)
        .where(and(eq(ingestJobs.projectId, erasure.projectId), eq(ingestJobs.kind, 'page'), eq(ingestJobs.state, 'held'), namingHer(erasure, { typeMap: ingestJobs.typeMap, request: ingestJobs.request }))).limit(1);
    return page !== undefined;
}
