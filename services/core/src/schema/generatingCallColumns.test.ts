// A derived write's generating call is named by the id the masker reads it by (packages/masker-wire, GENERATING_CALL): the copy the
// schema writes tier3_namespaces_provenance_chk from is held equal to that one here, as projectIdColumns.test.ts holds a project's id,
// since the DDL's emission reads no module outside this directory (services/core/src/schema/emit.ts); and the CHECK the DDL holds is
// written from it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { GENERATING_CALL } from '../../../../packages/masker-wire/src/index.ts';
import { GENERATING_CALL_FORMAT } from './core-hierarchy.ts';

test('the schema\'s grammar of a generating call is the one the masker reads, and the DDL\'s CHECK is written from it', () => {
    assert.equal(GENERATING_CALL_FORMAT, GENERATING_CALL.source);
    assert.equal(GENERATING_CALL.flags, '', 'no flag: the CHECK\'s regular expression reads it as JavaScript does');
    const ddl = readFileSync(join(import.meta.dirname, '..', '..', 'db', 'ddl.sql'), 'utf8');
    assert.ok(ddl.includes(`(generating_call IS NULL OR generating_call ~ '${GENERATING_CALL_FORMAT}')`));
});

test('the grammar, on its edges: a letter or a digit first, then up to 127 of letters, digits, \'.\', \'_\', \':\' and \'-\', and nothing past its end', () => {
    for (const call of ['x', '0', 'brief:doc_1', 'record.v2-3_a', `b${'r'.repeat(127)}`]) assert.match(call, GENERATING_CALL, call);
    for (const call of ['', '.brief', '-x', ':x', `b${'r'.repeat(128)}`, 'x y', 'x/y', 'x\n', '\u00e9']) {
        assert.doesNotMatch(call, GENERATING_CALL, JSON.stringify(call));
    }
});
