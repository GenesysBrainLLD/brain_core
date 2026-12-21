// The publication a writer stamps (spacePublicationOf): built where the rule that reads it parses
// it, so that what it builds the rule reads as covering the row it names, and what it cannot build -- an owner's id the rule's ids refuse
// -- is null, never a publication no reader reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideMemoryRead, delegatedNamespace, spacePublicationOf, type StoredMemoryReadFacts } from './index.ts';

const DIGEST = 'a'.repeat(64);
const source = { projectId: 'prj_0123456789abcdef01234567', clusterId: 'space_0123456789abcdef01234567', ownerId: 'app_0123456789abcdef01234567', memoryId: '0'.repeat(32), sourceDigest: DIGEST };

/** A live row of the source's memory, its writer's, with the publication given. */
const rowOf = (spacePublication: unknown, over: Partial<StoredMemoryReadFacts> = {}): StoredMemoryReadFacts => ({
    projectId: source.projectId, clusterId: source.clusterId, memoryId: source.memoryId, ownerKind: 'app', ownerId: source.ownerId,
    deleted: false, deletionClaimed: false, spacePublication, ...over,
});

test('what spacePublicationOf builds the read rule reads as covering the row it names: a member reads that row, published', () => {
    const publication = spacePublicationOf(source);
    assert.deepEqual(publication, { version: 1, audience: 'space', ...source });
    assert.ok(Object.isFrozen(publication));
    const scope = { projectId: source.projectId, clusterIds: [source.clusterId] };
    const member = { kind: 'subject' as const, subject: 'member' };
    assert.deepEqual(decideMemoryRead(rowOf(publication), member, scope), { readable: true, as: 'space_published' });
    // The controls: its writer's app reads it as its own, another app's key only through a read cone naming its Space, and a publication of another memory covers no other row.
    const writing = { spaceIds: [source.clusterId], readSpaceIds: [], readClear: 'forbidden' } as const;
    assert.deepEqual(decideMemoryRead(rowOf(publication), delegatedNamespace({ kind: 'app', id: source.ownerId }, writing), scope), { readable: true, as: 'own' });
    assert.deepEqual(decideMemoryRead(rowOf(publication), delegatedNamespace({ kind: 'app', id: 'app_ffffffffffffffffffffffff' }, writing), scope), { readable: false, reason: 'published_outside_the_read_spaces' });
    const throughItsCone = delegatedNamespace({ kind: 'app', id: 'app_ffffffffffffffffffffffff' }, { spaceIds: [], readSpaceIds: [source.clusterId], readClear: 'forbidden' });
    assert.deepEqual(decideMemoryRead(rowOf(publication), throughItsCone, scope), { readable: true, as: 'space_published' });
    assert.deepEqual(decideMemoryRead(rowOf(spacePublicationOf({ ...source, memoryId: '2'.repeat(32) })), member, scope), { readable: false, reason: 'publication_does_not_cover_the_row' });
});

test('null where the rule would parse none: an owner\'s id holding a \'/\', an app\'s end user\'s; an id past 1500 UTF-16 code units, or empty; a digest of another form', () => {
    const endUser = delegatedNamespace({ kind: 'app_end_user', id: `app_0123456789abcdef01234567/eu_${'e1'.repeat(12)}` }).namespace;
    assert.equal(spacePublicationOf({ ...source, ownerId: endUser.id }), null, endUser.id);
    for (const [member, value] of [['projectId', 'p'.repeat(1501)], ['clusterId', ''], ['memoryId', 'a/b'], ['ownerId', '\u{1F600}'.repeat(751)], ['sourceDigest', 'A'.repeat(64)]] as const) {
        assert.equal(spacePublicationOf({ ...source, [member]: value }), null, member);
    }
    // The controls on the edges: 1500 units, and one character the rule takes.
    assert.notEqual(spacePublicationOf({ ...source, projectId: 'p'.repeat(1500) }), null);
    assert.notEqual(spacePublicationOf({ ...source, ownerId: '\u{1F600}'.repeat(750) }), null);
    assert.notEqual(spacePublicationOf({ ...source, clusterId: 'x' }), null);
});
