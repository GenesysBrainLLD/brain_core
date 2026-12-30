// The reader's view and the cache of its summary (readerView.ts), with no database: the view is the Spaces the request's gate admits each
// candidate to alone, the read rule's parts in them and the digest of their generations; an entry kept for a view is served to that view
// alone and only at its fingerprint, the entries bounded by bytes, the least recently served out first. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vocabularyBytes } from '../../../../packages/gbtag/src/index.ts';
import { delegatedNamespace, type MemoryReader, type SpaceReadCaller } from '../../../../packages/kernel-authorization/src/index.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { CandidateSpace, ProjectReadFacts, ViewCandidates } from '../repositories/spaceReadFacts.ts';
import { viewParts } from '../repositories/readRule.ts';
import type { ViewVocabulary } from '../repositories/vocabularySummary.ts';
import { KEPT_ENTRY_BYTES, createViewVocabularyCache, fingerprintOf, readerViewOf, type ReaderView } from './readerView.ts';

const APP = `app_${'d4'.repeat(12)}`;
const project = (over: Partial<{ subjectIsOwner: boolean; subjectIsAdministrator: boolean; status: string }> = {}) =>
    ({ status: 'active', incarnationId: 'inc-1', subjectIsOwner: false, subjectIsAdministrator: false, ...over });

/**
 * A candidate Space: the subject a member or not, its row's state and rotation, none where it is gone, its three parts' generations. Its
 * facts read its row live wherever it has one, whatever its state.
 */
function candidate(spaceId: string, over: { member?: boolean; state?: string | null; rekey?: boolean; generations?: Partial<CandidateSpace['generations']> } = {}): CandidateSpace {
    const state = over.state === undefined ? 'active' : over.state;
    return {
        facts: { spaceId, subjectIsMember: over.member ?? false, live: state !== null },
        currentEpoch: state === null ? null : 0,
        generations: { space: null, published: null, unpublished: null, ...over.generations },
    };
}

const subjectFacts = (subject: string, over: Parameters<typeof project>[0] = {}): ProjectReadFacts => ({ projectId: 'prj', subject, project: project(over) });
const subject = (id: string): { readonly caller: SpaceReadCaller; readonly reader: MemoryReader } => ({ caller: { kind: 'subject', subject: id }, reader: { kind: 'subject', subject: id } });

// @lesson -- the view is the gate's, each candidate decided by decideRequestRead alone, never the request's own scope; red with every
// candidate admitted (the project as the boundary) and with the request's Spaces taken for the view.
test('@lesson the view is the Spaces the request\'s gate admits each candidate to alone: a member its own, the owner and an administrator every live one, a key its own that hold, a key of no search none', () => {
    const spaces: ViewCandidates = {
        spaces: [candidate('a', { member: true }), candidate('b'), candidate('c', { member: true, state: 'rekeying', rekey: true })],
        catalog: '7',
    };
    const of = (facts: ProjectReadFacts, who: { readonly caller: SpaceReadCaller; readonly reader: MemoryReader }, candidates: ViewCandidates = spaces) =>
        readerViewOf({ facts, candidates, ...who }).spaceIds;
    assert.deepEqual(of(subjectFacts('member'), subject('member')), ['a', 'c'], 'a member: its Spaces, a rekey and a rotation open to the request\'s gate');
    assert.deepEqual(of(subjectFacts('owner', { subjectIsOwner: true }), subject('owner')), ['a', 'b', 'c'], 'the owner: every live Space');
    assert.deepEqual(of(subjectFacts('steward', { subjectIsAdministrator: true }), subject('steward')), ['a', 'b', 'c'], 'an administrator: every live Space');
    assert.deepEqual(of(subjectFacts('member', { status: 'suspended' }), subject('member')), [], 'a project not active: none');
    const closing = { facts: subjectFacts('member', { status: 'read_only' }), candidates: spaces, ...subject('member') };
    assert.deepEqual([readerViewOf(closing).spaceIds, readerViewOf({ ...closing, callsNoModel: true }).spaceIds], [[], ['a', 'c']], 'a read-only project: the reads that call no model');
    const keyCandidates: ViewCandidates = { spaces: [candidate('a'), candidate('gone', { state: null }), candidate('r'), candidate('read-gone', { state: null })], catalog: null };
    const keyed = (operations: readonly ('search' | 'ingest')[], projectId = 'prj') => ({
        caller: { kind: 'api_key', projectId, spaceIds: ['a', 'gone'], readSpaceIds: ['r', 'read-gone'], operations } as SpaceReadCaller,
        reader: delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: ['a', 'gone'], readSpaceIds: ['r', 'read-gone'], readClear: 'forbidden' }),
    });
    const keyFacts: ProjectReadFacts = { projectId: 'prj', subject: null, project: project() };
    assert.deepEqual(of(keyFacts, keyed(['search']), keyCandidates), ['a', 'r'], 'a key: the Spaces of its two cones that hold');
    assert.deepEqual(of(keyFacts, keyed(['ingest']), keyCandidates), [], 'a key of no search: none');
    assert.deepEqual(of(keyFacts, keyed(['search'], 'another'), keyCandidates), [], 'a key of another project: none');
});

