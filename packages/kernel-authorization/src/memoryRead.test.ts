// decideMemoryRead: the Spaces where each reader reads what others publish, one test per refusal, every condition of a
// publication, and the order that names a refusal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    MEMORY_READ_REFUSALS, NAMESPACE_KINDS, clearsPublished, decideMemoryRead, delegatedNamespace, ownSpacesOf, ownedBy, publishedSpacesOf, readInClear,
    readerNamespace, type MemoryReader, type MemoryReadRefusal, type MemoryReadScope, type StoredMemoryReadFacts,
} from './memoryRead.ts';

const MEMORY = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);
const scope = { projectId: 'prj', clusterIds: ['space-1', 'space-2'] };
const APP = `app_${'1'.repeat(24)}`;
const OTHER_APP = `app_${'2'.repeat(24)}`;
const owner: MemoryReader = { kind: 'subject', subject: 'subject-a' };
const member: MemoryReader = { kind: 'subject', subject: 'subject-b' };
/** An end user's id, of the form the server mints (END_USER_FORMAT). */
const EU = `eu_${'e1'.repeat(12)}`;
/** The app's key of no read cone, whose write cone is the read's Spaces. */
const delegate: MemoryReader = delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: ['space-1', 'space-2'], readSpaceIds: [], readClear: 'forbidden' });
/** The app's key whose read cone names `readSpaceIds`, writing in `spaceIds`: by default a Space no read here names. */
const coned = (readSpaceIds: string[], spaceIds: string[] = ['space-3']): MemoryReader =>
    delegatedNamespace({ kind: 'app', id: APP }, { spaceIds, readSpaceIds, readClear: 'forbidden' });
/** The reader of an app's end user, as a key's first statement composes her namespace from the app's id and her row, through a key's cones: by default one writing in the read's Spaces. */
const endUserOf = (app: string, endUser: string, readSpaceIds: string[] = [], spaceIds: string[] = ['space-1', 'space-2']): MemoryReader =>
    delegatedNamespace({ kind: 'app_end_user', id: `${app}/${endUser}` }, { spaceIds, readSpaceIds, readClear: 'forbidden' });

/** A live private row of subject-a in space-1. Each test changes what it is about. */
const row = (patch: Partial<StoredMemoryReadFacts> = {}): StoredMemoryReadFacts => ({
    projectId: 'prj', clusterId: 'space-1', memoryId: MEMORY, ownerKind: 'subject', ownerId: 'subject-a',
    deleted: false, deletionClaimed: false, spacePublication: null, ...patch,
});
/** The publication of subject-a's memory MEMORY to space-1: what spacePublicationOf stamps on its row. */
const publication = (patch: Record<string, unknown> = {}) => ({
    version: 1, audience: 'space', projectId: 'prj', clusterId: 'space-1', ownerId: 'subject-a', memoryId: MEMORY,
    sourceDigest: 'c'.repeat(64), ...patch,
});
const refused = (reason: MemoryReadRefusal) => ({ readable: false, reason });

// The reader carries a kind and one name, and nothing a token could fill. Checked by the type
// checker (gate 12), member by member: the check distributes over the union, so a kind added with
// a payload, a second member of a kind with an index signature under which a claim could ride, or
// a property added to either member, makes one member false and the line below stop compiling.
type Exactly<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type MemberIsPinned<M> = M extends { readonly kind: 'subject' } ? Exactly<keyof M, 'kind' | 'subject'>
    : M extends { readonly kind: 'delegated_namespace' } ? Exactly<keyof M, 'kind' | 'namespace' | 'spaceIds' | 'readSpaceIds' | 'readClear'>
        : false;
const everyReaderIsAKindAndAName: [MemberIsPinned<MemoryReader>] extends [true] ? true : false = true;

test('the reader is a kind and a name, a key\'s with its two cones off its row, and nothing a token could fill', () => {
    assert.equal(everyReaderIsAKindAndAName, true);
});

