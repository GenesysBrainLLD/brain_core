// The inventory of a person's erasure: every archive that holds a person a project's memories
// name, a handle to her -- one of her tags, an erasure key of a name of hers left in clear (ek1_), a key of its pieces (ec1_), an identity's
// id -- or a form of hers, each with what reaches it at her erasure and the step of the erasure that erases it, the identity step's archives
// among them. erasureInventory.test.ts holds it to the catalog: every column of every table of the schema is named here, or in
// ERASURE_COLUMNS for the stores of the ingest, as holding her or as holding no person, so that a column added is red until it is named;
// every column her handles stand in, on a project where the real route and stages planted her, is one named as holding her; and every column
// named as holding her is one her erasure, run to its end, took her out of. A subject's columns -- an account's, a writer's, an actor's --
// hold no person here: what a writer wrote is her account's step's, and the rows of an account's sign-ins its erasure's end's (accountErasure.ts).

import { ADMINISTERED, ERASURE_COLUMNS } from './storeErasure.ts';

/**
 * The steps of a person's erasure, in their order: after the stores', the reading of every text left, which sends it back to them where it finds a name
 * of hers no key says; her identities' right after, so that few documents that name her commit between, each sending it back too; after every step that
 * takes a row of hers, the wait for the upkeep the stores' step asked of her Spaces, that of her account's step and of the end served after the erasure.
 */
export const ERASURE_STEPS = ['handles', 'stores', 'texts', 'registry', 'dictionaries', 'account', 'lexicons', 'forget', 'record'] as const;
export type ErasureStep = typeof ERASURE_STEPS[number];

/** How many steps an erasure whose next is `step` has done, as its record counts them. */
export const stepsBefore = (step: ErasureStep): number => ERASURE_STEPS.indexOf(step);

/** What erases an archive: a step of the erasure, or, for one no table of the schema holds yet, the name of what will hold and erase it. */
export type ErasureReach = { readonly step: ErasureStep } | { readonly unit: 'the separate occurrences' };

export type Archive = {
    /** The archive: a table of the schema, `core.<table>`, or a store no table holds. */
    readonly archive: string;
    /** What it holds of her. */
    readonly holds: string;
    /** How her erasure finds what it holds. */
    readonly reachedBy: string;
    readonly erasedBy: ErasureReach;
    /** Its columns that hold her, for a table of the schema. */
    readonly columns?: readonly string[];
};

/** A store's columns that hold her, as ERASURE_COLUMNS classifies them: every class but a writer's id and no person's. */
const heldIn = (table: string): string[] => Object.entries(ERASURE_COLUMNS[table]!).filter(([, kind]) => kind !== 'none' && kind !== 'owner').map(([column]) => column);

