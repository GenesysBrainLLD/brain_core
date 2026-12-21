// A project's id is the authority's grammar: the copy the schema writes projects_project_id_format from is the one the core's minting,
// the masker's mint and the surface read (packages/masker-wire, PROJECT_ID). The DDL's emission reads no module outside this directory
// (services/core/src/schema/emit.ts), so the two copies are held equal here, as ownerColumns.test.ts holds the owner's kinds; and the
// CHECK the DDL holds is written from this one.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { PROJECT_ID } from '../../../../packages/masker-wire/src/index.ts';
import { PARAMETERS } from '../../../../packages/surface/src/index.ts';
import { PROJECT_ID_FORMAT } from './core-hierarchy.ts';

test('the schema\'s grammar of a project\'s id is the one the core mints in and the surface reads, and the DDL\'s CHECK is written from it', () => {
    assert.equal(PROJECT_ID_FORMAT, PROJECT_ID.source);
    assert.equal(PROJECT_ID.flags, '', 'no flag: the CHECK\'s regular expression reads it as JavaScript does');
    const ddl = readFileSync(join(import.meta.dirname, '..', '..', 'db', 'ddl.sql'), 'utf8');
    assert.ok(ddl.includes(`CONSTRAINT "projects_project_id_format" CHECK (project_id ~ '${PROJECT_ID_FORMAT}')`));
    // The path's ProjectId reads it too: a project outside it names none that can be, and is refused before any statement.
    assert.equal(PARAMETERS.ProjectId.schema.safeParse('_prj').success, false);
    assert.equal(PARAMETERS.ProjectId.schema.safeParse('prj_0123456789abcdef01234567').success, true);
});

test('the grammar, on its edges: a letter or a digit first, then up to 114 of letters, digits, \'_\' and \'-\', and nothing past its end', () => {
    for (const id of ['x', '0', 'P', `p${'r'.repeat(114)}`, 'prj_0123456789abcdef01234567', 'a-b_c']) assert.match(id, PROJECT_ID, id);
    for (const id of ['', '_x', '-x', `p${'r'.repeat(115)}`, 'x.y', 'x y', 'x/y', 'x\n', 'é']) assert.doesNotMatch(id, PROJECT_ID, JSON.stringify(id));
});