test('@lesson the view\'s parts are the read rule\'s in its Spaces, and its fingerprint moves with their generations alone: a subject the Space\'s published part and its own private one, a key its own two', () => {
    const generations = { space: '11', published: '12', unpublished: '13' };
    const candidates: ViewCandidates = { spaces: [candidate('a', { member: true, generations }), candidate('b', { generations: { space: '21', unpublished: '23' } })], catalog: '7' };
    const view = readerViewOf({ facts: subjectFacts('member'), candidates, ...subject('member') });
    assert.deepEqual(view.parts, [
        { kind: 'catalog', spaceId: '', ownerKind: '', ownerId: '' }, { kind: 'space', spaceId: 'a', ownerKind: '', ownerId: '' },
        { kind: 'unpublished', spaceId: 'a', ownerKind: 'subject', ownerId: 'member' },
    ]);
    assert.equal(view.fingerprint, fingerprintOf([
        { kind: 'catalog', spaceId: '', ownerKind: '', ownerId: '', generation: '7' }, { kind: 'space', spaceId: 'a', ownerKind: '', ownerId: '', generation: '11' },
        { kind: 'unpublished', spaceId: 'a', ownerKind: 'subject', ownerId: 'member', generation: '13' },
    ]), 'the generations of the view\'s parts, the own published one aside');
    const moved = (spaces: ViewCandidates['spaces'], catalog = '7') => readerViewOf({ facts: subjectFacts('member'), candidates: { spaces, catalog }, ...subject('member') }).fingerprint;
    assert.equal(moved([candidate('a', { member: true, generations: { ...generations, published: '99' } }), candidates.spaces[1]!]), view.fingerprint, 'its own published part, outside a subject\'s view');
    assert.equal(moved([candidates.spaces[0]!, candidate('b', { generations: { space: '98' } })]), view.fingerprint, 'a Space outside the view');
    assert.notEqual(moved([candidate('a', { member: true, generations: { ...generations, space: '97' } }), candidates.spaces[1]!]), view.fingerprint, 'the Space\'s published part');
    assert.notEqual(moved(candidates.spaces, '96'), view.fingerprint, 'the catalog');
    const key = readerViewOf({
        facts: { projectId: 'prj', subject: null, project: project() }, candidates,
        caller: { kind: 'api_key', projectId: 'prj', spaceIds: ['b'], readSpaceIds: ['a'], operations: ['search'] },
        reader: delegatedNamespace({ kind: 'app_end_user', id: `${APP}/eu_${'e1'.repeat(12)}` }, { spaceIds: ['b'], readSpaceIds: ['a'], readClear: 'forbidden' }),
    });
    const her = `${APP}/eu_${'e1'.repeat(12)}`;
    assert.deepEqual(key.parts.slice(1), [
        { kind: 'published', spaceId: 'b', ownerKind: 'app_end_user', ownerId: her }, { kind: 'unpublished', spaceId: 'b', ownerKind: 'app_end_user', ownerId: her },
    ], 'a key\'s end user, through a key writing b and reading a: her own two parts in b alone');
    // A key whose read cone names a and write cone b: every unit published in a, none of its own private ones there, and its own two in b.
    const coned = readerViewOf({
        facts: { projectId: 'prj', subject: null, project: project() }, candidates,
        caller: { kind: 'api_key', projectId: 'prj', spaceIds: ['b'], readSpaceIds: ['a'], operations: ['search'] },
        reader: delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: ['b'], readSpaceIds: ['a'], readClear: 'forbidden' }),
    });
    assert.deepEqual(coned.parts.slice(1), [
        { kind: 'space', spaceId: 'a', ownerKind: '', ownerId: '' },
        { kind: 'published', spaceId: 'b', ownerKind: 'app', ownerId: APP }, { kind: 'unpublished', spaceId: 'b', ownerKind: 'app', ownerId: APP },
    ], 'a key writing in b and reading a: the Space\'s published part in a, its own two in b');
    const both = readerViewOf({
        facts: { projectId: 'prj', subject: null, project: project() }, candidates,
        caller: { kind: 'api_key', projectId: 'prj', spaceIds: ['a', 'b'], readSpaceIds: ['a'], operations: ['search'] },
        reader: delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: ['a', 'b'], readSpaceIds: ['a'], readClear: 'forbidden' }),
    });
    assert.deepEqual(both.parts.slice(1, 3), [{ kind: 'space', spaceId: 'a', ownerKind: '', ownerId: '' }, { kind: 'unpublished', spaceId: 'a', ownerKind: 'app', ownerId: APP }],
        'a Space of both cones: its published part and the key\'s own private one');
    const neither = viewParts(delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: ['b'], readSpaceIds: ['a'], readClear: 'forbidden' }), ['a', 'b', 'c']);
    assert.deepEqual(neither.filter((p) => p.spaceId === 'c'), [], 'a Space of neither cone, where the rule reads nothing of the key\'s: no part');
    const colleague = readerViewOf({ facts: subjectFacts('colleague'), candidates: { spaces: [candidate('a', { member: true, generations }), candidates.spaces[1]!], catalog: '7' }, ...subject('colleague') });
    assert.deepEqual([colleague.spaceIds, view.spaceIds], [['a'], ['a']], 'the control: two readers of the same Spaces');
    assert.equal(new Set([view.key, colleague.key, key.key]).size, 3, 'each reader\'s view kept under a key of its own: its parts, each Space with what it reads there');
});