export const ERASURE_INVENTORY: readonly Archive[] = [
    { archive: 'core.entity_identity', holds: 'each identity of hers: its id, its type, its commitment, the keys of her name\'s words', reachedBy: 'the ids confirmed',
        erasedBy: { step: 'registry' }, columns: ['entity_id', 'commitment', 'word_keys'] },
    { archive: 'core.entity_values', holds: 'the canonical of each of her ids, sealed, in each Space', reachedBy: 'the ids confirmed, with their identities',
        erasedBy: { step: 'registry' }, columns: ['entity_id', 'ciphertext'] },
    { archive: 'core.entity_canonicals', holds: 'the canonical of each name of hers no Space holds any more, sealed again by the masker at the purge that took its '
        + 'last value while a key of it stands in a text of the project, and the name\'s id', reachedBy: 'the ids confirmed, with their identities',
        erasedBy: { step: 'registry' }, columns: ['entity_id', 'sealed'] },
    { archive: 'core.family_tier3_dictionaries', holds: 'her ids and her forms in each write, its page\'s registry of them and her Tier 3 values, sealed',
        reachedBy: 'the writes of the rows the stores\' step rewrote, by their namespaces', erasedBy: { step: 'dictionaries' }, columns: ['ciphertext'] },
    { archive: 'core.identity_roots', holds: 'the rows of her ids, and of the classes she joined, in every generation kept',
        reachedBy: 'the ids confirmed, and the generation each class is of', erasedBy: { step: 'registry' }, columns: ['entity_id', 'root_id'] },
    { archive: 'core.identity_names', holds: 'the keys of the classes she joined, each an HMAC of what their names write, and their roots, in every generation kept',
        reachedBy: 'the ids confirmed, and the generation and the root of each class she joined', erasedBy: { step: 'registry' }, columns: ['entity_id', 'key'] },
    { archive: 'core.identity_links', holds: 'the manual links that name her', reachedBy: 'the ids confirmed', erasedBy: { step: 'registry' },
        columns: ['entity_id', 'other_id'] },
    { archive: 'core.identity_vetoes', holds: 'the vetoes that name her', reachedBy: 'the ids confirmed', erasedBy: { step: 'registry' },
        columns: ['entity_id', 'other_id'] },
    { archive: 'core.url_writings', holds: 'the writings inside a page\'s URLs that stand for one of her identities, and those of hers that stand for another\'s',
        reachedBy: 'the ids confirmed', erasedBy: { step: 'registry' }, columns: ['writing_id', 'stands_for'] },
    { archive: 'core.seen_together', holds: 'each write her identities stand in, beside the identifiers, domains, e-mails and phones of that write', reachedBy: 'the ids confirmed',
        erasedBy: { step: 'registry' }, columns: ['entity_id'] },
    { archive: 'core.audit_logs', holds: 'the audit lines of a link or a veto that names her, by its pair\'s ids', reachedBy: 'the ids confirmed',
        erasedBy: { step: 'registry' }, columns: ['target_doc_path'] },
    { archive: 'core.release_audits', holds: 'the lines of the releases that showed a model her tags, whatever became of their project', reachedBy: 'the ids confirmed',
        erasedBy: { step: 'registry' }, columns: ['tags'] },
    { archive: 'core.identity_operations', holds: 'the outcomes of the operations on the classes that name her ids, and the digest of a request naming them',
        reachedBy: 'the ids confirmed, in an outcome\'s classes and in the links it refused', erasedBy: { step: 'registry' }, columns: ['request_fingerprint', 'outcome'] },
    ...['documents', 'passages', 'table_lines', 'passage_lexicon', 'record_vectors', 'written_as_one', 'record_participants', 'record_types', 'memories'].map((table) => ({
        archive: `core.${table}`, holds: 'her tags, keys and values in the texts, the lists and the attribution, and what is derived of them',
        reachedBy: 'her tags and keys, which the masker confirmed', erasedBy: { step: 'stores' as const }, columns: heldIn(table),
    })),
    { archive: 'core.conversation_messages', holds: 'her tags, keys, lookup pairs, values and their attribution and the entries of her phrases in a thread\'s turns and answers, and in an answer\'s member; sealed, her name in a released answer and her values in its results',
        reachedBy: 'her tags and keys, which the masker confirmed, and an answer by her turn\'s values it cites or answers', erasedBy: { step: 'stores' },
        columns: ['text', 'entries', 'tags', 'erasure_keys', 'piece_keys', 'mention_lookup', 'value_subjects', 'answer', 'results', 'released'] },
    { archive: 'core.ingest_jobs', holds: 'a held page\'s masked request, its type map and what the masker sealed', reachedBy: 'her tags and keys, by any type a page spells her ids with',
        erasedBy: { step: 'stores' }, columns: ['request', 'type_map', 'sealed'] },
    ...ADMINISTERED.map((of) => ({
        archive: `core.${of.table}`, columns: of.texts.map(({ column }) => column), erasedBy: { step: 'stores' as const },
        holds: 'a name of hers in clear in a text an administrator wrote, which no masking reads: a project\'s name, a Space\'s name or description, an app\'s or a key\'s name',
        reachedBy: 'the reading of every text of the project, which hands the masker each of them',
    })),
    { archive: 'core.vocabulary_units', holds: 'the ids of her tags, the entries of the phrases of hers a text shows in clear, and the name of a type that held one',
        reachedBy: 'the rows the stores\' step rewrites, a type\'s unit renamed with its type', erasedBy: { step: 'stores' }, columns: ['ids', 'entries', 'uncounted', 'type_name'] },
    { archive: 'core.vocabulary_counts', holds: 'the counts of her ids and entries', reachedBy: 'the units the stores\' step rewrites, counted again at its commit',
        erasedBy: { step: 'stores' }, columns: ['value'] },
    { archive: 'core.person_requests', holds: 'the requests that name her, by her ids, and the digest each is found again by', reachedBy: 'the ids confirmed',
        erasedBy: { step: 'registry' }, columns: ['identity', 'other', 'asked_digest'] },
    { archive: 'core.retiring_identities', holds: 'her ids among the identities a deletion left with none of the rows it took, which its project\'s day\'s batch waits to test',
        reachedBy: 'the ids confirmed', erasedBy: { step: 'registry' }, columns: ['identity_id'] },
    { archive: 'core.person_erasures', holds: 'the record of her erasure: her identity, the ids confirmed, her account and the digest of the request naming them, her handles and the stores\' report',
        reachedBy: 'the record itself', erasedBy: { step: 'record' }, columns: ['identity', 'identities', 'account', 'request_fingerprint', 'handles', 'report'] },
    { archive: 'the BM25 statistics and the HNSW elements of a Space', holds: 'her words and her vectors, until a rebuild', reachedBy: 'the Spaces the stores\' step touched',
        erasedBy: { step: 'lexicons' } },
    { archive: 'the masker\'s sessions and caches', holds: 'the model\'s spans of a document\'s texts, in memory', reachedBy: 'the workspace',
        erasedBy: { step: 'forget' } },
    { archive: 'core.identity_judgments', holds: 'keys of prompts that hold her name, and under their seal her pairs\' scores and the provenance of their windows',
        reachedBy: 'the masker, which opens every row and names those whose pair is hers or whose windows a passage or a write she was erased from gave (identity.archives)',
        erasedBy: { step: 'registry' }, columns: ['key', 'sealed'] },
    { archive: 'core.identity_proposals', holds: 'keys of the pages that hold her name, and under their seal the pairs proposed of hers',
        reachedBy: 'the masker, which names the rows of her pages or of a pair of hers (identity.archives)', erasedBy: { step: 'registry' }, columns: ['key', 'sealed'] },
    { archive: 'core.identity_keys', holds: 'the keys of her words, her surname and her initials, sealed', reachedBy: 'her ids, whose rows the masker names (identity.archives)',
        erasedBy: { step: 'registry' }, columns: ['key', 'sealed'] },
    { archive: 'the identity steps in flight', holds: 'the clear rebuilt in memory', reachedBy: 'the mark, read at their start and held and compared at their commit',
        erasedBy: { step: 'stores' } },
    { archive: 'core.identity_generations', holds: 'sealed in each generation, the scores of her pairs, those its documents prove among them, her types, her nodes\' shapes and the pairs of names apart she is in; the SHA-256 of inputs that name her',
        reachedBy: 'the project\'s generations kept, whose state her erasure clears, publishing again the others\' types and shapes alone, no score nor pair of names apart, which the step it asks reads again', erasedBy: { step: 'registry' }, columns: ['state', 'inputs_fingerprint'] },
    { archive: 'the separate occurrences of the identity step', holds: 'ids and keys of her occurrences, never a window', reachedBy: 'the ids confirmed and the generation',
        erasedBy: { unit: 'the separate occurrences' } },
];