test('R, the Spaces where a reader reads what others publish: a subject every Space of the read, a key\'s app those of its read cone in the read\'s order, an end user\'s request none whatever the cone', () => {
    const read = ['space-1', 'space-2', 'space-3'];
    assert.deepEqual(publishedSpacesOf(owner, read), read);
    assert.deepEqual(publishedSpacesOf(delegate, read), [], 'a key given no read cone');
    assert.deepEqual(publishedSpacesOf(coned(['space-3', 'space-1']), read), ['space-1', 'space-3'], 'a cone inside the read, in the read\'s order');
    assert.deepEqual(publishedSpacesOf(coned(['space-2', 'space-9']), read), ['space-2'], 'a cone across it');
    assert.deepEqual(publishedSpacesOf(coned(['space-9']), read), [], 'a cone outside it');
    assert.deepEqual(publishedSpacesOf(endUserOf(APP, EU, ['space-1', 'space-2']), read), [], 'an end user\'s request through a key with a read cone');
    assert.deepEqual(readerNamespace(owner), { kind: 'subject', id: 'subject-a' });
    assert.deepEqual(readerNamespace(delegate), { kind: 'app', id: APP });
    assert.deepEqual(readerNamespace(coned(['space-1'])), { kind: 'app', id: APP }, 'a cone is no namespace');
});

test('W, the Spaces where a reader reads its own rows: a subject every Space of the read, a key those of its write cone in the read\'s order, for its app and for an end user\'s request alike', () => {
    const read = ['space-1', 'space-2', 'space-3'];
    assert.deepEqual(ownSpacesOf(owner, read), read);
    assert.deepEqual(ownSpacesOf(delegate, read), ['space-1', 'space-2'], 'a key of no read cone: its write cone');
    assert.deepEqual(ownSpacesOf(coned(['space-1'], ['space-3', 'space-2']), read), ['space-2', 'space-3'], 'a write cone inside the read, in the read\'s order');
    assert.deepEqual(ownSpacesOf(coned(['space-1'], ['space-9']), read), [], 'a write cone outside it: the read is its read cone\'s alone');
    assert.deepEqual(ownSpacesOf(endUserOf(APP, EU, ['space-1'], ['space-2']), read), ['space-2'], 'an end user\'s request through a key of two cones: its write cone');
    assert.deepEqual(ownSpacesOf(delegatedNamespace({ kind: 'app', id: APP }), read), [], 'a reader made for its namespace alone reads none of its app\'s');
    assert.deepEqual(ownSpacesOf(delegatedNamespace({ kind: 'app_end_user', id: `${APP}/${EU}` }), read), [], 'nor of an end user\'s');
});

test('a live own row in a Space where its reader reads its own rows is readable as own, whoever reads it and whatever its publication', () => {
    const own: Array<[MemoryReader, Partial<StoredMemoryReadFacts>]> = [
        [owner, {}],
        [delegate, { ownerKind: 'app', ownerId: APP }],
        [coned(['space-1'], ['space-1']), { ownerKind: 'app', ownerId: APP }],
        [endUserOf(APP, EU), { ownerKind: 'app_end_user', ownerId: `${APP}/${EU}` }],
        [endUserOf(APP, EU, ['space-1']), { ownerKind: 'app_end_user', ownerId: `${APP}/${EU}` }],
    ];
    for (const [reader, ownRow] of own) {
        assert.deepEqual(decideMemoryRead(row(ownRow), reader, scope), { readable: true, as: 'own' });
        assert.deepEqual(decideMemoryRead(row({ ...ownRow, spacePublication: publication() }), reader, scope), { readable: true, as: 'own' });
        assert.deepEqual(decideMemoryRead(row({ ...ownRow, spacePublication: { junk: true } }), reader, scope), { readable: true, as: 'own' },
            'an own row is read as own: its publication is never consulted');
    }
});

