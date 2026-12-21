// A row's owner is a namespace, its kind and its id, as the kernel compares it (packages/kernel-authorization/src/memoryRead.ts):
// the tables production writes a namespace into, `memories` and `documents` among them, carry `owner_kind` beside `owner_id`, and
// the kinds the schema admits are the kernel's. The schema writes the list where the DDL's emission reads its text
// (services/core/src/schema/emit.ts reads no module outside this directory), so the two copies are held equal here.

import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { APP_ID_FORMAT, NAMESPACE_KINDS, delegatedNamespace } from '../../../../packages/kernel-authorization/src/index.ts';
import { REPLACES_BECAUSE, SOURCES, SPEAKERS, ZONE_LEAST, ZONE_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { APP_ID, DOCUMENT_SOURCES, DOCUMENT_SPEAKERS, DOCUMENT_ZONES, OWNER_KINDS, REPLACEMENT_REASONS, documents, memories } from './core-hierarchy.ts';

test('the kinds the schema admits are the kernel\'s namespace kinds, and an app\'s id the kernel\'s format', () => {
    assert.deepEqual([...OWNER_KINDS], [...NAMESPACE_KINDS]);
    assert.equal(`^${APP_ID}$`, APP_ID_FORMAT.source);
});

test('who a write says spoke and what it is, as the schema admits them, are the wire\'s lists, and the speaker\'s zone the wire\'s bounds', () => {
    assert.deepEqual([...DOCUMENT_SPEAKERS], [...SPEAKERS]);
    assert.deepEqual([...DOCUMENT_SOURCES], [...SOURCES]);
    assert.deepEqual([...DOCUMENT_ZONES], [ZONE_LEAST, ZONE_MOST]);
});

test('why a write replaces a memory, as the schema admits it, is the wire\'s list', () => {
    assert.deepEqual([...REPLACEMENT_REASONS], [...REPLACES_BECAUSE]);
});

test('memories and documents each hold the owner\'s kind and id, the kind held to the kinds and the id to its kind\'s format', () => {
    for (const table of [memories, documents]) {
        const config = getTableConfig(table);
        const columns = new Map(config.columns.map((c) => [c.name, c]));
        assert.equal(columns.get('owner_kind')?.notNull, true, `${config.name}.owner_kind`);
        assert.equal(columns.get('owner_id')?.notNull, true, `${config.name}.owner_id`);
        assert.ok(!columns.has('user_id'), `${config.name} has no user_id: a namespace's id is the owner's`);
        const checks = new Set(config.checks.map((c) => c.name));
        for (const name of [`${config.name}_owner_kind_chk`, `${config.name}_owner_id_format_chk`]) assert.ok(checks.has(name), name);
    }
});

test('what a key\'s first statement composes, the schema admits: an app\'s namespace and its end user\'s match the format the CHECK writes', () => {
    const app = `app_${'0'.repeat(24)}`;
    const id = new RegExp(`^${APP_ID}$`);
    const endUser = new RegExp(`^${APP_ID}/.`);
    assert.ok(id.test(delegatedNamespace({ kind: 'app', id: app }).namespace.id));
    assert.ok(endUser.test(delegatedNamespace({ kind: 'app_end_user', id: `${app}/eu_${'0'.repeat(24)}` }).namespace.id));
    assert.ok(!id.test(delegatedNamespace({ kind: 'app_end_user', id: `${app}/eu_${'0'.repeat(24)}` }).namespace.id), 'an end user\'s id is never an app\'s');
});
