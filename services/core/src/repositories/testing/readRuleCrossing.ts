// The rows the read rule's evaluations are held to the kernel on, and who reads them: where a row is stored and how its ids are
// spelled, who wrote it, whether it is tombstoned, the publication it carries; the readers -- keys among them whose two cones lie
// inside, across and outside the scopes, a Space in both, and an end user's request through one --, and the scopes they read in. Every
// store's read (storeReadRule.test.ts and the suites its head names) crosses the same conditions, so that a condition added here is
// crossed by every read of the rule.

import { delegatedNamespace, type MemoryReader, type MemoryReadScope } from '../../../../../packages/kernel-authorization/src/index.ts';

/** 1500 UTF-16 code units, the bound of a publication's id, and one past it: an astral character counts two. */
const LONG_AT_BOUND = 'x'.repeat(1498) + '\u{1F600}';
const LONG_PAST_BOUND = 'x'.repeat(1499) + '\u{1F600}';
const LONG_SPACE = 's'.repeat(1499) + '\u{1F600}';
/**
 * Where rows are stored, and how their ids are spelled: as the schema requires, with a '/', or
 * in decimal digits, which a publication can also write as a JSON number. The ids of '7' and '9'
 * are JSON numbers' text too.
 */
export const LOCATIONS: ReadonlyArray<readonly [projectId: string, clusterId: string, ids: 'hex' | 'slash' | 'decimal']> = [
    ['prj', 'space-1', 'hex'], ['prj', 'space-2', 'hex'], ['prj', 'space-3', 'hex'], ['prj-other', 'space-1', 'hex'],
    ['prj', 'space/odd', 'hex'], ['prj/odd', 'space-1', 'hex'], ['prj', LONG_SPACE, 'hex'], ['prj', 'space-ids', 'slash'],
    ['7', '9', 'hex'], ['prj', 'space-2', 'decimal'],
];
/** An app's id, whose key reads in its own namespace and its end users' (packages/kernel-authorization/src/memoryRead.ts). */
const APP = `app_${'a'.repeat(24)}`;
/** Another app, which owns no row here: its key reads what others published through its read cone, or nothing. */
const OTHER_APP = `app_${'c'.repeat(24)}`;
/** Every Space a row lies in: the write cone of a key that reads its own rows wherever a read goes, its app's or an end user's. */
const EVERY_SPACE = ['space-1', 'space-2', 'space-3', 'space/odd', LONG_SPACE, 'space-ids', '9'];
/** The app's key, or another app's, of these two cones, its read cone under its forbidden level. */
const keyOf = (app: string, spaceIds: readonly string[], readSpaceIds: readonly string[]): MemoryReader =>
    delegatedNamespace({ kind: 'app', id: app }, { spaceIds, readSpaceIds, readClear: 'forbidden' });
/** Two end users of the app, of the form the server mints them in. */
const [END_USER, OTHER_END_USER] = [`eu_${'a'.repeat(24)}`, `eu_${'b'.repeat(24)}`];
/** An end user's request through the app's key of these two cones. */
const endUserOf = (endUser: string, spaceIds: readonly string[], readSpaceIds: readonly string[]): MemoryReader =>
    delegatedNamespace({ kind: 'app_end_user', id: `${APP}/${endUser}` }, { spaceIds, readSpaceIds, readClear: 'forbidden' });
/**
 * Owners, each a namespace's kind and id: the readers' own, empty, a '/', at and past the id bound, one whose text is a
 * JSON literal; an app's, its end user's, a subject spelled as the end user's id and one spelled as the app's id.
 */
export const OWNERS: ReadonlyArray<readonly [kind: string, id: string]> = [
    ['subject', 'subject-a'], ['subject', 'subject-b'], ['subject', ''], ['subject', 'subject/c'], ['subject', LONG_AT_BOUND],
    ['subject', LONG_PAST_BOUND], ['subject', '42'], ['app', APP], ['app_end_user', `${APP}/${END_USER}`], ['subject', END_USER], ['subject', APP],
];
export const LIFECYCLES = [
    { deletedAt: null, deletionClaim: null },
    { deletedAt: '2026-10-01T00:00:00Z', deletionClaim: null },
    { deletedAt: '2026-10-01T00:00:00Z', deletionClaim: 'claim-1' },
] as const;

