// @lesson: the killers' census (killers.ts) on each write that can lower or delete a row of the logout's epoch or its clock, a
// module of a test's own, red by its own reason, beside the inserts it must not refuse: a suite apart from killerForms.test.ts, for what
// its programs cost the compiler.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { census, DECLARED, faults, HEAD, red, TREE, withModule } from './killers.ts';

// @lesson: a delete of the logout's clock's row, or its value set back, would hand an order out again to a kill after it, so that an attempt
// begun before that kill passed its epoch: each write of either table that can lower or delete a row, a module of its own, red by its own
// reason; an insert where its key holds no row, none.
test('the logout\'s epoch and its clock: each write that can lower or delete a row of either -- in SQL or by Drizzle, an update, a delete, a merge, a truncate, an upsert --, a module of its own, red; an insert where its key holds none, not; the tree as it is, green', () => {
    const epochs = 'import { logoutEpochs } from "../schema/index.ts";\n';
    const clock = 'import { logoutClock } from "../schema/index.ts";\n';
    const forms: ReadonlyArray<readonly [string, string, (at: string) => RegExp]> = [
        ['the clock deleted', 'export async function reset(db: Executor) { return db.execute(sql`DELETE FROM core.logout_clock`); }',
            (at) => new RegExp(`${at}#reset: writes the logout clock moved`)],
        ['the clock set back', 'export async function back(db: Executor) { return db.execute(sql`UPDATE core.logout_clock SET value = 1`); }',
            (at) => new RegExp(`${at}#back: writes the logout clock moved`)],
        ['the clock truncated', 'export async function emptied(db: Executor) { return db.execute(sql`TRUNCATE TABLE core.logout_clock`); }',
            (at) => new RegExp(`${at}#emptied: writes the logout clock moved`)],
        ['the clock merged', 'export async function merged(db: Executor) { return db.execute(sql`MERGE INTO core.logout_clock k USING (SELECT 1) s ON true WHEN MATCHED THEN DELETE`); }',
            (at) => new RegExp(`${at}#merged: writes the logout clock moved`)],
        ['the clock upserted back', 'export async function again(db: Executor) { return db.execute(sql`INSERT INTO core.logout_clock (clock_id, value) VALUES (true, 1) ON CONFLICT (clock_id) DO UPDATE SET value = 1`); }',
            (at) => new RegExp(`${at}#again: writes the logout clock moved`)],
        ['the clock deleted by Drizzle', `${clock}export async function reset(db: Executor) { return db.delete(logoutClock); }`,
            (at) => new RegExp(`${at}#reset: writes the logout clock moved`)],
        ['the clock set back by Drizzle', `${clock}export async function back(db: Executor) { return db.update(logoutClock).set({ value: 1 }); }`,
            (at) => new RegExp(`${at}#back: writes the logout clock moved`)],
        ['an epoch lowered', 'export async function lowered(db: Executor, s: string) { return db.execute(sql`UPDATE core.logout_epochs SET epoch = 0 WHERE subject = ${s}`); }',
            (at) => new RegExp(`${at}#lowered: writes an epoch raised`)],
        ['an epoch deleted', 'export async function erased(db: Executor, s: string) { return db.execute(sql`DELETE FROM core.logout_epochs WHERE subject = ${s}`); }',
            (at) => new RegExp(`${at}#erased: writes an epoch raised`)],
        ['the epochs truncated', 'export async function emptied(db: Executor) { return db.execute(sql`TRUNCATE core.logout_epochs`); }',
            (at) => new RegExp(`${at}#emptied: writes an epoch raised`)],
        ['an epoch upserted lower', 'export async function again(db: Executor, s: string) { return db.execute(sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${s}, 0) ON CONFLICT (subject) DO UPDATE SET epoch = 0`); }',
            (at) => new RegExp(`${at}#again: writes an epoch raised`)],
        ['an epoch lowered by Drizzle', `${epochs}export async function lowered(db: Executor) { return db.update(logoutEpochs).set({ epoch: 0 }); }`,
            (at) => new RegExp(`${at}#lowered: writes an epoch raised`)],
        ['an epoch upserted by Drizzle', `${epochs}export async function again(db: Executor, s: string) { return db.insert(logoutEpochs).values({ subject: s, epoch: 0 }).onConflictDoUpdate({ target: logoutEpochs.subject, set: { epoch: 0 } }); }`,
            (at) => new RegExp(`${at}#again: writes an epoch raised`)],
    ];
    const pathOf = (i: number) => `services/core/src/repositories/epochForm${String(i).padStart(2, '0')}.ts`;
    const changed = [...TREE, ...forms.map(([, text], i) => ({ path: pathOf(i), text: HEAD + text }))];
    const all = faults(census(changed), DECLARED, changed);
    forms.forEach(([name, , why], i) => {
        assert.match(all.filter((line) => line.includes(pathOf(i))).join('\n'), why(pathOf(i).replace(/\./g, '\\.')), name);
    });
    // Read as one, by the rule of every death's table: an insert whose value the census
    // cannot read, with no ON CONFLICT ... DO NOTHING after it, which could hide an upsert there.
    assert.deepEqual(red(withModule('services/core/src/repositories/epochFirstRow.ts', HEAD + 'export async function first(db: Executor, s: string) { return db.execute(sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${s}, 0)`); }')).map((l) => l.slice(0, 22)),
        ['writes an epoch raised'], 'an insert of a hole, no conflict clause');
    // Not a site: a row written where its key holds none, in SQL and by Drizzle, each ON CONFLICT DO NOTHING, as the admission writes its row of 0.
    for (const text of [
        'export async function first(db: Executor, s: string) { return db.execute(sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${s}, 0) ON CONFLICT DO NOTHING`); }',
        `${epochs}export async function first(db: Executor, s: string) { return db.insert(logoutEpochs).values({ subject: s, epoch: 0 }).onConflictDoNothing(); }`,
    ]) {
        assert.deepEqual(red(withModule('services/core/src/repositories/epochFirstRow.ts', HEAD + text)), [], text.slice(0, 80));
    }
    // The control in the same run: the tree as it is.
    assert.deepEqual(faults(census(TREE), DECLARED, TREE), []);
});
