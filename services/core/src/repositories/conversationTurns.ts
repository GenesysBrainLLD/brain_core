// What a chat's turn reads in its first statement beside a sealed read's facts (spaceReadFacts.ts, readSearchFactsUnderSession and its key's
// twin): the conversation, whether the reader is its author; the turn its operation already wrote, its F, the rows its reply showed as they
// stand at their versions and the answer it was given, and the turn written under its id; its thread's last messages, for a turn its model
// answers, and their persons' lookup pairs, a partial name's anchors for any turn; the Space's deletion counter, by its key and under no lock;
// what its masking carries to seal the turn's write and its facts, the Space's current epoch's wraps, the newest name identities, the
// project's erasure mark and a receipt's ticket; and what the write gate decides its facts by, the project's and the Space's states. Columns
// of that one statement: no statement more. The turn's write is the ingest's door's (writeTurnAdmitted).

import { and, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { THREAD_MESSAGES, type ConversationAnchor, type Replaces, type Speaker } from '../../../../packages/masker-wire/src/index.ts';
import { documents } from '../schema/index.ts';
import type { ShownFound } from './passageSearch.ts';
import { carriedOf, carriedParts, ticketColumn, ticketOf, type KnownRow, type WrapRow } from './sealedIngestFacts.ts';
import type { DisplacementLink, KeptResult } from './storeReads.ts';
import type { FoundPassage } from '../search/rows.ts';

/** What a turn's columns are read for: its Space, conversation, own id and operation, and who reads, as the statement names them. */
export type TurnColumnsInput = {
    readonly spaceId: string;
    readonly conversationId: string;
    readonly message: string;
    readonly keyDigest: string;
    /** Whether its model answers it, and so reads its thread's last messages: none for a turn of rows. */
    readonly thread: boolean;
    /** Its asker's gesture, the private fact of hers it publishes, by its id; none for a turn that publishes none. */
    readonly publish: string | null;
    /**
     * How the rows its reply showed are read again, by their addresses: the search's (passageSearch.ts, shownRowsColumn), which its door hands
     * it, no module this statement's reach importing the search.
     */
    readonly shown: (db: Executor, projectId: SQLWrapper, shown: SQL) => SQL<readonly ShownFound[]>;
    /** The actor its operation is unique for, a subject or a key's lineage, and the namespace it reads and writes in. */
    readonly actor: { readonly kind: 'subject' | 'api_key'; readonly id: SQLWrapper };
    readonly owner: { readonly kind: string | SQLWrapper; readonly id: string | SQLWrapper };
};

/** A statement that finds no job: what carriedParts reads under for a turn, whose write names no job of its own. */
const NO_JOB = sql`SELECT NULL::pg_catalog.text AS job_id, NULL::pg_catalog.text AS request_fingerprint, NULL::pg_catalog.text AS state,
    NULL::pg_catalog.text AS document_id, NULL::pg_catalog.int4 AS document_version WHERE false`;

/** Whether the conversation is the reader's own, its author's alone: what a turn's thread and a history's page are held to in SQL. */
const mineOf = (projectId: SQLWrapper, spaceId: string, conversationId: string, owner: TurnColumnsInput['owner']) => sql`EXISTS (SELECT 1 FROM core.conversations c
    WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.conversation_id = ${conversationId}
    AND c.owner_kind = ${owner.kind}::pg_catalog.text AND c.owner_id = ${owner.id}::pg_catalog.text)`;

/**
 * Of the versions an answer's row keeps among its sources, those its reads saw, which a turn asked again and a history read by: the first its answer
 * counts, and every one where it counts none, its replies having shown words of no other (turnRoute.ts, answerKept). `row` names the message.
 */
const versionsSeen = (row: 'a' | 'm') => sql.raw(`${row}.source_versions[:coalesce((${row}.answer ->> 'versionsSeen')::pg_catalog.int4, pg_catalog.cardinality(${row}.source_versions))]`);

/** The turn's columns, by the statement's project. */
export function turnColumns(db: Executor, projectId: SQLWrapper, input: TurnColumnsInput) {
    const { spaceId, conversationId } = input;
    const epoch = sql`SELECT c.current_epoch FROM core.clusters c WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.deleted_at IS NULL`;
    const carried = carriedParts(projectId, spaceId, epoch, NO_JOB);
    const ofThread = sql`m.project_id = ${projectId} AND m.cluster_id = ${spaceId} AND m.conversation_id = ${conversationId}`;
    // Its thread's last messages, held in SQL to the reader's own conversation, each with its text's entries and, a turn's, its dictionary.
    const mine = mineOf(projectId, spaceId, conversationId, input.owner);
    // A turn's with who spoke it; an answer's with the facts its reply offered its asker, which her next turn may adopt.
    const thread = !input.thread ? sql<readonly ThreadRow[] | null>`NULL::pg_catalog.jsonb` : sql<readonly ThreadRow[] | null>`(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
            l.position, l.role, l.family_id, l.text, l.entries, l.tier3_ns, (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.encode(d.ciphertext, 'hex') ORDER BY d.piece), '[]'::pg_catalog.jsonb)
                FROM core.family_tier3_dictionaries d WHERE d.project_id = l.project_id AND d.ns = l.tier3_ns), l.mention_lookup, l.speaker,
            (SELECT coalesce(pg_catalog.jsonb_agg(o.value -> 'text'), '[]'::pg_catalog.jsonb) FROM pg_catalog.jsonb_array_elements(l.answer -> 'memory' -> 'notKept') o
                WHERE o.value ->> 'why' = 'not_said' AND o.value ->> 'text' IS NOT NULL),
            (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(k.value ->> 'memoryId', k.value ->> 'text')), '[]'::pg_catalog.jsonb)
                FROM pg_catalog.jsonb_array_elements(l.answer -> 'memory' -> 'remembered') k WHERE k.value ->> 'memoryId' IS NOT NULL AND k.value ->> 'text' IS NOT NULL),
            l.catalog, l.withheld) ORDER BY l.position DESC)
        FROM (SELECT m.project_id, m.position, m.role, m.family_id, m.text, m.entries, m.tier3_ns, m.mention_lookup, m.speaker, m.answer,
                pg_catalog.cardinality(m.source_types) > 0 AND m.released IS NULL AS catalog,
                (pg_catalog.cardinality(m.source_types) > 0 AND m.released IS NULL) OR (m.released IS NOT NULL
                    AND pg_catalog.jsonb_path_exists(m.answer, '$.member.released.restsOn[*] ? (exists (@.typeId))')) AS withheld FROM core.conversation_messages m
            WHERE ${ofThread} AND m.role <> 'gone' AND ${mine} ORDER BY m.position DESC LIMIT ${THREAD_MESSAGES}) l)`;
    // A turn of rows's: the lookup pairs of the persons its last messages named, each once, what a partial name it writes may take; a turn
    // its model answers takes those of the messages its model reads, its thread's.
    const anchors = input.thread ? sql<readonly AnchorRow[] | null>`NULL::pg_catalog.jsonb` : sql<readonly AnchorRow[] | null>`(SELECT coalesce(pg_catalog.jsonb_agg(DISTINCT
        pg_catalog.jsonb_build_array(p.value ->> 'key', p.value ->> 'anchor')), '[]'::pg_catalog.jsonb)
        FROM (SELECT m.mention_lookup FROM core.conversation_messages m WHERE ${ofThread} AND m.role <> 'gone' AND ${mine} ORDER BY m.position DESC LIMIT ${THREAD_MESSAGES}) l,
            pg_catalog.jsonb_array_elements(l.mention_lookup) p)`;
    // Its asker's gesture: the fact it names, by its keys, of this conversation alone -- its turn's speaker, what its reply said of its readers
    // and of the memory it replaces, at the version its write bound where it bound one, none for a copy, which no reply listed --, whether a
    // copy of it was written, whether its first stage committed, its write's namespace and dictionary.
    const factDocument = db.select({ version: documents.version, replacesVersion: documents.replacesVersion }).from(documents).where(and(
        sql`${documents.projectId} = f.project_id`, sql`${documents.clusterId} = f.cluster_id`, sql`${documents.ownerKind} = f.owner_kind`,
        sql`${documents.ownerId} = f.owner_id`, sql`${documents.sourceDoc} = 'mem_' || f.memory_id`));
    const publish = input.publish === null ? sql<PublishRow | null>`NULL::pg_catalog.jsonb` : sql<PublishRow | null>`(SELECT pg_catalog.jsonb_build_object(
            'speaker', t.speaker, 'text', r.value ->> 'text', 'keptPrivate', r.value ->> 'keptPrivate',
            'replaces', CASE WHEN d.replaces_version IS NULL THEN r.value -> 'replaces' ELSE (r.value -> 'replaces') || pg_catalog.jsonb_build_object('version', d.replaces_version) END,
            'staged', d.version >= 1, 'namespace', n.ns,
            'copied', EXISTS (SELECT 1 FROM core.memory_ids c WHERE c.project_id = f.project_id AND c.cluster_id = f.cluster_id AND c.published_from = f.memory_id),
            'pieces', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.encode(x.ciphertext, 'hex') ORDER BY x.piece), '[]'::pg_catalog.jsonb)
                FROM core.family_tier3_dictionaries x WHERE x.project_id = f.project_id AND x.ns = n.ns))
        FROM core.memory_ids f
        JOIN core.conversation_messages t ON t.project_id = f.project_id AND t.cluster_id = f.cluster_id AND t.conversation_id = f.conversation_id AND t.family_id = f.turn_message
        LEFT JOIN core.conversation_messages a ON a.project_id = t.project_id AND a.cluster_id = t.cluster_id AND a.conversation_id = t.conversation_id
            AND a.position = t.position + 1 AND a.role = 'answer'
        LEFT JOIN LATERAL (SELECT e.value FROM pg_catalog.jsonb_array_elements(a.answer -> 'memory' -> 'remembered') e WHERE e.value ->> 'memoryId' = f.memory_id) r ON true
        JOIN LATERAL (${factDocument}) d ON true
        LEFT JOIN core.tier3_namespaces n ON n.project_id = f.project_id AND n.cluster_id = f.cluster_id AND n.memory_id = f.memory_id AND n.owner_kind = 'family'
        WHERE f.project_id = ${projectId} AND f.cluster_id = ${spaceId} AND f.memory_id = ${input.publish}::pg_catalog.text AND f.conversation_id = ${conversationId}
            AND ${mine})`;
    return {
        turnPublish: publish,
        turnConversation: sql<ConversationRow | null>`(SELECT pg_catalog.jsonb_build_object('private', c.private, 'offRecord', c.off_record, 'agentText', c.agent_text,
            'generation', c.generation, 'mine', c.owner_kind = ${input.owner.kind}::pg_catalog.text AND c.owner_id = ${input.owner.id}::pg_catalog.text)
            FROM core.conversations c WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.conversation_id = ${conversationId})`,
        turnOfOperation: sql<OperationRow | null>`(SELECT pg_catalog.jsonb_build_object('conversationId', m.conversation_id, 'message', m.family_id, 'position', m.position,
            'fingerprint', m.request_fingerprint, 'shown', m.shown, 'rows', ${input.shown(db, projectId, sql`m.shown`)}, 'namespace', m.tier3_ns,
            'answer', coalesce(a.answer, m.answer), 'answerId', a.family_id, 'results', a.results, 'versions', ${versionsSeen('a')},
            'released', pg_catalog.encode(a.released, 'hex'))
            FROM core.conversation_messages m LEFT JOIN core.conversation_messages a ON a.project_id = m.project_id AND a.cluster_id = m.cluster_id
                AND a.conversation_id = m.conversation_id AND a.position = m.position + 1 AND a.role = 'answer'
            WHERE m.role = 'turn' AND m.actor_kind = ${input.actor.kind}::pg_catalog.text AND m.actor_id = ${input.actor.id}
            AND m.idempotency_key_digest = ${input.keyDigest}::pg_catalog.text)`,
        turnOfMessage: sql<MessageTaken | null>`(SELECT pg_catalog.jsonb_build_object('gone', m.role = 'gone', 'sameKey', m.idempotency_key_digest = ${input.keyDigest}::pg_catalog.text)
            FROM core.conversation_messages m WHERE ${ofThread} AND m.family_id = ${input.message}::pg_catalog.text)`,
        turnThread: thread,
        turnAnchors: anchors,
        deletionCounter: sql<string | null>`(SELECT d.counter::pg_catalog.text FROM core.deletion_counters d WHERE d.project_id = ${projectId} AND d.cluster_id = ${spaceId})`,
        turnEpoch: sql<number | null>`(${epoch})`,
        // A turn its model answers may remember, and a gesture writes a fact again: their receipts take the statement's one ticket, before its masking.
        turnTicket: input.thread || input.publish !== null ? ticketColumn(sql`true`) : sql<string | null>`NULL::pg_catalog.int8`,
        turnStates: sql<StatesRow | null>`(SELECT pg_catalog.jsonb_build_object('project', p.state, 'space', c.state) FROM core.projects p
            LEFT JOIN core.clusters c ON c.project_id = p.project_id AND c.cluster_id = ${spaceId} AND c.deleted_at IS NULL WHERE p.project_id = ${projectId})`,
        turnEpochKeys: carried.epochKeys,
        turnKnown: carried.knownWithWords,
        turnErasureMark: carried.erasureMark,
    };
}

/**
 * The fact a turn's gesture names, as the statement read it: its turn's speaker, its text, why its reply kept it private and the memory it
 * said it replaces, with the version its write bound where it bound one, whether its first stage committed and a copy of it was written, its
 * write's namespace and dictionary's pieces in hex.
 */
export type PublishRow = {
    readonly speaker: Speaker; readonly text: string | null; readonly keptPrivate: string | null; readonly replaces: Replaces | null; readonly staged: boolean;
    readonly copied: boolean; readonly namespace: string | null; readonly pieces: readonly string[];
};

/** The message its id names in its conversation, as the statement read it: whether it is a turn's tombstone, and whether its turn was sent under this key. */
export type MessageTaken = { readonly gone: boolean; readonly sameKey: boolean };

/**
 * The conversation as the statement read it: its choices, whether its thread showed the model an agent's text, its generation, which a retirement
 * of an answer of it moves, and whether its author is the reader.
 */
export type ConversationRow = { readonly private: boolean; readonly offRecord: boolean; readonly agentText: boolean; readonly generation: number; readonly mine: boolean };

/** The project's state, active or frozen, and the Space's, active or rekeying, none where it is gone: what the write gate reads beside the read's facts. */
export type StatesRow = { readonly project: string; readonly space: string | null };

/**
 * The turn its operation wrote, as read again: its conversation, its id, its place, its F, the rows its reply showed by their addresses and
 * as they stand at those versions, its write's namespace, and what its reply said beside them -- its answer's member and what it remembered,
 * a turn of rows's own row's memory --; its answer's id, results, versions read and released answer sealed (hex): one, by its write.
 */
export type OperationRow = {
    readonly conversationId: string; readonly message: string; readonly position: number; readonly fingerprint: string; readonly shown: readonly ShownRow[];
    readonly rows: readonly ShownFound[]; readonly namespace: string; readonly answer: Readonly<Record<string, unknown>>; readonly answerId: string | null;
    readonly results: readonly KeptResult[] | null; readonly versions: readonly string[] | null; readonly released: string | null;
};

/**
 * A row a turn's reply showed, as its row keeps it, in the reply's order: its document, place, version and score; its fold's passages, each
 * by address and version; what displaced it, its chain's last link (KeptLink) with the links before it; and what stood beside its statement
 * in its unit, each by why, its field, its document and record and version, and its day.
 */
export type ShownRow = readonly [documentId: string, ordinal: number, version: number, score: number, alsoSaid: ReadonlyArray<readonly [documentId: string, ordinal: number, version: number]>,
    displaced: readonly [...KeptLink, links: readonly KeptLink[]] | null,
    beside: ReadonlyArray<readonly [why: string, field: string | null, documentId: string, space: string | null, record: string | null, version: number | null, day: string | null]>];
/** A link of what displaced a turn's row, as its row keeps it: its document, version and passage, its day, and the record that closed the one before it. */
export type KeptLink = readonly [documentId: string, version: number, ordinal: number, day: string, record: readonly [space: string, record: string] | null];

/** The links of what displaced a kept row, the first what closed it, the last the one its reply showed; none for a row nothing displaced. */
export const keptLinks = (displaced: ShownRow[5]): readonly KeptLink[] => (displaced === null ? []
    : [...displaced[5], [displaced[0], displaced[1], displaced[2], displaced[3], displaced[4]]]);

/** A row a turn's reply shows, as its row keeps it (ShownRow): every link of what displaces it that its reply admits. */
export function keptRowOf(row: FoundPassage): ShownRow {
    const link = (l: DisplacementLink): KeptLink => [l.by, l.version, l.nowOrdinal, l.day, l.record];
    return [row.documentId, row.ordinal, row.version, row.score, row.alsoSaid.map((a) => [a.documentId, a.ordinal, a.version] as const),
        row.displaced === null ? null : [...link(row.displaced), row.displaced.links.slice(0, -1).map(link)],
        row.beside.map((b) => [b.why, b.field, b.by, b.record === null ? null : b.clusterId, b.record, b.version, b.day] as const)];
}

/**
 * A message of the thread as the statement read it: its place, role, family, masked text, entries, namespace, dictionary's pieces in hex,
 * lookup pairs, a turn's speaker, an answer's offers, and the facts its turn kept, each its id and its text.
 */
export type ThreadRow = readonly [number, 'turn' | 'answer', string, string, readonly string[], string | null, readonly string[], ReadonlyArray<{ readonly key: string; readonly anchor: string }>,
    Speaker | null, readonly string[], ReadonlyArray<readonly [string, string]>, boolean, boolean];

/** A message of the thread as a turn's answer reads it: its text and entries, and a turn's write, its namespace and dictionary. */
export type ThreadMessageRead = {
    readonly position: number; readonly role: 'turn' | 'answer'; readonly familyId: string; readonly text: string; readonly entries: readonly string[];
    readonly namespace: string | null; readonly pieces: readonly string[];
    /** The lookup pairs of the persons it names, each its key and its person's id. */
    readonly anchors: readonly ConversationAnchor[];
    /** A turn's: who it says spoke. An answer's: the facts its reply offered its asker, masked as the answer, each kept by her next turn's word. */
    readonly speaker: Speaker | null;
    readonly offers: readonly string[];
    /** An answer's: the facts its turn kept, each its id and its text as the reply listed it, which a later turn's model may name forgotten. */
    readonly kept: ReadonlyArray<{ readonly id: string; readonly text: string }>;
    /** An answer's: whether it rests on a version of the catalog, which a reader who may not list the catalog is shown none of; a released one aside, its text its note. */
    readonly catalog: boolean;
    /** An answer's: whether such a reader is shown none of its facts, offered or kept: one on a version, or a released one among whose candidates one stands. */
    readonly withheld: boolean;
};

/** A lookup pair as the statement read it: its key, and its person's tag. */
export type AnchorRow = readonly [string, string];

/** The turn's columns as one row holds them. */
export type TurnRow = {
    readonly turnPublish: PublishRow | null;
    readonly turnConversation: ConversationRow | null;
    readonly turnOfOperation: OperationRow | null;
    readonly turnOfMessage: MessageTaken | null;
    readonly turnThread: readonly ThreadRow[] | null;
    readonly turnAnchors: readonly AnchorRow[] | null;
    readonly turnTicket: string | null;
    readonly turnStates: StatesRow | null;
    readonly deletionCounter: string | null;
    readonly turnEpoch: number | null;
    readonly turnEpochKeys: readonly WrapRow[] | null;
    readonly turnKnown: KnownRow | null;
    readonly turnErasureMark: string | null;
};

/** What a turn read in its first statement, as the route reads it. */
export type TurnRead = {
    /** The fact its asker's gesture names, none where it names none or no fact of this conversation is that one. */
    readonly publish: PublishRow | null;
    readonly conversation: ConversationRow | null;
    readonly ofOperation: OperationRow | null;
    /** The message its id names in its conversation, a turn's tombstone among them; none where the id is free. */
    readonly messageTaken: MessageTaken | null;
    /** Its thread's last messages, the oldest first: none for a turn of rows. */
    readonly thread: readonly ThreadMessageRead[];
    /** A turn of rows's: the lookup pairs of the persons its last messages named, each its person's id; a turn its model answers reads its thread's. */
    readonly anchors: readonly ConversationAnchor[];
    /** The receipt's ticket its facts' writes take, none for a turn of rows; the project's and the Space's states. */
    readonly ticket: number | null;
    readonly states: StatesRow | null;
    /** The Space's deletion counter as read under no lock: what the turn's write compares the one it holds with; none where its Space has no row. */
    readonly deletionCounter: number | null;
    readonly epoch: number | null;
    readonly carried: ReturnType<typeof carriedOf>;
};

export function turnOf(row: TurnRow): TurnRead {
    const counter = row.deletionCounter === null ? null : Number(row.deletionCounter);
    if (counter !== null && (!Number.isSafeInteger(counter) || counter < 0)) throw new TypeError(`a deletion counter read ${row.deletionCounter}, no whole number from 0 up`);
    return {
        publish: row.turnPublish, conversation: row.turnConversation, ofOperation: row.turnOfOperation, messageTaken: row.turnOfMessage, deletionCounter: counter, epoch: row.turnEpoch,
        thread: [...(row.turnThread ?? [])].reverse().map(([position, role, familyId, text, entries, namespace, pieces, pairs, speaker, offers, kept, catalog, withheld]) => ({
            position, role, familyId, text, entries, namespace, pieces, anchors: pairs.map((p) => ({ key: p.key, id: p.anchor.slice('[PERSON_'.length, -1) })), speaker, offers,
            kept: kept.map(([id, factText]) => ({ id, text: factText })), catalog, withheld,
        })),
        anchors: (row.turnAnchors ?? []).map(([key, anchor]) => ({ key, id: anchor.slice('[PERSON_'.length, -1) })),
        ticket: ticketOf(row.turnTicket), states: row.turnStates,
        carried: carriedOf({
            roots: [], epochKeys: row.turnEpochKeys ?? [], job: null, known: row.turnKnown ?? [], vetoes: [], registryGeneration: 0, maskingProfile: null, erasureMark: row.turnErasureMark,
        }),
    };
}

/** The turn's columns as the search's statement spreads them: SQL by name. */
export type TurnColumns = ReturnType<typeof turnColumns>;
export type { SQL };

/** What a deletion of a conversation reads in its facts' statement: its Space and its id, and the reader's namespace. */
export type DeletionColumnsInput = { readonly spaceId: string; readonly conversationId: string; readonly owner: TurnColumnsInput['owner'] };

/** The conversation a deletion names as its facts' statement reads it, under no lock: whether the reader is its author; none where it is not there. */
export type DeletionRow = { readonly mine: boolean };

/** A deletion's column, by the statement's project: the conversation named and whether it is the reader's own. */
export function deletionColumns(projectId: SQLWrapper, input: DeletionColumnsInput) {
    return {
        deletion: sql<DeletionRow | null>`(SELECT pg_catalog.jsonb_build_object('mine', c.owner_kind = ${input.owner.kind}::pg_catalog.text AND c.owner_id = ${input.owner.id}::pg_catalog.text)
            FROM core.conversations c WHERE c.project_id = ${projectId} AND c.cluster_id = ${input.spaceId} AND c.conversation_id = ${input.conversationId})`,
    };
}

/**
 * What a conversation's history reads: its Space and its id, the reader's namespace, the place after which its page starts (0 from the
 * thread's first message), how many messages the page holds at the most, and whether it is read in clear.
 */
export type HistoryColumnsInput = {
    readonly spaceId: string;
    readonly conversationId: string;
    readonly owner: TurnColumnsInput['owner'];
    readonly after: number;
    readonly limit: number;
    readonly clear: boolean;
};

/**
 * A history's column, by the statement's project: its page, none where the conversation is not the reader's own -- the messages after the
 * place asked by place, one more than the page holds, which says whether a page follows. Read in clear, each message holds what its
 * rendering reads beside: its id, a turn's write, an answer's results, released answer, the versions its reads saw and its turn's write.
 */
export function historyColumns(projectId: SQLWrapper, input: HistoryColumnsInput) {
    // In clear, an answer's turn, the message before it, read once: its write, the rows its reply showed and its own id.
    const clear = input.clear ? sql`, 'familyId', m.family_id, 'namespace', m.tier3_ns, 'results', m.results, 'blob', pg_catalog.encode(m.released, 'hex'),
        'versions', ${versionsSeen('m')}, 'turnNamespace', t.tier3_ns, 'turnShown', t.shown, 'turnMessage', t.family_id` : sql``;
    const turnOf = input.clear ? sql` LEFT JOIN LATERAL (SELECT t.tier3_ns, t.shown, t.family_id FROM core.conversation_messages t WHERE m.role = 'answer'
        AND t.project_id = ${projectId} AND t.cluster_id = ${input.spaceId} AND t.conversation_id = ${input.conversationId} AND t.position = m.position - 1 LIMIT 1) t ON true` : sql``;
    // Its messages gathered by ARRAY: jsonb_agg pays a list inside one by its square, and an answer in clear that counts the lines of hundreds of thousands of
    // documents keeps a version of each.
    return {
        historyPage: sql<readonly HistoryRow[] | null>`(SELECT CASE WHEN ${mineOf(projectId, input.spaceId, input.conversationId, input.owner)} THEN pg_catalog.to_jsonb(ARRAY(
            SELECT pg_catalog.jsonb_build_object('position', m.position, 'role', m.role, 'speaker', m.speaker,
                'writtenAt', pg_catalog.to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'text', m.text, 'answer', m.answer,
                'released', m.released IS NOT NULL,
                'catalog', pg_catalog.cardinality(m.source_types) > 0 AND m.released IS NULL${clear})
            FROM (SELECT l.position, l.role, l.speaker, l.created_at, l.text, l.answer, l.released, l.family_id, l.tier3_ns, l.results, l.source_versions, l.source_types
                FROM core.conversation_messages l WHERE l.project_id = ${projectId} AND l.cluster_id = ${input.spaceId} AND l.conversation_id = ${input.conversationId}
                AND l.position > ${input.after}::pg_catalog.int4 AND l.role <> 'gone' ORDER BY l.position LIMIT ${input.limit + 1}::pg_catalog.int4) m${turnOf} ORDER BY m.position)) END)`,
    };
}

/**
 * A message of a history's page as the statement read it: `answer` what its row keeps of its reply -- an answer's member, what its turn
 * remembered and the families its release showed; a turn of rows's own memory --, `released` whether it keeps a released answer; the rest
 * read in clear alone.
 */
export type HistoryRow = {
    readonly position: number; readonly role: 'turn' | 'answer'; readonly speaker: Speaker | null; readonly writtenAt: string; readonly text: string;
    readonly answer: Readonly<Record<string, unknown>> | null; readonly released: boolean;
    /** An answer's, a released one aside: whether it rests on a version of the catalog, which a reader who may not list the catalog is shown none of. */
    readonly catalog: boolean;
    readonly familyId?: string; readonly namespace?: string | null; readonly results?: readonly KeptResult[] | null; readonly blob?: string | null;
    readonly versions?: readonly string[];
    /** An answer's: its turn's write, the rows its reply showed and its turn's own id, of the message before it, which a page may begin after. */
    readonly turnNamespace?: string | null;
    readonly turnShown?: readonly ShownRow[] | null;
    readonly turnMessage?: string | null;
};

/** A history's page as the statement read it: whether the conversation is the reader's own, its messages, and whether more follow them. */
export type HistoryRead = { readonly mine: boolean; readonly messages: readonly HistoryRow[]; readonly more: boolean };

/** The history's column as one row holds it, read: the page cut to its size, the one past it telling that more follow; none another's. */
export function historyOf(row: { readonly historyPage: readonly HistoryRow[] | null }, limit: number): HistoryRead {
    const page = row.historyPage ?? [];
    return { mine: row.historyPage !== null, messages: page.slice(0, limit), more: page.length > limit };
}
