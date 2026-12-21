// A project's masking profile is two columns of its row (core.projects.masking_off, masking_version): the categories a profile may switch
// off are the masker-wire's (packages/masker-wire/src/profile.ts, SWITCHABLE_CATEGORIES), which the schema's CHECK is written from; the
// list and the CHECK are held to them here.

import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { MASKED_ALWAYS, SWITCHABLE_CATEGORIES } from '../../../../packages/masker-wire/src/index.ts';
import { MASKING_SWITCHABLE, projects } from './core-hierarchy.ts';
import { profileOf } from '../repositories/maskingProfile.ts';

// @lesson -- red with the column's list written apart from the wire's (core-hierarchy.ts, MASKING_SWITCHABLE): a category the wire adds
// refused by the CHECK, or one of the floor admitted to a row.
test('@lesson the categories a masking profile may switch off are the wire\'s, in its order, none of the floor, and the CHECK is written from them, each once', () => {
    assert.deepEqual([...MASKING_SWITCHABLE], [...SWITCHABLE_CATEGORIES]);
    assert.equal(MASKING_SWITCHABLE.some((c) => (MASKED_ALWAYS as readonly string[]).includes(c)), false);
    const checks = new Map(getTableConfig(projects).checks.map((c) => [c.name, new PgDialect().sqlToQuery(c.value).sql]));
    assert.equal(checks.get('projects_masking_off_chk'), `masking_off <@ ARRAY[${SWITCHABLE_CATEGORIES.map((c) => `'${c}'`).join(',')}]::text[] AND core.all_distinct(masking_off)`);
});

// @lesson -- red with the list put in order before it is read (repositories/maskingProfile.ts, profileOf): a category that is none, or one
// named twice, dropped by the ordering and the profile read as a narrower one.
test('@lesson the profile a statement reads is put in the categories\' order once, and a list holding a category that is none, or one twice, is refused, never narrowed', () => {
    assert.deepEqual(profileOf([3, ['city', 'person']]), { version: 3, off: ['person', 'city'] }, 'the control: put in order');
    assert.deepEqual(profileOf(null), { version: 0, off: [] }, 'no project read: every category masked');
    for (const odd of [[3, ['person', 'town']], [3, ['person', 'person']], [3, ['card']], [3, [7]], [3, 'person'], [0, ['person']]]) {
        assert.throws(() => profileOf(odd), TypeError, JSON.stringify(odd));
    }
});