// @lesson -- red with the view kept under the reader's namespace and its Spaces alone: two keys of one app, one of a read cone, shared an
// entry, each reading the other's summary as its own; with the incarnation left out, an entry of a project replaced served to the new;
// and with a generation in the key, the same view kept anew at every commit that moves one of its parts.
test('@lesson the view is kept under the project, its incarnation and its parts without their generations: two keys of one app on one Space, one reading what others publish there, never share an entry; equal cones do; a key and a person do not; another incarnation does not; other generations of the same parts do, at another fingerprint', () => {
    const candidates: ViewCandidates = { spaces: [candidate('a', { member: true, generations: { space: '11', published: '12', unpublished: '13' } })], catalog: '7' };
    const keyFacts = (incarnationId = 'inc-1'): ProjectReadFacts => ({ projectId: 'prj', subject: null, project: { ...project(), incarnationId } });
    const keyed = (readSpaceIds: string[], facts = keyFacts()) => readerViewOf({
        facts, candidates, caller: { kind: 'api_key', projectId: 'prj', spaceIds: ['a'], readSpaceIds, operations: ['search'] },
        reader: delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: ['a'], readSpaceIds, readClear: 'forbidden' }),
    }).key;
    assert.notEqual(keyed(['a']), keyed([]), 'one app, the same Space, two cones');
    assert.equal(keyed(['a']), keyed(['a']), 'the same cones, one entry');
    assert.notEqual(keyed(['a']), keyed(['a'], keyFacts('inc-2')), 'another incarnation');
    const person = readerViewOf({ facts: subjectFacts('member'), candidates, ...subject('member') }).key;
    assert.ok(![keyed(['a']), keyed([])].includes(person), 'a key and a person');
    const at = (generation: string) => readerViewOf({
        facts: subjectFacts('member'), candidates: { spaces: [candidate('a', { member: true, generations: { space: generation, published: generation, unpublished: generation } })], catalog: generation },
        ...subject('member'),
    });
    assert.deepEqual([at('11').key === at('12').key, at('11').fingerprint === at('12').fingerprint], [true, false], 'the same parts at other generations: one entry, another fingerprint');
});

