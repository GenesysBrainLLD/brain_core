// An end user's row holds the id the kernel says an end user is: the minted form, END_USER_FORMAT
// (packages/kernel-authorization/src/memoryRead.ts), which every reader of GB-End-User holds a request to. The schema writes its CHECK
// where the DDL's emission reads its text (services/core/src/schema/emit.ts reads no module outside this directory), so the two
// expressions are held equal here, as apiKeyColumns.test.ts holds a key's.

import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { END_USER_FORMAT } from '../../../../packages/kernel-authorization/src/index.ts';
import { END_USER_ID_FORMAT, endUsers } from './end-users.ts';

test('@lesson an end user\'s id in her row is the kernel\'s END_USER_FORMAT, and the CHECK that holds it is written from the one expression', () => {
    assert.equal(END_USER_ID_FORMAT, END_USER_FORMAT.source);
    const check = getTableConfig(endUsers).checks.find((c) => c.name === 'end_users_end_user_id_format_chk');
    assert.ok(check !== undefined, 'end_users_end_user_id_format_chk');
    assert.equal(new PgDialect().sqlToQuery(check.value).sql, `end_user_id ~ '${END_USER_FORMAT.source}'`);
});
