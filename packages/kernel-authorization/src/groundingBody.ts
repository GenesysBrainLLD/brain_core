// The names an extracted field may not carry (isReservedFieldName): one that would collide with the narrative or a knowledge column, or
// impersonate a system field -- an identity, an index, a date, provenance -- that a row keeps in a column of its own. The schema step
// refuses a type whose field names one (services/core/src/ingest/document/schemaStep.ts, `field_reserved`).

/**
 * Names that are never knowledge, beside the knowledge columns below: the system fields' with this schema's spellings, the three
 * prototype keys, and the provenance this schema keeps in columns of its own, `contextRefId` among it. `docType` and `hasSourceDoc`
 * are not reserved: no column holds them and nothing reads them. groundingBody.test.ts pins every name.
 */
const SYSTEM_FIELD_NAMES: ReadonlySet<string> = new Set([
    'id', 'userId', 'user_id', 'ownerUid', 'clusterId', 'cluster_id', 'projectId', 'project_id', 'aboutUser',
    'schemas', 'memoryType', 'memory_type', 'sourceNode', 'source_node', 'modality', 'createdAt', 'created_at',
    'updatedAt', 'updated_at', 'happenedAt', 'happened_at', 'timestamp', 'temporal_index', 'sys_temporal_index',
    'entityAnchors', 'entity_anchors', 'mentionLookupKeysV1', 'mention_lookup_keys_v1', 'mentionLookupV1', 'mention_lookup_v1',
    'typedEntities', 'typed_entities', 'context_ref_id', 'confidenceScore', 'confidence_score', 'photoUrl', 'photo_url',
    'storagePath', 'storage_path', 'parentMemoryId', 'parent_memory_id', 'payloadEncryption',
    'epoch', 'similarity', 'metadata', 'pageMetadata', 'sourceDoc', 'pageNumber', 'maskedExpansion', 'vector', 'embedding', 'deletedAt', 'deleted_at',
    'deletedBy', 'deleted_by', 'expireAt', 'expire_at', '__proto__', 'constructor', 'prototype',
    'source', 'externalId', 'container', 'sourceUrl', 'connectorKind', 'titleBlob',
    'contextRefId',
]);

/** The narrative and the five knowledge columns: an extracted field so named is ambiguous. */
const KNOWLEDGE_COLUMN_NAMES: ReadonlySet<string> = new Set([
    'narrative', 'content', 'insightText', 'summary', 'userContext', 'keywords',
]);

/** True for a name an extracted field must not use. */
export function isReservedFieldName(key: string): boolean {
    return key.length === 0 || key.startsWith('_') || SYSTEM_FIELD_NAMES.has(key) || KNOWLEDGE_COLUMN_NAMES.has(key);
}