/** A read double: each call a summary of its own, the parts held as asked at generation `at`, counted. */
function reading(sizes: { entries?: number; keys?: number; ids?: number } = {}) {
    const calls: string[] = [];
    let at = 0;
    const read = async (_db: Executor, projectId: string, parts: ViewVocabulary['parts']): Promise<ViewVocabulary> => {
        calls.push(projectId);
        at += 1;
        const entriesOf = (length: number, words: number) => Array.from({ length }, (_, i) => `${words}${String(at).padStart(10, '0')}${String(i).padStart(10, '0')}`);
        const summary = { entries: entriesOf(sizes.entries ?? 1, 1), keys: entriesOf(sizes.keys ?? 0, 2), ids: Array.from({ length: sizes.ids ?? 0 }, (_, i) => i.toString(16).padStart(16, '0')) };
        return { parts: parts.map((p) => ({ ...p, generation: '1' })), summary, known: [] };
    };
    return { calls, read };
}

const DB = {} as Executor;
const viewOf = (key: string, fingerprint: string, projectId = 'prj'): ReaderView => ({
    projectId, key, spaceIds: [], parts: [{ kind: 'catalog', spaceId: '', ownerKind: '', ownerId: '' }], fingerprint,
});
const held = fingerprintOf([{ kind: 'catalog', spaceId: '', ownerKind: '', ownerId: '', generation: '1' }]);

// @lesson -- an entry is kept for the reader's view, never another's. Red with an entry served under another view's key, and with one
// served though the fingerprint read now is not the one kept.
test('@lesson an entry kept for a view is served to that view alone and only at the fingerprint it was read at; a fingerprint moved reads it again, another view reads its own', async () => {
    const { calls, read } = reading();
    const cache = createViewVocabularyCache({ read: read as never });
    const first = await cache.of(DB, viewOf('reader', held));
    assert.equal(await cache.of(DB, viewOf('reader', held)), first, 'kept');
    const other = await cache.of(DB, viewOf('another', held));
    assert.notEqual(other, first, 'another view reads its own');
    assert.equal(await cache.of(DB, viewOf('reader', held)), first, 'the reader\'s kept beside it');
    const moved = await cache.of(DB, viewOf('reader', 'moved'));
    assert.notEqual(moved, first, 'a fingerprint that is not the one kept: read again');
    assert.equal(calls.length, 3);
    assert.equal(await cache.of(DB, viewOf('reader', held)), moved, 'kept at the fingerprint its own read held, not the one the question came with');
    assert.equal(calls.length, 3);
});

test('@lesson the entries kept stay within their bound in bytes, the least recently served out first; a summary past the bound alone is served and never kept', async () => {
    const { calls, read } = reading({ entries: 10, keys: 7, ids: 3 });
    const one = vocabularyBytes(10, 7, 3) + Buffer.byteLength('[]') + 'view-1'.length + KEPT_ENTRY_BYTES;
    const cache = createViewVocabularyCache({ bytes: one * 2, read: read as never });
    await cache.of(DB, viewOf('view-1', held));
    await cache.of(DB, viewOf('view-2', held));
    await cache.of(DB, viewOf('view-1', held));
    assert.equal(calls.length, 2, 'both kept within the bound');
    await cache.of(DB, viewOf('view-3', held));
    await cache.of(DB, viewOf('view-1', held));
    assert.equal(calls.length, 3, 'the least recently served out, view-2: view-1 kept');
    await cache.of(DB, viewOf('view-2', held));
    assert.equal(calls.length, 4, 'view-2 read again');
    const large = createViewVocabularyCache({ bytes: one - 1, read: read as never });
    await large.of(DB, viewOf('view-1', held));
    await large.of(DB, viewOf('view-1', held));
    assert.equal(calls.length, 6, 'past the bound alone: served, never kept');
});