// @lesson -- red with a key reading its own rows in every Space of the read (readsOwnIn), its app's or an end user's through it: another
// key's private row of the app, or her private row, read in a Space of the key's read cone alone.
test('@lesson a key\'s own rows in its two cones: in its write cone its app\'s rows are its own, published or not; in a Space of its read cone alone its app\'s private row is refused and its published row read as published; a Space of both cones reads them as its own; an end user\'s request reads her rows in the key\'s write cone alone', () => {
    const app = { ownerKind: 'app', ownerId: APP } as const;
    const across = coned(['space-2'], ['space-1']);
    assert.deepEqual(decideMemoryRead(row(app), across, scope), { readable: true, as: 'own' }, 'its private row in its write cone');
    assert.deepEqual(decideMemoryRead(row({ ...app, clusterId: 'space-2' }), across, scope), refused('private_outside_the_write_spaces'),
        'another key of the app wrote a private row in the Space it only reads');
    const published = row({ ...app, clusterId: 'space-2', spacePublication: publication({ clusterId: 'space-2', ownerId: APP }) });
    assert.deepEqual(decideMemoryRead(published, across, scope), { readable: true, as: 'space_published' }, 'and published it there');
    assert.ok(!readInClear({ readable: true, as: 'space_published' }, across), 'read at the read cone\'s level');
    const both = coned(['space-2'], ['space-1', 'space-2']);
    assert.deepEqual(decideMemoryRead(row({ ...app, clusterId: 'space-2' }), both, scope), { readable: true, as: 'own' }, 'a Space of both cones');
    assert.deepEqual(decideMemoryRead(published, both, scope), { readable: true, as: 'own' }, 'its published row there, its own');
    const hers = { ownerKind: 'app_end_user', ownerId: `${APP}/${EU}` } as const;
    const herRequest = endUserOf(APP, EU, ['space-2'], ['space-1']);
    assert.deepEqual(decideMemoryRead(row(hers), herRequest, scope), { readable: true, as: 'own' }, 'an end user\'s request reads her row in the key\'s write cone');
    assert.deepEqual(decideMemoryRead(row({ ...hers, clusterId: 'space-2' }), herRequest, scope), refused('private_outside_the_write_spaces'),
        'and not in a Space of its read cone alone');
    assert.deepEqual(decideMemoryRead(row({ ...app, clusterId: 'space-2' }), herRequest, scope), refused('private_to_another_namespace'), 'nor a row of the app');
});

// @lesson -- red with R built again for every row the kernel decides (decideMemoryRead): a read of 50 Spaces asking a key's read cone 50
// times a published row, where it asks of the row's own Space once.
test('@lesson the kernel asks a key\'s read cone of a published row\'s own Space once, whatever the Spaces of the read', () => {
    const spaces = Array.from({ length: 50 }, (_, n) => `space-${n}`);
    let asked = 0;
    const counted = new Proxy([...spaces], { get: (cone, key, receiver) => (key === 'includes' ? (spaceId: string) => { asked += 1; return cone.includes(spaceId); } : Reflect.get(cone, key, receiver)) });
    const reader: MemoryReader = { kind: 'delegated_namespace', namespace: { kind: 'app', id: APP }, spaceIds: [], readSpaceIds: counted, readClear: 'forbidden' };
    for (let n = 0; n < 100; n += 1) {
        const clusterId = spaces[n % 50]!;
        const stored = row({ memoryId: `${n}`.padStart(32, '0'), clusterId, spacePublication: publication({ clusterId, memoryId: `${n}`.padStart(32, '0') }) });
        assert.deepEqual(decideMemoryRead(stored, reader, { projectId: 'prj', clusterIds: spaces }), { readable: true, as: 'space_published' });
    }
    assert.equal(asked, 100);
});

