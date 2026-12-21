// An API key's row holds what the kernel and the surface say a key is: the operations a key may be given are the
// kernel's (packages/kernel-authorization/src/spaceRead.ts, KEY_OPERATIONS), its id the surface's grammar
// (packages/surface/src/schemas/common.ts, KEY_ID), its Spaces at most MAX_READ_SCOPE_SPACES. The schema writes each where
// the DDL's emission reads its text (services/core/src/schema/emit.ts reads no module outside this directory), so the
// copies are held equal here, as ownerColumns.test.ts holds a namespace's.

import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { KEY_OPERATIONS, MAX_READ_SCOPE_SPACES } from '../../../../packages/kernel-authorization/src/index.ts';
import { KEY_ID as SURFACE_KEY_ID } from '../../../../packages/surface/src/schemas/common.ts';
import { API_KEY_OPERATIONS, API_KEY_SPACES_MAX, KEY_ID, apiKeys } from './identity-access.ts';

test('the operations a key\'s row admits are the kernel\'s, in its order, and its Spaces at most MAX_READ_SCOPE_SPACES', () => {
    assert.deepEqual([...API_KEY_OPERATIONS], [...KEY_OPERATIONS]);
    assert.equal(API_KEY_SPACES_MAX, MAX_READ_SCOPE_SPACES);
});

test('a key\'s id is the surface\'s grammar, and the CHECKs that hold the row are written from the constants', () => {
    assert.equal(`^${KEY_ID}$`, SURFACE_KEY_ID.source);
    const config = getTableConfig(apiKeys);
    const checks = new Map(config.checks.map((c) => [c.name, c]));
    for (const name of ['api_keys_key_id_format_chk', 'api_keys_operations_chk', 'api_keys_space_ids_chk', 'api_keys_read_space_ids_chk', 'api_keys_spaces_within_chk',
        'api_keys_read_clear_policy_chk', 'api_keys_lifetime_chk']) {
        assert.ok(checks.has(name), name);
    }
    // The two cones' bound runs after each list's own rules, which Postgres asks in their names' order: a list that is no list is refused by its rule.
    const names = config.checks.map((c) => c.name).sort();
    assert.ok(names.indexOf('api_keys_spaces_within_chk') > Math.max(names.indexOf('api_keys_space_ids_list_ck'), names.indexOf('api_keys_read_space_ids_list_ck')));
});
