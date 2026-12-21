// The identity the bench gives a mention (identity.ts), on invented rows of the real database: each identity its own before any
// publication; two tags of one class one identity, its root, at the project's newest generation; a question's reach where the search's
// words reach its class, and where its keys do. Every id is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { tier12Tag, tier3Tag } from '../../packages/gbtag/src/index.ts';
import { publishGeneration, type IdentityLink } from '../../services/core/src/repositories/identityGenerations.ts';
import { createScratchDatabase, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { identitiesOf, type Occurrence } from './identity.ts';

const PROJECT = 'prj_identitybench';
const [A, B, C] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c'];

let s: ScratchDatabase;
after(async () => { await s?.drop(); });
before(async () => {
    s = await createScratchDatabase({ client: 'product' });
    await s.sql`INSERT INTO core.users (subject) VALUES ('TEST-owner-identitybench')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, 'TEST-owner-identitybench', 'TEST identity bench')`;
    for (const id of [A, B, C]) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            VALUES (${PROJECT}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    }
});

const read = () => ({ db: s.db, projectId: PROJECT });
const at = (tag: string, question = false, index = 0): Occurrence => ({ project: PROJECT, doc: 'd', page: question ? '0' : '1', index, tag, linked: null, detected: null, question });
/** The project's next generation published, with the keys given computed for it. */
const publish = async (links: readonly IdentityLink[], keys: ReadonlyArray<{ readonly key: string; readonly entity: string }> = []) => {
    const [next] = await s.sql<Array<{ g: number }>>`SELECT (COALESCE(max(generation), 0) + 1)::int AS g FROM core.identity_generations WHERE project_id = ${PROJECT}`;
    return s.db.transaction((tx) => publishGeneration(tx, PROJECT, links, undefined, { at: next!.g, keys }));
};

test('before any publication each identity is its own, filed under its tag\'s type; a Tier 3 tag carries none', async () => {
    const got = await identitiesOf(read(), [at(tier12Tag('PERSON', A)), at(tier12Tag('PERSON', B)), at(tier3Tag('AMOUNT', A, 1)), at('no tag')]);
    assert.deepEqual(got, [{ id: A, type: 'PERSON' }, { id: B, type: 'PERSON' }, null, null]);
});

test('two tags of one class are one identity, its root, read at the newest generation', async () => {
    await publish([{ id: B, root: A }]);
    const got = await identitiesOf(read(), [at(tier12Tag('PERSON', B)), at(tier12Tag('PERSON', A)), at(tier12Tag('PERSON', C))]);
    assert.deepEqual(got, [{ id: A, type: 'PERSON' }, { id: A, type: 'PERSON' }, { id: C, type: 'PERSON' }]);
    await publish([]);
    assert.deepEqual(await identitiesOf(read(), [at(tier12Tag('PERSON', B))]), [{ id: B, type: 'PERSON' }], 'a newer generation that links nothing');
});

test('a question reaches its class where the search\'s words do: its own type, or another member\'s word', async () => {
    await publish([{ id: B, root: A }]);
    const got = await identitiesOf(read(), [
        at(tier12Tag('PERSON', B), true), at(tier12Tag('ORGANIZATION', B), true), at(tier12Tag('ORGANIZATION', C), true), at(tier12Tag('PERSON', 'ffffffffffffffff'), true),
    ]);
    assert.deepEqual(got, [
        { id: A, type: 'PERSON', reaches: [A] }, { id: A, type: 'ORGANIZATION', reaches: [A] },
        { id: C, type: 'ORGANIZATION', reaches: [] }, { id: 'ffffffffffffffff', type: 'PERSON', reaches: [] },
    ]);
});

test('@lesson a question\'s name reaches too the class the newest generation publishes each of its keys for, by its root; a key of an older one reaches none', async () => {
    // @lesson -- red with the keys unread: a surname alone, whose tag is an identity of its own, reaches no document's mention.
    const [key, old] = [`nk1_${'1'.repeat(64)}`, `nk1_${'2'.repeat(64)}`];
    await publish([], [{ key: old, entity: C }]);
    await publish([{ id: B, root: A }], [{ key, entity: B }]);
    const asked = (keys: readonly string[]): Occurrence => ({ ...at(tier12Tag('PERSON', 'ffffffffffffffff'), true), keys });
    assert.deepEqual(await identitiesOf(read(), [asked([key]), asked([old]), asked([key, old]), asked([])]), [
        { id: 'ffffffffffffffff', type: 'PERSON', reaches: [A] }, { id: 'ffffffffffffffff', type: 'PERSON', reaches: [] },
        { id: 'ffffffffffffffff', type: 'PERSON', reaches: [A] }, { id: 'ffffffffffffffff', type: 'PERSON', reaches: [] },
    ]);
});