// @lesson -- red with a key's read cone in clear whatever its level, with an empty cone held back, and with an end user's request held back.
test('@lesson the clear\'s twin: a reader\'s own rows are the clear\'s always; others\' published rows too for a subject, an end user\'s request, a key of no read cone or one given on_request, never for a key whose read cone is given forbidden', () => {
    const own = { readable: true, as: 'own' } as const;
    const published = { readable: true, as: 'space_published' } as const;
    const inClear = (reader: MemoryReader) => [clearsPublished(reader), readInClear(own, reader), readInClear(published, reader)];
    assert.deepEqual(inClear(owner), [true, true, true], 'a subject');
    assert.deepEqual(inClear(delegate), [true, true, true], 'a key of no read cone');
    assert.deepEqual(inClear(coned(['space-1'])), [false, true, false], 'a key whose read cone is given forbidden');
    assert.deepEqual(inClear(delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: ['space-3'], readSpaceIds: ['space-1'], readClear: 'on_request' })), [true, true, true], 'given on_request');
    assert.deepEqual(inClear(endUserOf(APP, EU, ['space-1'])), [true, true, true], 'an end user\'s request, which reads no published row');
    // The row the cone reads is read, and held: the read and its clear are two answers.
    const read = decideMemoryRead(row({ spacePublication: publication() }), coned(['space-1']), scope);
    assert.ok(read.readable && !readInClear(read, coned(['space-1'])));
});

test('a namespace is its kind and its id, both: an app\'s is never a subject\'s nor another app\'s, an end user\'s never its app\'s, whatever the text', () => {
    assert.deepEqual([...NAMESPACE_KINDS], ['subject', 'app', 'app_end_user']);
    // The namespaces this test holds apart, as the readers that own each, by its kind and its id.
    const readers: Array<[string, MemoryReader, Pick<StoredMemoryReadFacts, 'ownerKind' | 'ownerId'>]> = [
        ['the app', delegate, { ownerKind: 'app', ownerId: APP }],
        ['another app', delegatedNamespace({ kind: 'app', id: OTHER_APP }, { spaceIds: ['space-1'], readSpaceIds: [], readClear: 'forbidden' }), { ownerKind: 'app', ownerId: OTHER_APP }],
        ['the app\'s end user', endUserOf(APP, EU), { ownerKind: 'app_end_user', ownerId: `${APP}/${EU}` }],
        ['another app\'s end user of the same id', endUserOf(OTHER_APP, EU), { ownerKind: 'app_end_user', ownerId: `${OTHER_APP}/${EU}` }],
        // A subject is the provider's string: one spelled as the app's id, and one as an end user's composed id.
        ['a subject spelled as the app\'s id', { kind: 'subject', subject: APP }, { ownerKind: 'subject', ownerId: APP }],
        ['a subject spelled as an end user\'s id', { kind: 'subject', subject: `${APP}/u` }, { ownerKind: 'subject', ownerId: `${APP}/u` }],
    ];
    for (const [readerName, reader, ownRow] of readers) {
        for (const [rowName, , rowOwner] of readers) {
            const decision = decideMemoryRead(row(rowOwner), reader, scope);
            const expected = readerName === rowName ? { readable: true, as: 'own' } : refused('private_to_another_namespace');
            assert.deepEqual(decision, expected, `${readerName} reading ${rowName}'s private row`);
            assert.equal(ownedBy(rowOwner, readerNamespace(reader)), readerName === rowName, `${readerName} owning ${rowName}'s row`);
        }
        assert.deepEqual(decideMemoryRead(row(ownRow), reader, scope), { readable: true, as: 'own' }, readerName);
    }
});

