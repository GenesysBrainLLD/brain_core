// A write's copied tags as its first statement reads them and its route decides them (copiedMaterial.ts): on rows written for it, each
// tag's holder a writing of a live Space, a Space marked deleted narrowed out before the limit, each holder carrying the facts the request's
// gate reads of its Space; and, with no database, each holder's Space decided by that gate for the write's caller, as a read naming it
// would, before the read rule decides its row in the scope admitted, the material given for those alone. Every name is invented. Needs a
// server (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { delegatedNamespace, keyCallerOf, type KeyOperation, type MemoryReader, type SpaceReadCaller } from '../../../../packages/kernel-authorization/src/index.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import { copiedColumn, copiedOf, type CopiedColumn, type CopyGate, type CopyReader } from './copiedMaterial.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER}), (${MEMBER})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${OWNER}, 'Copies')`;
});
after(async () => { await s?.drop(); });

const PROJECT = 'prj-copied';
const [OWNER, MEMBER] = ['owner-copied', 'member-copied'];
const APP = `app_${'c0'.repeat(12)}`;
/** The fingerprint of a source of no passage (core.source_fingerprint), which a passage's guard holds a version's row to. */
const EMPTY_SOURCE = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const person = (hex: string) => `[PERSON_${hex.repeat(8)}]`;

