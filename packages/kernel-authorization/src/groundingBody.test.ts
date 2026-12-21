// The names an extracted field may not carry (groundingBody.ts, isReservedFieldName): every reserved name asked of the predicate one by
// one, written out by hand and grouped by what it names, and the names like them that stay free.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReservedFieldName } from './groundingBody.ts';

test('an extracted field may not use a reserved name', () => {
    // @lesson -- the empty name, the narrative and the five knowledge columns are each offered,
    // so that dropping any of them from the reserved names is red here.
    for (const name of ['', 'narrative', 'content', 'insightText', 'summary', 'userContext', 'keywords',
        'userId', 'clusterId', 'metadata', 'sourceDoc', '_private', 'schemas', '__proto__']) {
        assert.equal(isReservedFieldName(name), true, JSON.stringify(name));
    }
    for (const name of ['role', 'company', 'docType', 'hasSourceDoc']) assert.equal(isReservedFieldName(name), false, name);
});

test('every reserved name is refused, one by one', () => {
    // @lesson -- a name no case offers can leave the set unnoticed, and fail-open is the
    // dangerous direction: a system name accepted would stand as a field beside the column
    // that holds it. So every name is written out by hand, grouped by what it names: a list
    // read off the implementation would pass however the set changed.
    const reserved = [
        // identity and routing, with this schema's snake_case spellings beside them
        'id', 'userId', 'user_id', 'ownerUid', 'clusterId', 'cluster_id', 'projectId', 'project_id',
        'aboutUser', 'schemas', 'memoryType', 'memory_type', 'sourceNode', 'source_node', 'modality',
        // dates and the temporal index
        'createdAt', 'created_at', 'updatedAt', 'updated_at', 'happenedAt', 'happened_at',
        'timestamp', 'temporal_index', 'sys_temporal_index',
        // masking and retrieval plumbing
        'entityAnchors', 'entity_anchors', 'mentionLookupKeysV1', 'mention_lookup_keys_v1',
        'mentionLookupV1', 'mention_lookup_v1', 'typedEntities', 'typed_entities', 'context_ref_id',
        'confidenceScore', 'confidence_score', 'maskedExpansion', 'vector', 'embedding', 'similarity',
        // provenance and storage
        'photoUrl', 'photo_url', 'storagePath', 'storage_path',
        'parentMemoryId', 'parent_memory_id', 'payloadEncryption', 'epoch', 'metadata', 'pageMetadata',
        'sourceDoc', 'pageNumber',
        // lifecycle
        'deletedAt', 'deleted_at', 'deletedBy', 'deleted_by', 'expireAt', 'expire_at',
        // the three prototype keys
        '__proto__', 'constructor', 'prototype',
        // the narrative and the five knowledge columns
        'narrative', 'content', 'insightText', 'summary', 'userContext', 'keywords',
        // a request's provenance keys, and contextRefId: no extracted fact names one
        'source', 'externalId', 'container', 'sourceUrl', 'connectorKind', 'titleBlob',
        'contextRefId',
    ];
    assert.equal(new Set(reserved).size, reserved.length, 'the list repeats a name');
    assert.equal(reserved.length, 73, 'a name was added or removed without re-declaring it here');
    for (const name of reserved) assert.equal(isReservedFieldName(name), true, JSON.stringify(name));
    // and the permission still permits: a field named like these but not one of them passes
    for (const name of ['userIds', 'project', 'created', 'proto', 'vectors', 'metadatum', 'sources', 'containerId', 'docType']) {
        assert.equal(isReservedFieldName(name), false, name);
    }
});