test('delegatedNamespace makes the reader of the namespace a key\'s first statement composed, an app\'s or its end user\'s, with the key\'s two cones, none where it is given none; an app\'s id outside its format is a fault of its caller', () => {
    assert.deepEqual(delegate, { kind: 'delegated_namespace', namespace: { kind: 'app', id: APP }, spaceIds: ['space-1', 'space-2'], readSpaceIds: [], readClear: 'forbidden' });
    assert.deepEqual(endUserOf(APP, EU), { kind: 'delegated_namespace', namespace: { kind: 'app_end_user', id: `${APP}/${EU}` }, spaceIds: ['space-1', 'space-2'], readSpaceIds: [], readClear: 'forbidden' });
    assert.deepEqual(delegatedNamespace({ kind: 'app', id: APP }), { kind: 'delegated_namespace', namespace: { kind: 'app', id: APP }, spaceIds: [], readSpaceIds: [], readClear: 'forbidden' });
    const given = ['space-2', 'space-1'];
    const writes = ['space-3', 'space-4'];
    const read = coned(given, writes) as Extract<MemoryReader, { kind: 'delegated_namespace' }>;
    given.push('space-3');
    writes.push('space-5');
    assert.deepEqual([read.spaceIds, read.readSpaceIds], [['space-3', 'space-4'], ['space-2', 'space-1']], 'the cones are copied, in their order');
    assert.ok(Object.isFrozen(delegate) && Object.isFrozen((delegate as Extract<MemoryReader, { kind: 'delegated_namespace' }>).namespace));
    assert.ok(Object.isFrozen(read.spaceIds) && Object.isFrozen(read.readSpaceIds));
    for (const appId of ['', 'subject-a', `app_${'1'.repeat(23)}`, `app_${'1'.repeat(25)}`, `app_${'A'.repeat(24)}`, `app_${'1'.repeat(24)}/u`, ` ${APP}`]) {
        assert.throws(() => delegatedNamespace({ kind: 'app', id: appId }), TypeError, JSON.stringify(appId));
    }
});

test('a row published to its Space is readable by another verified subject, as space_published', () => {
    assert.deepEqual(decideMemoryRead(row({ spacePublication: publication() }), member, scope), { readable: true, as: 'space_published' });
    // Its Space is whichever of the read's Spaces holds it.
    const elsewhere = row({ clusterId: 'space-2', spacePublication: publication({ clusterId: 'space-2' }) });
    assert.deepEqual(decideMemoryRead(elsewhere, member, scope), { readable: true, as: 'space_published' });
});

test('refusal: no_reader_namespace -- an empty namespace reads nothing, not even rows that carry it', () => {
    for (const reader of [{ kind: 'subject', subject: '' } as const, { kind: 'delegated_namespace', namespace: { kind: 'app', id: '' }, spaceIds: [], readSpaceIds: [], readClear: 'forbidden' } as const]) {
        assert.deepEqual(decideMemoryRead(row({ ownerId: '' }), reader, scope), refused('no_reader_namespace'));
        // Nor another owner's row a publication covers: the reader is refused, not the row.
        assert.deepEqual(decideMemoryRead(row({ spacePublication: publication() }), reader, scope), refused('no_reader_namespace'));
    }
});

test('refusal: memory_deleted -- a tombstone or a deletion claim, the reader own or not', () => {
    for (const patch of [{ deleted: true }, { deletionClaimed: true }, { deleted: true, deletionClaimed: true }]) {
        assert.deepEqual(decideMemoryRead(row(patch), owner, scope), refused('memory_deleted'));
        assert.deepEqual(decideMemoryRead(row({ ...patch, spacePublication: publication() }), member, scope), refused('memory_deleted'));
    }
});

test('refusal: outside_the_read_scope -- another project, or a Space the read does not cover', () => {
    assert.deepEqual(decideMemoryRead(row({ projectId: 'other' }), owner, scope), refused('outside_the_read_scope'));
    assert.deepEqual(decideMemoryRead(row({ clusterId: 'space-3' }), owner, scope), refused('outside_the_read_scope'));
    assert.deepEqual(decideMemoryRead(row(), owner, { projectId: 'prj', clusterIds: [] }), refused('outside_the_read_scope'));
    // A publication does not widen the scope: it publishes to its own Space, which the read must cover.
    const published = row({ clusterId: 'space-3', spacePublication: publication({ clusterId: 'space-3' }) });
    assert.deepEqual(decideMemoryRead(published, member, scope), refused('outside_the_read_scope'));
});