/** The tables of core among the archives, by name: those whose rows, their old versions and their statistics a person's erasure leaves to its upkeep. */
export const TABLES_HOLDING_HER: readonly string[] = ERASURE_INVENTORY.flatMap((a) => (a.archive.startsWith('core.') ? [a.archive.slice('core.'.length)] : []));

/**
 * The columns of every other table of the schema, and the others of those above, none of which holds a person the memories name: ids, keys,
 * namespaces, digests, words of a closed set, counts, marks, flags, instants and leases; and a subject's columns, whose erasure is her account's.
 */
export const HOLDS_NO_PERSON: { readonly [table: string]: readonly string[] } = {
    account_port: ['port_id', 'cursor', 'changes_due_at', 'counts_due_at', 'counted_at', 'lease_id', 'lease_expires_at'],
    api_keys: ['key_id', 'project_id', 'app_id', 'token_hash', 'client_key_jwk', 'client_key_thumbprint', 'space_ids', 'read_space_ids', 'operations', 'clear_policy',
        'read_clear_policy', 'held_by', 'replaces', 'replace_kind', 'lineage_id', 'idempotency_key_digest', 'request_fingerprint', 'created_at', 'expires_at',
        'revoked_at'],
    apps: ['app_id', 'project_id', 'clear_policy', 'kind', 'mcp_client_id', 'clear_approval', 'created_by', 'idempotency_key_digest', 'request_fingerprint', 'deleted_by',
        'created_at', 'requests_per_minute', 'revision', 'deleted_at'],
    audit_logs: ['project_id', 'actor_kind', 'actor_id', 'action', 'target_collection', 'before_state', 'after_state', 'id', 'occurred_at', 'expires_at'],
    authentication_barriers: ['subject', 'barred_at'],
    authentication_sessions: ['token_hash', 'subject', 'profile', 'client_key_jwk', 'client_key_thumbprint', 'previous_key_jwk', 'previous_key_thumbprint',
        'minted_key_thumbprint', 'session_use', 'audience', 'session_id', 'created_at', 'expires_at', 'revoked_at', 'previous_key_until', 'parent_session_id', 'refresh_family_id'],
    closing_grants: ['project_id', 'grant_id', 'writers', 'type_id', 'cluster_id', 'granted_by', 'idempotency_key_digest', 'request_fingerprint', 'granted_at'],
    cluster_members: ['project_id', 'cluster_id', 'subject', 'added_by', 'deleted_by', 'added_at', 'deleted_at'],
    clusters: ['project_id', 'cluster_id', 'state', 'created_by', 'creation_key_digest', 'creation_fingerprint', 'purge_failure', 'current_epoch',
        'access_rekey', 'created_at', 'deleted_at', 'purge_attempts', 'purge_available_at', 'purge_owed'],
    conversations: ['project_id', 'cluster_id', 'conversation_id', 'actor_kind', 'actor_id', 'owner_kind', 'owner_id', 'creation_key_digest', 'creation_fingerprint', 'private',
        'off_record', 'last_position', 'agent_text', 'created_at', 'generation'],
    creation_receipts: ['made', 'created_by', 'creation_key_digest'],
    deletion_audits: ['project_ref', 'actor_kind', 'actor_id', 'kind', 'id', 'project_incarnation_id', 'occurred_at', 'expires_at'],
    deletion_counters: ['project_id', 'cluster_id', 'counter'],
    // A document's change row (documentChanges.ts): ids, counts, closed words, type ids, the host's digest its document holds and instants; its
    // owner's id and publication a writer's, which her account's erasure takes, or draws at random where a member reads the row (writerChangesTaken).
    // Her erasure's rewrite turns a row `erased`.
    document_changes: ['project_id', 'cluster_id', 'document_id', 'owner_kind', 'owner_id', 'space_publication', 'version', 'stage', 'change', 'changes', 'type_ids',
        'type_ids_ever', 'source', 'speaker', 'host', 'version_at', 'replaces_document', 'replaced_ever', 'changed_at', 'ticket'],
    document_fences: ['project_id', 'cluster_id', 'source_key', 'open_versions', 'ticket'],
    document_receipts: ['project_id', 'document_id', 'version_id', 'pages', 'speaker', 'source', 'host', 'zone', 'version', 'complete'],
    enclave_wraps: ['project_id', 'cluster_id', 'scope', 'key_id', 'ciphertext', 'purpose', 'counter', 'created_at', 'updated_at'],
    end_users: ['end_user_id', 'project_id', 'app_id', 'idempotency_key_digest', 'purge_failure', 'created_at', 'deleted_at', 'purge_attempts', 'purge_available_at', 'purge_owed'],
    entity_canonicals: ['project_id', 'checked'],
    entity_identity: ['project_id', 'entity_class', 'entity_type', 'type_version', 'created_at', 'parts_only'],
    entity_values: ['project_id', 'cluster_id', 'created_at'],
    erasure_marks: ['project_id', 'mark'],
    exit_switches: ['project_id', 'family', 'clear_policy', 'release_policy'],
    family_tier3_dictionaries: ['project_id', 'ns', 'cluster_id', 'memory_id', 'piece', 'piece_count', 'created_at'],
    url_writings: ['project_id', 'ns'],
    seen_together: ['project_id', 'ns'],
    identity_generations: ['project_id', 'runtime', 'generation', 'published_at', 'erasure_mark'],
    identity_steps: ['project_id', 'last_failure', 'reading_documents', 'requested', 'served', 'available_at', 'attempts', 'lease_id', 'lease_expires_at', 'reading_ticket', 'deletion_ask',
        'deletions', 'kept_checked', 'kept_attempts', 'kept_available_at', 'kept_owed', 'retire_due_at', 'retire_attempts', 'retire_available_at'],
    identity_judgments: ['project_id'],
    identity_proposals: ['project_id'],
    identity_keys: ['project_id'],
    identity_links: ['project_id', 'class_type', 'linked_by', 'linked_at', 'input_version'],
    identity_operations: ['project_id', 'said_by', 'idempotency_key_digest', 'recorded_at'],
    identity_roots: ['project_id', 'generation'],
    identity_names: ['project_id', 'generation'],
    identity_vetoes: ['project_id', 'vetoed_by', 'vetoed_at', 'input_version', 'unmerge'],
    ingest_jobs: ['job_id', 'project_id', 'cluster_id', 'memory_id', 'actor_kind', 'actor_id', 'key_id', 'owner_kind', 'owner_id', 'idempotency_key_digest',
        'request_fingerprint', 'tier3_ns', 'state', 'outcome', 'kind', 'document_id', 'speaker', 'source', 'host', 'project_incarnation_id', 'version_order', 'receipt_ticket',
        'attempts', 'deferrals', 'busy_deferrals', 'available_at', 'waiting_since', 'waiting_on', 'lease_id', 'lease_expires_at', 'enqueued_at', 'finished_at', 'document_version', 'stage', 'erasure_mark',
        'registry_generation', 'page_number', 'replaces_document', 'replaces_version', 'replaces_because', 'administered'],
    logout_clock: ['clock_id', 'value'],
    logout_epochs: ['subject', 'epoch'],
    memory_ids: ['project_id', 'cluster_id', 'memory_id', 'owner_kind', 'owner_id', 'slot_kind', 'request_digest', 'admitted_order', 'conversation_id',
        'turn_message', 'published_from', 'published_by_kind', 'published_by_id'],
    oauth_authorizations: ['state_hash', 'client_id', 'client_name', 'redirect_uri', 'redirect_class', 'resource', 'scope', 'code_challenge', 'provider_code_verifier',
        'provider_nonce', 'subject', 'consent_token_hash', 'consent_cookie_hash', 'authorization_id', 'created_at', 'expires_at', 'returned_at', 'signed_in_at', 'decided_at',
        'logout_order'],
    oauth_codes: ['code_hash', 'subject', 'client_id', 'redirect_uri', 'redirect_class', 'resource', 'scope', 'code_challenge', 'created_at', 'expires_at', 'consumed_at',
        'refresh_family_id', 'logout_order'],
    oauth_refresh_families: ['subject', 'client_id', 'redirect_class', 'resource', 'scope', 'closed_reason', 'refresh_family_id', 'created_at', 'renewed_at', 'expires_at',
        'closed_at'],
    oauth_refresh_tokens: ['refresh_token_hash', 'refresh_family_id', 'created_at', 'consumed_at'],
    overtaken_versions: ['project_id', 'document_id', 'version_id'],
    project_admins: ['project_id', 'subject', 'granted_by', 'revoked_by', 'granted_at', 'revoked_at'],
    projects: ['project_id', 'owner_id', 'status', 'state', 'created_by', 'creation_key_digest', 'creation_fingerprint', 'purge_failure', 'incarnation_id',
        'record_extraction', 'masking_off', 'masking_version', 'created_at', 'deleted_at', 'purge_attempts', 'purge_available_at', 'purge_owed'],
    person_erasures: ['project_id', 'erasure_id', 'outcome', 'progress', 'found', 'confirmed_by', 'idempotency_key_digest', 'last_failure', 'generation', 'account_closed_at', 'account_epoch',
        'account_documents', 'step', 'confirmed_at', 'available_at', 'attempts', 'lease_id', 'lease_expires_at', 'finished_at', 'recipients'],
    person_requests: ['project_id', 'request_id', 'kind', 'owner_kind', 'owner_id', 'state', 'closed_by', 'asked_at', 'closed_at'],
    received_pages: ['project_id', 'document_id', 'page_number', 'version', 'write_version', 'write_ticket'],
    release_audits: ['project_ref', 'actor_kind', 'actor_id', 'released_to', 'destination', 'id', 'project_incarnation_id', 'occurred_at', 'expires_at'],
    retiring_identities: ['project_id', 'addition'],
    tier3_namespaces: ['project_id', 'ns', 'owner_kind', 'cluster_id', 'memory_id', 'job_id', 'masked_by', 'sources', 'generating_call', 'created_at'],
    upkeep_asks: ['kind', 'target', 'last_failure', 'asked', 'served', 'made_id', 'horizon', 'run_asked', 'run_horizon', 'available_at', 'attempts', 'lease_id',
        'lease_expires_at'],
    users: ['subject', 'created_at'],
    vocabulary_counts: ['project_id', 'kind', 'space_id', 'owner_kind', 'owner_id', 'units'],
    vocabulary_parts: ['project_id', 'kind', 'space_id', 'owner_kind', 'owner_id', 'generation'],
    vocabulary_units: ['project_id', 'document_id', 'cluster_id', 'memory_id', 'audience_space', 'audience_owner_kind', 'audience_owner_id', 'page', 'type_version',
        'audience_published'],
};