/** A document of `space`, its member's, published there: its brief holding `brief`, of the namespace `ns.brief`, and a passage holding `passage`, of `ns.passage`. */
async function written(space: string, document: string, ns: { readonly passage: string; readonly brief: string }, tags: { readonly passage: string; readonly brief: string }) {
    for (const n of [ns.passage, ns.brief]) {
        await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
            VALUES (${PROJECT}, ${n}, 'family', ${space}, ${document.slice(4)}, '{"suite":true}')`;
    }
    const publication = { version: 1, audience: 'space', projectId: PROJECT, clusterId: space, ownerId: MEMBER, memoryId: document, sourceDigest: 'd'.repeat(64) };
    await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
        source_fingerprint, erasure_mark, version_at, version_ticket, speaker, source, brief, brief_ns, brief_residue, tags, space_publication) VALUES (${PROJECT}, ${space},
        ${document}, 'subject', ${MEMBER}, ${`mem_${document.slice(4)}`}, 1, 1, 2, ${EMPTY_SOURCE}, ARRAY[1, 2, 0]::pg_catalog.int8[], now(), 1, 'person', 'document',
        ${s.sql.json({ title: 'TEST', kind: 'notes', summary: `TEST ${tags.brief} signed.`, parties: [], defined_terms: [], sections: [] })}, ${ns.brief},
        '{"unread": 0, "dropped": 0, "tooLong": 0, "bare": 0, "cut": 0, "said": 0}', ARRAY[${tags.brief}]::text[], ${s.sql.json(publication)})`;
    await s.sql.begin(async (q) => {
        await q`SELECT pg_catalog.set_config('genesysbrain.transitions', ${`${PROJECT}/${document}`}, true)`;
        await q`INSERT INTO core.passages ${q({ project_id: PROJECT, space_key: spaceKeyOf(PROJECT, space), document_id: document, version: 1, ordinal: 1, page: 1,
            is_table: false, text: `TEST ${tags.passage} signed.`, tags: tags.passage.match(/\[[^\]]+\]/gu)!.sort(), tier3_ns: ns.passage })}`;
    });
}

// @lesson -- red with a holder read in a Space marked deleted (copiedMaterial.ts, holderOf: its Space's live row, before the limit): the
// deleted Space's passage stands for a tag a live Space's brief holds, and its brief for a tag no live writing holds.
test('@lesson each tag\'s holder is a writing of a live Space, found before the limit: a tag of a passage of the yard, marked deleted, and of the quay\'s brief is the brief\'s; one of the yard\'s brief alone has none; each holder carries its Space\'s facts, a subject\'s membership and its life', async () => {
    const [yard, quay] = ['yard', 'quay'];
    const [both, yardsBrief, quaysPassage] = [person('a1'), person('a2'), person('b1')];
    const ns = { yard: { passage: 'c1'.repeat(8), brief: 'c2'.repeat(8) }, quay: { passage: 'd1'.repeat(8), brief: 'd2'.repeat(8) } };
    for (const space of [yard, quay]) {
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${space}, 'A Space')`;
        await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PROJECT}, ${space}, ${MEMBER}, ${OWNER})`;
    }
    await written(yard, `doc_${'1'.repeat(32)}`, ns.yard, { passage: both, brief: yardsBrief });
    await written(quay, `doc_${'2'.repeat(32)}`, ns.quay, { passage: quaysPassage, brief: both });
    const text = (value: string) => sql`${value}::pg_catalog.text`;
    const readers: ReadonlyArray<readonly [string, CopyReader]> = [
        ['a member of both', { kind: 'subject', subject: text(MEMBER) }],
        ['the owner, of no membership', { kind: 'subject', subject: text(OWNER) }],
        ['a key reading both', { kind: 'key', ownerKind: text('app'), ownerId: text(APP), spaceIds: sql`ARRAY[]::pg_catalog.text[]`, readSpaceIds: sql`ARRAY['yard', 'quay']::pg_catalog.text[]`,
            readClear: text('on_request') }],
    ];
    const holders = async (reader: CopyReader) => {
        const [row] = await s.db.execute<{ c: CopiedColumn | null }>(sql`SELECT ${copiedColumn(s.db, text(PROJECT), reader, [both, yardsBrief, quaysPassage], sql`SELECT 1 WHERE false`)} AS c`);
        return row!.c!.holders;
    };
    const where = (column: CopiedColumn['holders']) => column.map(([tag, holder]) => [tag, holder === null ? null : [holder[0], holder[1]]]);
    for (const [who, reader] of readers) {
        assert.deepEqual(where(await holders(reader)), [[both, [ns.yard.passage, yard]], [yardsBrief, [ns.yard.brief, yard]], [quaysPassage, [ns.quay.passage, quay]]],
            `the control, ${who}: the yard live, its passage found before the quay's brief`);
    }
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PROJECT} AND cluster_id = ${yard}`;
    const facts: Array<readonly [string, unknown]> = [];
    for (const [who, reader] of readers) {
        const column = await holders(reader);
        assert.deepEqual(where(column), [[both, [ns.quay.brief, quay]], [yardsBrief, null], [quaysPassage, [ns.quay.passage, quay]]], who);
        facts.push([who, column.map(([, holder]) => (holder === null ? null : holder.slice(6, 8)))]);
    }
    assert.deepEqual(facts, [
        ['a member of both', [[true, true], null, [true, true]]], ['the owner, of no membership', [[false, true], null, [false, true]]],
        ['a key reading both', [[false, true], null, [false, true]]],
    ], 'each holder\'s Space as the gate reads it: the subject\'s live membership there, and its live row');
});

// @lesson -- red with a copied name looked for under the one tag its envelope writes (copiedMaterial.ts, copiedColumn), found by another of its tags before the
// writing that holds that very one, or carried without the tags that its row holds: a name that a row shows its writer by a card's line is copied by its
// other tag with no value; or its value taken of the wrong writing, or left out where the kinds the row writes it by may leave.
test('@lesson a copied name\'s holder is the writing that holds that very tag, else one that holds the name under another type, told by which; a value\'s tag has that one writing alone', async () => {
    const [firm, twice, nobody] = ['c1', 'c2', 'c3'].map((id) => [person(id), person(id).replace('PERSON', 'ORGANIZATION')] as const) as [readonly [string, string], readonly [string, string], readonly [string, string]];
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, 'pier', 'A Space')`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PROJECT}, 'pier', ${MEMBER}, ${OWNER})`;
    const [first, second] = [{ passage: 'e1'.repeat(8), brief: 'e2'.repeat(8) }, { passage: 'f1'.repeat(8), brief: 'f2'.repeat(8) }];
    await written('pier', `doc_${'3'.repeat(32)}`, first, { passage: `${firm[1]}${twice[1]}`, brief: twice[1] });
    await written('pier', `doc_${'4'.repeat(32)}`, second, { passage: nobody[1].replace('ORGANIZATION', 'EMAIL'), brief: twice[0] });
    const text = (value: string) => sql`${value}::pg_catalog.text`;
    const copies = [firm[0], firm[1], twice[0], nobody[0], nobody[1].replace('ORGANIZATION', 'EMAIL'), nobody[1].replace('ORGANIZATION', 'PHONE')];
    const [row] = await s.db.execute<{ c: CopiedColumn | null }>(sql`SELECT ${copiedColumn(s.db, text(PROJECT), { kind: 'subject', subject: text(MEMBER) }, copies, sql`SELECT 1 WHERE false`)} AS c`);
    assert.deepEqual(row!.c!.holders.map(([tag, holder]) => [tag, holder === null ? null : [holder[0], holder[8]]]), [
        [firm[0], [first.passage, [firm[1]]]], [firm[1], [first.passage, [firm[1]]]], [twice[0], [second.brief, [twice[0]]]], [nobody[0], null], [copies[4], [second.passage, [copies[4]]]], [copies[5], null],
    ]);
});

// ------------------------------------------------------------------------------------------------- the route's decision, no database

/** A holder as a column carries it: its tag, its namespace, its Space, the subject's membership there and whether its row is live. */
type Held = readonly [tag: string, namespace: string, space: string, member: boolean, live: boolean];

/** A column of `held`, each of a document its member wrote and published to its Space, a writing of its namespace and a wrap of its Space each. */
function columnOf(held: readonly Held[]): CopiedColumn {
    return {
        holders: held.map(([tag, namespace, space, member, live]) => {
            const document = `doc_${namespace}${namespace}`;
            const publication = { version: 1, audience: 'space', projectId: PROJECT, clusterId: space, ownerId: MEMBER, memoryId: document, sourceDigest: 'd'.repeat(64) };
            return [tag, [namespace, space, 'subject', MEMBER, document, publication, member, live, [tag]]] as const;
        }),
        writings: held.map(([, namespace, space]) => [namespace, 'f'.repeat(32), space, ['00']] as const),
        wraps: held.map(([, , space], n) => [2, space, 0, `kid${n}`, '00'] as const),
        switches: null,
    };
}

const ACTIVE = { status: 'active', incarnationId: 'inc', subjectIsOwner: false, subjectIsAdministrator: false };
const LEVELS = { key: null, app: null, host: null };

/** What the masker would be handed: the holders, the namespaces of the writings and the Spaces of the wraps. */
function given(column: CopiedColumn, reader: MemoryReader, gate: CopyGate) {
    const material = copiedOf(column, reader, gate, LEVELS);
    return { holders: material?.holders, namespaces: material?.writings.map((w) => w.namespace), spaces: material?.wraps.map((w) => w.space) };
}

// @lesson -- red with a holder given its material without the request's gate (copiedOf): a holder whose Space a read naming it would be
// refused -- not live, of no membership of a subject who does not administer the project, of a project not active -- made its value.
test('@lesson each holder\'s Space is decided by the request\'s gate for the writer before its row: one not live, one of no membership where the subject does not administer the project, any of a project not active give nothing; the one admitted beside them gives its material alone', () => {
    const admitted: Held = [person('e1'), 'e1'.repeat(8), 'quay', true, true];
    const notLive: Held = [person('e2'), 'e2'.repeat(8), 'yard', true, false];
    const noMembership: Held = [person('e3'), 'e3'.repeat(8), 'dock', false, true];
    const column = columnOf([admitted, notLive, noMembership]);
    const member: MemoryReader = { kind: 'subject', subject: MEMBER };
    const gate = (project: Partial<typeof ACTIVE> = {}): CopyGate => ({ facts: { projectId: PROJECT, subject: MEMBER, project: { ...ACTIVE, ...project } }, caller: member });
    assert.deepEqual(given(column, member, gate()), { holders: [[admitted[0], admitted[1]]], namespaces: [admitted[1]], spaces: ['quay'] }, 'the quay\'s alone');
    assert.deepEqual(given(column, member, gate({ subjectIsAdministrator: true })).holders, [[admitted[0], admitted[1]], [noMembership[0], noMembership[1]]],
        'an administrator reads in every live Space, a membership or none');
    assert.deepEqual(given(column, member, gate({ status: 'suspended' })).holders, [], 'a project not active: none');
    assert.deepEqual(given(column, member, { facts: { projectId: PROJECT, subject: MEMBER, project: null }, caller: member }).holders, [], 'no live project: none');
    assert.equal(copiedOf(null, member, gate(), LEVELS), undefined, 'a column the statement read none of: no material');
});

// @lesson -- red with a name found by another of its tags given its value where a kind that its row writes it by may not leave (copiedOf): the copy asks its own
// tag's exit alone, and lets out what a reading of that row hides.
test('@lesson a name found by another of its tags gives its material where each kind the row writes it by may leave; one found by its own tag, as before', () => {
    const [asPerson, asFirm] = [person('ab'), person('ab').replace('PERSON', 'ORGANIZATION')];
    const member: MemoryReader = { kind: 'subject', subject: MEMBER };
    const gate: CopyGate = { facts: { projectId: PROJECT, subject: MEMBER, project: ACTIVE }, caller: member };
    const givenBy = (by: readonly string[], forbidden: readonly string[]) => {
        const column = columnOf([[asPerson, 'ab'.repeat(8), 'quay', true, true]]);
        const [tag, holder] = column.holders[0]!;
        return given({ ...column, holders: [[tag, [...holder!.slice(0, 8), by] as unknown as NonNullable<typeof holder>]], switches: { forbidden, released: null } }, member, gate).holders;
    };
    const held = [[asPerson, 'ab'.repeat(8)]];
    assert.deepEqual([givenBy([asFirm], []), givenBy([asFirm], ['ORGANIZATION']), givenBy([asPerson.replace('PERSON', 'LOCATION'), asFirm], ['LOCATION'])], [held, [], []]);
    assert.deepEqual([givenBy([asPerson], ['ORGANIZATION']), givenBy([asPerson], ['PERSON'])], [held, held], 'its own tag: the masker asks its exit');
});

// @lesson -- red with a key's holder decided without its caller's cones or as other than a read naming its Space would (copiedOf, the request's
// gate for the key's caller; keyReadOperation): a Space of no cone of its request's, or a key that may read nowhere, given material.
test('@lesson a key\'s holder is decided by the request\'s gate for its caller as a read naming its Space would: its cones as a read of its request takes them, a search, or a chat where it may not search; a Space of its read cone admitted to its app\'s own request, none in an end user\'s name, none to a key that may only write', () => {
    const held: Held = [person('f1'), 'f1'.repeat(8), 'quay', false, true];
    const column = columnOf([held]);
    const key = { projectId: PROJECT, spaceIds: ['own'], readSpaceIds: ['quay'], operations: ['ingest', 'search'] as KeyOperation[] };
    // The app's reader, its read cone the quay's, whatever caller the route hands: what the gate refuses, the read rule alone would admit.
    const reader = delegatedNamespace({ kind: 'app', id: APP }, { spaceIds: ['own'], readSpaceIds: ['quay'], readClear: 'on_request' });
    const gate = (caller: SpaceReadCaller): CopyGate => ({ facts: { projectId: PROJECT, subject: null, project: ACTIVE }, caller });
    assert.deepEqual(given(column, reader, gate(keyCallerOf(key, 'app'))), { holders: [[held[0], held[1]]], namespaces: [held[1]], spaces: ['quay'] }, 'its app\'s own request');
    assert.deepEqual(given(column, reader, gate(keyCallerOf({ ...key, operations: ['ingest', 'chat'] }, 'app'))).holders, [[held[0], held[1]]], 'a key that may chat and not search');
    assert.deepEqual(given(column, reader, gate(keyCallerOf(key, 'app_end_user'))).holders, [], 'in an end user\'s name: its write cone alone');
    assert.deepEqual(given(column, reader, gate(keyCallerOf({ ...key, operations: ['ingest'] }, 'app'))).holders, [], 'a key that may only write: it reads nowhere');
});