test('refusal: private_to_another_namespace -- another namespace\'s row without a publication', () => {
    assert.deepEqual(decideMemoryRead(row(), member, scope), refused('private_to_another_namespace'));
    assert.deepEqual(decideMemoryRead(row(), delegate, scope), refused('private_to_another_namespace'));
    assert.deepEqual(decideMemoryRead(row({ spacePublication: undefined }), member, scope), refused('private_to_another_namespace'));
});

test('refusal: published_outside_the_read_spaces -- a key reads others\' published rows in the Spaces of its read cone alone, an end user\'s request in none', () => {
    const published = row({ spacePublication: publication() });
    assert.deepEqual(decideMemoryRead(published, delegate, scope), refused('published_outside_the_read_spaces'), 'a key given no read cone');
    assert.deepEqual(decideMemoryRead(published, coned(['space-2']), scope), refused('published_outside_the_read_spaces'), 'a cone of another Space of the read');
    assert.deepEqual(decideMemoryRead(published, coned(['space-1']), scope), { readable: true, as: 'space_published' }, 'a cone of the row\'s Space');
    assert.deepEqual(decideMemoryRead(published, endUserOf(APP, EU, ['space-1']), scope), refused('published_outside_the_read_spaces'), 'an end user\'s request');
    // Another app's publication reaches a key whose cone names its Space, as a person's does.
    const theirs = row({ ownerKind: 'app', ownerId: OTHER_APP, spacePublication: publication({ ownerId: OTHER_APP }) });
    assert.deepEqual(decideMemoryRead(theirs, coned(['space-1']), scope), { readable: true, as: 'space_published' });
    // A cone widens no read: a Space the read does not cover stays outside it, the cone's or not.
    const beyond = row({ clusterId: 'space-3', spacePublication: publication({ clusterId: 'space-3' }) });
    assert.deepEqual(decideMemoryRead(beyond, coned(['space-3']), scope), refused('outside_the_read_scope'));
    // A private row stays private in a Space of the cone, named so before the cone is asked.
    assert.deepEqual(decideMemoryRead(row(), coned(['space-1']), scope), refused('private_to_another_namespace'));
    assert.deepEqual(decideMemoryRead(row({ ownerKind: 'app', ownerId: OTHER_APP }), coned(['space-1']), scope), refused('private_to_another_namespace'));
});

test('refusal: publication_does_not_cover_the_row -- each binding of the publication to the row', () => {
    const cases: Array<[string, Partial<StoredMemoryReadFacts>, Record<string, unknown>]> = [
        ['another project', {}, { projectId: 'other' }],
        ['another Space', {}, { clusterId: 'space-2' }],
        ['another owner', {}, { ownerId: 'subject-c' }],
        ['another memory', {}, { memoryId: OTHER }],
    ];
    for (const [name, patch, publicationPatch] of cases) {
        assert.deepEqual(decideMemoryRead(row({ ...patch, spacePublication: publication(publicationPatch) }), member, scope),
            refused('publication_does_not_cover_the_row'), name);
    }
});

test('refusal: publication_does_not_cover_the_row -- a publication that does not parse, field by field', () => {
    const withoutVersion = publication();
    delete (withoutVersion as Record<string, unknown>).version;
    const cases: Array<[string, unknown]> = [
        ['version 2', publication({ version: 2 })],
        ['version 1.5', publication({ version: 1.5 })],
        ['version 0.5', publication({ version: 0.5 })],
        ['version the next double after 1', publication({ version: 1.0000000000000002 })],
        ['version "1"', publication({ version: '1' })],
        ['no version', withoutVersion],
        ['audience private', publication({ audience: 'private' })],
        ['an extra key', publication({ index: 'v1' })],
        ['a source digest in upper case', publication({ sourceDigest: 'C'.repeat(64) })],
        ['a source digest of 63', publication({ sourceDigest: 'c'.repeat(63) })],
        ['a source digest of 65', publication({ sourceDigest: 'c'.repeat(65) })],
        ['an array', [publication()]],
        ['a string', JSON.stringify(publication())],
        ['JSON null is no publication', null],
    ];
    for (const [name, value] of cases) {
        const decision = decideMemoryRead(row({ spacePublication: value }), member, scope);
        assert.equal(decision.readable, false, name);
    }
});

