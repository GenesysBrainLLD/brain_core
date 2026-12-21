// A conversation's row holds the id the core mints and every client holds a path's conversation to: packages/seal's MINTED_CONVERSATION_ID.
// The schema writes its CHECK where the DDL's emission reads its text (services/core/src/schema/emit.ts reads no module outside this
// directory), so the two expressions are held equal here, as endUserColumns.test.ts holds an end user's.

import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { MINTED_CONVERSATION_ID } from '../../../../packages/seal/src/formats.ts';
import { CONVERSATION_ID_FORMAT } from './columns.ts';
import { conversations } from './conversations.ts';

test('@lesson a conversation\'s id in its row is the minted form every client holds, and the CHECK that holds it is written from the one expression', () => {
    assert.equal(CONVERSATION_ID_FORMAT, MINTED_CONVERSATION_ID.source);
    const check = getTableConfig(conversations).checks.find((c) => c.name === 'conversations_conversation_id_format_chk');
    assert.ok(check !== undefined, 'conversations_conversation_id_format_chk');
    assert.equal(new PgDialect().sqlToQuery(check.value).sql, `conversation_id ~ '${MINTED_CONVERSATION_ID.source}'`);
});
