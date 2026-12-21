// @lesson: the killers' census (killers.ts) is red for each way a killer escapes the subject's exclusive lock, each a change of the
// tree as it is, read as a program of its own: a suite apart, for what they cost the compiler.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { census, DECLARED, faults, HEAD, red, TREE, withModule } from './killers.ts';

test('the census is red for each way a killer escapes the lock, each by its own reason; the tree as it is, green', () => {
    const store = 'services/core/src/repositories/authenticationSessions.ts';
    // A new killer, undeclared: a grant revoked by a module of its own, a key revoked by its holder in raw SQL, an owner changed.
    for (const text of [
        "export async function dropGrant(db: Executor) { return db.execute(sql`UPDATE core.project_admins SET revoked_at = now() WHERE subject = ${'x'}`); }",
        'export async function revokeTheirs(db: Executor, s: string) { return db.execute(sql`UPDATE core.api_keys SET revoked_at = now() WHERE held_by = ${s}`); }',
        'import { projects } from "../schema/index.ts";\nexport async function giveAway(db: Executor, p: string, s: string) { return db.update(projects).set({ ownerId: s }).where(eq(projects.projectId, p)); }',
        'import { authenticationBarriers } from "../schema/index.ts";\nexport async function barAgain(db: Executor, s: string) { return db.insert(authenticationBarriers).values({ subject: s, barredAt: new Date() }); }',
    ]) {
        assert.deepEqual(red(withModule('services/core/src/repositories/newKiller.ts', HEAD + text)).map((l) => l.slice(0, 6)), ['writes'], text.slice(0, 60));
    }
    // A declared killer called outside the subject's transaction: the common statement called from a route of its own.
    const outside = withModule('services/core/src/http/sideDoor.ts', HEAD + 'import { killStatement } from "../repositories/delegation.ts";\nexport async function sideDoor(db: Executor, k: KillAsked) { return killStatement(db, "s", k); }');
    assert.match(red(outside).join('\n'), /called from services\/core\/src\/http\/sideDoor\.ts#<function>/);
    // A guarded step that lost its guard: the store's kill with no #exclusive first.
    const storeText = TREE.find((m) => m.path === store)?.text ?? '';
    const unguarded = storeText.replace("this.#exclusive('kill');\n", '');
    assert.notEqual(unguarded, storeText, 'the mutation applies');
    assert.match(red(withModule(store, unguarded)).join('\n'), /killer called from .*PostgresSubjectTransaction\.kill/);
    // A grant's end, its step with no guard; and called from a route of its own.
    const unguardedEnd = storeText.replace("this.#exclusive('endGrant');\n", '');
    assert.notEqual(unguardedEnd, storeText, 'the mutation applies');
    assert.match(red(withModule(store, unguardedEnd)).join('\n'), /killer called from .*PostgresSubjectTransaction\.endGrant/);
    const besides = withModule('services/core/src/http/sideDoor.ts', HEAD + 'import { endGrantStatement } from "../repositories/people.ts";\nexport async function sideDoor(db: Executor, k: KillAsked) { return endGrantStatement(db, "s", k); }');
    assert.match(red(besides).join('\n'), /called from services\/core\/src\/http\/sideDoor\.ts#<function>/);
    // The bar's barrier with no guard.
    const unguardedBar = storeText.replace("this.#exclusive('bar');\n", '');
    assert.notEqual(unguardedBar, storeText);
    assert.match(red(withModule(store, unguardedBar)).join('\n'), /does not start with its guard/);
    // A declaration whose site went away.
    assert.match(faults(census(TREE), { ...DECLARED, 'services/core/src/repositories/gone.ts#gone': { killer: true } }, TREE).join('\n'), /no longer a site/);
    // The control: the tree as it is.
    assert.deepEqual(faults(census(TREE), DECLARED, TREE), []);
});