test('an id the publication\'s schema refuses refuses the publication, whichever of the four it is: empty, a slash, or past 1500 UTF-16 code units', () => {
    // 1500 code units is the bound; an astral character is two of them, as zod's v3 form counts.
    const atBound = 'x'.repeat(1498) + '\u{1F600}';
    const pastBound = 'x'.repeat(1499) + '\u{1F600}';
    assert.equal(atBound.length, 1500);
    // Each id is the row's own, the publication names it, and the read covers it: only the id rule is left to refuse.
    const named = (id: string): Array<[string, StoredMemoryReadFacts, MemoryReadScope]> => [
        ['project', row({ projectId: id, spacePublication: publication({ projectId: id }) }), { ...scope, projectId: id }],
        ['Space', row({ clusterId: id, spacePublication: publication({ clusterId: id }) }), { ...scope, clusterIds: [id] }],
        ['owner', row({ ownerId: id, spacePublication: publication({ ownerId: id }) }), scope],
        ['memory', row({ memoryId: id, spacePublication: publication({ memoryId: id }) }), scope],
    ];
    for (const [which, stored, readScope] of named(atBound)) {
        assert.deepEqual(decideMemoryRead(stored, member, readScope), { readable: true, as: 'space_published' }, which);
    }
    for (const id of ['', 'a/b', pastBound]) {
        for (const [which, stored, readScope] of named(id)) {
            assert.deepEqual(decideMemoryRead(stored, member, readScope), refused('publication_does_not_cover_the_row'),
                `${which} ${JSON.stringify(id.slice(0, 8))}`);
        }
    }
});

test('an id written as a JSON number or literal is not the id, even where its text would be', () => {
    // Each row's own id is the text of the literal its publication carries: only the schema's string type is left to refuse it.
    const cases: Array<[string, StoredMemoryReadFacts, MemoryReadScope]> = [
        ['project', row({ projectId: '7', spacePublication: publication({ projectId: 7 }) }), { ...scope, projectId: '7' }],
        ['Space', row({ clusterId: 'true', spacePublication: publication({ clusterId: true }) }), { ...scope, clusterIds: ['true'] }],
        ['owner', row({ ownerId: '42', spacePublication: publication({ ownerId: 42 }) }), scope],
        ['memory', row({ memoryId: '9', spacePublication: publication({ memoryId: 9 }) }), scope],
    ];
    for (const [which, stored, readScope] of cases) {
        assert.deepEqual(decideMemoryRead(stored, member, readScope), refused('publication_does_not_cover_the_row'), which);
    }
});

test('the refusals follow one order, the deletion before the read\'s scope before the owner; the order names the reason, never the answer', () => {
    // Deleted before out of scope, out of scope before ownership.
    assert.deepEqual(decideMemoryRead(row({ deleted: true, projectId: 'other' }), member, scope), refused('memory_deleted'));
    assert.deepEqual(decideMemoryRead(row({ clusterId: 'space-3' }), member, scope), refused('outside_the_read_scope'));
    // Every refusal in the closed set is reachable.
    const seen = new Set<string>();
    const probes: Array<[StoredMemoryReadFacts, MemoryReader]> = [
        [row({ ownerId: '' }), { kind: 'subject', subject: '' }],
        [row({ deleted: true }), owner],
        [row({ projectId: 'other' }), owner],
        [row(), member],
        [row({ ownerKind: 'app', ownerId: APP }), coned(['space-1'])],
        [row({ spacePublication: publication() }), delegate],
        [row({ spacePublication: publication({ version: 2 }) }), member],
    ];
    for (const [stored, reader] of probes) {
        const decision = decideMemoryRead(stored, reader, scope);
        if (!decision.readable) seen.add(decision.reason);
    }
    assert.deepEqual([...seen].sort(), [...MEMORY_READ_REFUSALS].sort());
});
