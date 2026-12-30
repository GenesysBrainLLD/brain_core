// An identity's tags as the rows may write it (nameTags.ts): a name's three, any other's one, the same made in a statement; and what a filter's
// text and a question's words are asked as. Every id is invented. The statement's lesson needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { asRowsWrite, askedUnderTypes, classOfType, tagsOfIdentity, tagsOfRow, tagsOfTag } from './nameTags.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

const [A, B, C, D] = ['1a', '2b', '3c', '4d'].map((byte) => byte.repeat(8)) as [string, string, string, string];
const under = (id: string) => ['PERSON', 'ORGANIZATION', 'LOCATION'].map((type) => `[${type}_${id}]`);

// @lesson -- red with a name's tag read under its own type alone, another identity's under a name's, or the tag asked not first, which a reply names.
test('@lesson a name is looked for under its three types, the one asked first; any other identity under its own; what is no one tag, as it is', () => {
    assert.deepEqual(tagsOfTag(`[LOCATION_${A}]`), [`[LOCATION_${A}]`, `[PERSON_${A}]`, `[ORGANIZATION_${A}]`]);
    for (const one of [`[EMAIL_${A}]`, `[AMOUNT_${A}_3]`, `[LOCATION_${A}] `, ` [LOCATION_${A}]`, `[LOCATION_${A}][LOCATION_${B}]`, 'a word', '']) assert.deepEqual(tagsOfTag(one), [one]);
    assert.deepEqual([tagsOfIdentity('EMAIL', A), tagsOfIdentity('ORGANIZATION', A)], [[`[EMAIL_${A}]`], [`[ORGANIZATION_${A}]`, `[PERSON_${A}]`, `[LOCATION_${A}]`]]);
    assert.deepEqual(['PERSON', 'LOCATION', 'ORGANIZATION', 'EMAIL'].map(classOfType), ['name', 'name', 'name', 'email'], 'the class the registry\'s row holds');
});

// @lesson -- red with a filter's text asked under one type (asRowsWrite), or with a text of many names asked under every mix of them, 81 texts for four.
test('@lesson a filter\'s text is asked with each of its names under every type, itself first, up to three names; past them, and with none, as it is', () => {
    assert.deepEqual([...asRowsWrite(`Card [PERSON_${A}], [EMAIL_${B}]`)].sort(), under(A).map((tag) => `Card ${tag}, [EMAIL_${B}]`).sort());
    const two = asRowsWrite(`[PERSON_${A}] | [LOCATION_${B}]`);
    assert.deepEqual([two[0], [...two].sort()], [`[PERSON_${A}] | [LOCATION_${B}]`, under(A).flatMap((a) => under(B).map((b) => `${a} | ${b}`)).sort()]);
    const four = [A, B, C, D].map((id) => `[PERSON_${id}]`).join(' ');
    assert.deepEqual([asRowsWrite(four), asRowsWrite(four.slice(0, -20)).length, asRowsWrite('9.50'), asRowsWrite(`[EMAIL_${A}]`)], [[four], 27, ['9.50'], [`[EMAIL_${A}]`]]);
});

// @lesson -- red with a question's words looked for under its own tags' types alone (askedUnderTypes), each once whatever times it writes them.
test('@lesson a question is looked for by its own words, then by its names\' tags under their other types, each once', () => {
    const question = `Did [PERSON_${A}] pay [EMAIL_${B}], [PERSON_${A}]?`;
    assert.equal(askedUnderTypes(question), `${question} [ORGANIZATION_${A}] [LOCATION_${A}]`);
    assert.equal(askedUnderTypes('Who paid?'), 'Who paid?');
});

// @lesson -- red with a statement's tags of a row (tagsOfRow) other than those formed here: a row under a type the statement leaves out is read by no index.
test('@lesson a statement forms of a registry\'s row the tags formed of its type and its id', async () => {
    for (const type of ['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'DOMAIN']) {
        const [row] = await s.db.execute<{ tags: string[] }>(sql`SELECT ${tagsOfRow(sql`e.type`, sql`e.id`)} AS "tags" FROM (SELECT ${type}::pg_catalog.text AS type, ${A}::pg_catalog.text AS id) AS e`);
        assert.deepEqual([...row!.tags].sort(), [...tagsOfIdentity(type, A)].sort(), type);
    }
});