type Bound = { projectId: string; clusterId: string; ownerId: string; memoryId: string };
const digest = 'c'.repeat(64);
const valid = (b: Bound) => ({
    version: 1, audience: 'space', projectId: b.projectId, clusterId: b.clusterId, ownerId: b.ownerId, memoryId: b.memoryId, sourceDigest: digest,
});
/** A publication as the JSON text stored, from the row it is written on. `null` stores no publication at all. */
export const PUBLICATIONS: Array<[name: string, text: (b: Bound) => string | null]> = [
    ['none', () => null],
    ['JSON null', () => 'null'],
    ['covers the row', (b) => JSON.stringify(valid(b))],
    ['another project', (b) => JSON.stringify({ ...valid(b), projectId: 'prj-elsewhere' })],
    ['another Space', (b) => JSON.stringify({ ...valid(b), clusterId: b.clusterId === 'space-1' ? 'space-2' : 'space-1' })],
    ['another owner', (b) => JSON.stringify({ ...valid(b), ownerId: b.ownerId === 'subject-b' ? 'subject-a' : 'subject-b' })],
    ['another memory', (b) => JSON.stringify({ ...valid(b), memoryId: 'f'.repeat(32) })],
    ['version 2', (b) => JSON.stringify({ ...valid(b), version: 2 })],
    ['version "1"', (b) => JSON.stringify({ ...valid(b), version: '1' })],
    ['version 1.0', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":1.0')],
    ['version 1e0', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":1e0')],
    ['version a double cannot tell from 1', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":1.0000000000000000001')],
    ['version past a double', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":1e400')],
    ['version below a double', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":1e-400')],
    ['version 1.5', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":1.5')],
    ['version 0.5', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":0.5')],
    ['version the next double after 1', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":1.0000000000000002')],
    ['version a double cannot tell from 1, from below', (b) => JSON.stringify(valid(b)).replace('"version":1', '"version":0.99999999999999999')],
    ['no version', (b) => { const { version: _, ...rest } = valid(b); return JSON.stringify(rest); }],
    ['audience private', (b) => JSON.stringify({ ...valid(b), audience: 'private' })],
    ['an extra key', (b) => JSON.stringify({ ...valid(b), index: 'v1' })],
    ['no source digest', (b) => { const { sourceDigest: _, ...rest } = valid(b); return JSON.stringify(rest); }],
    ['a source digest in upper case', (b) => JSON.stringify({ ...valid(b), sourceDigest: 'C'.repeat(64) })],
    ['a numeric source digest', (b) => JSON.stringify({ ...valid(b), sourceDigest: 7 })],
    ['a source digest of 64 digits as a JSON number', (b) => JSON.stringify(valid(b)).replace(`"sourceDigest":"${digest}"`, `"sourceDigest":${'1'.repeat(64)}`)],
    ['a source digest of 63', (b) => JSON.stringify({ ...valid(b), sourceDigest: 'c'.repeat(63) })],
    ['a source digest of 65', (b) => JSON.stringify({ ...valid(b), sourceDigest: 'c'.repeat(65) })],
    ['the project id as a JSON number', (b) => JSON.stringify(valid(b)).replace(`"projectId":${JSON.stringify(b.projectId)}`, `"projectId":${Number(b.projectId) || 7}`)],
    ['the Space id as a JSON number', (b) => JSON.stringify(valid(b)).replace(`"clusterId":${JSON.stringify(b.clusterId)}`, `"clusterId":${Number(b.clusterId) || 9}`)],
    ['the owner id as a JSON number', (b) => JSON.stringify(valid(b)).replace(`"ownerId":${JSON.stringify(b.ownerId)}`, `"ownerId":${Number(b.ownerId) || 42}`)],
    ['the memory id as a JSON number', (b) => (/^[1-9][0-9]*$/.test(b.memoryId)
        ? JSON.stringify(valid(b)).replace(`"memoryId":"${b.memoryId}"`, `"memoryId":${b.memoryId}`)
        : JSON.stringify({ ...valid(b), memoryId: 7 }))],
    ['an array', (b) => JSON.stringify([valid(b)])],
    ['a string', (b) => JSON.stringify(JSON.stringify(valid(b)))],
    ['a number', () => '1'],
    ['an empty object', () => '{}'],
];

export const READERS: Array<[name: string, MemoryReader]> = [
    ['subject-a', { kind: 'subject', subject: 'subject-a' }],
    ['subject-b', { kind: 'subject', subject: 'subject-b' }],
    ['subject/c', { kind: 'subject', subject: 'subject/c' }],
    ['the long subject past the bound', { kind: 'subject', subject: LONG_PAST_BOUND }],
    ['42', { kind: 'subject', subject: '42' }],
    ['the empty subject', { kind: 'subject', subject: '' }],
    ['the subject spelled as the app', { kind: 'subject', subject: APP }],
    ['the app', keyOf(APP, EVERY_SPACE, [])],
    ['the subject spelled as the app\'s end user', { kind: 'subject', subject: END_USER }],
    ['the app\'s end user', endUserOf(END_USER, EVERY_SPACE, [])],
    ['another end user of the app', endUserOf(OTHER_END_USER, EVERY_SPACE, [])],
    ['the empty delegated namespace', { kind: 'delegated_namespace', namespace: { kind: 'app', id: '' }, spaceIds: [], readSpaceIds: [], readClear: 'forbidden' }],
    ['the app writing space-1 and reading space-2', keyOf(APP, ['space-1'], ['space-2'])],
    ['the app writing and reading space-2', keyOf(APP, ['space-2'], ['space-2'])],
    ['the app writing space-3 alone', keyOf(APP, ['space-3'], [])],
    ['another app writing space-2, reading space-3 and space-1', keyOf(OTHER_APP, ['space-2'], ['space-3', 'space-1'])],
    ['the app writing space-1, reading the odd Spaces and one no scope names', keyOf(APP, ['space-1'], ['space/odd', LONG_SPACE, 'space-ids', '9', 'space-9'])],
    ['the app\'s end user through a key writing space-2 and reading space-1', endUserOf(END_USER, ['space-2'], ['space-1'])],
];
export const SCOPES: MemoryReadScope[] = [
    { projectId: 'prj', clusterIds: ['space-1'] },
    { projectId: 'prj', clusterIds: ['space-1', 'space-2'] },
    { projectId: 'prj', clusterIds: ['space-1', 'space-2', 'space-3'] },
    { projectId: 'prj', clusterIds: [] },
    { projectId: 'prj-other', clusterIds: ['space-1'] },
    { projectId: 'prj', clusterIds: ['space-1', 'space/odd', LONG_SPACE, 'space-ids'] },
    { projectId: 'prj/odd', clusterIds: ['space-1'] },
    { projectId: '7', clusterIds: ['9'] },
];
