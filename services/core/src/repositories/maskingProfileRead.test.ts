// A masking's carry reads its project's masking profile off the project's row the statement reads anyway: the three doors' first statements
// project it from the row their write facts read (spaceWriteFacts.ts, factParts), a later stage's source reads the row once for its records'
// switch and its profile (documentStages.ts, readStageLaterSource), and a read by the key is left only where no row of the project is read
// (sealedIngestFacts.ts, carriedParts). Each statement is taken as the driver sends it; no row need match for it to be sent. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { decideMemoryRead } from '../../../../packages/kernel-authorization/src/index.ts';
import { copiedColumn, type CopiedColumn } from './copiedMaterial.ts';
import { documentReadFacts, memoryReadFacts } from './storeReads.ts';
import { readStageLaterSource } from './documentStages.ts';
import { readEdgeAdmission } from './edgeAdmission.ts';
import { readSealedIngestFacts, readSealedIngestFactsUnderApiKey } from './sealedIngestFacts.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { spaceKeyOf } from '../search/lexical.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const SCOPE = { projectId: 'prj-profile', clusterId: 'space-profile' };
/** The fingerprint of a source of no passage (core.source_fingerprint), which a passage's guard holds a version's row to where the suite forges it. */
const EMPTY_SOURCE = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const DIGEST = 'e'.repeat(64);

/** The statements a read sends, as the driver sends them; what the read answers, or the error it throws, is not this lesson's. */
async function sentBy(read: (db: Executor) => Promise<unknown>): Promise<string[]> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: string[] = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text) => { sent.push(text); } });
    try {
        await read(drizzle(client)).then(() => undefined, () => undefined);
    } finally {
        await client.end({ timeout: 5 });
    }
    return sent;
}

/** How many times a statement reads core.projects, under drizzle's quoting or as written by hand. */
const projectReads = (text: string): number => (text.match(/"core"\."projects"|core\.projects\b/gu) ?? []).length;
/** How many times it reads the profile by a read of the row by its key of its own (maskingProfile.ts, profileColumn). */
const keyedProfileReads = (text: string): number => (text.match(/FROM core\.projects p WHERE p\.project_id = /gu) ?? []).length;

// @lesson -- red with the profile read by the key beside the project's row the statement reads (sealedIngestFacts.ts, carriedParts, its
// `profile`; documentStages.ts, the stage's `project`): a second probe of projects_pk in every write's first statement and every stage's source.
test('@lesson the masking profile is read off the project\'s row each statement reads, by no read of the row of its own: the session\'s, the key\'s and the edge\'s first statements, and a later stage\'s source, which reads the row once', async () => {
    const token = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    const reads: Record<string, (db: Executor) => Promise<unknown>> = {
        session: (db) => readSealedIngestFacts(db, SCOPE, { tokenHash: token, at: 1, thumbprint: null }, DIGEST),
        key: (db) => readSealedIngestFactsUnderApiKey(db, SCOPE, { tokenHash: token, thumbprint: 'a'.repeat(43), at: 1 }, DIGEST),
        edge: (db) => readEdgeAdmission(db, SCOPE, { tokenHash: token, at: 1, audience: 'edge-rest' }, DIGEST),
        stage: (db) => readStageLaterSource(db, { ...SCOPE, documentId: `doc_${'0'.repeat(32)}`, version: 1, stage: 3 }),
    };
    const counted: Record<string, { readonly keyed: number; readonly profile: boolean }> = {};
    let stage = '';
    for (const [name, read] of Object.entries(reads)) {
        // The statement that carries a masking's parts: the one that reads the project's root wraps.
        const carrying = (await sentBy(read)).filter((text) => /enclave_wraps/u.test(text));
        assert.equal(carrying.length, 1, `${name}: one statement carries the masking's parts`);
        counted[name] = { keyed: keyedProfileReads(carrying[0]!), profile: /masking_version/u.test(carrying[0]!) };
        if (name === 'stage') stage = carrying[0]!;
    }
    const read = { keyed: 0, profile: true };
    assert.deepEqual(counted, { session: read, key: read, edge: read, stage: read });
    assert.equal(projectReads(stage), 1, 'the stage\'s source reads the project\'s row once, its records\' switch and its profile together');
});

// @lesson -- red with a copy's holder found in a version a change of the masking profile withheld (copiedMaterial.ts, holderOf): a value
// copied into a new write from text no reader reads.
test('@lesson a copy\'s holder of a tag is never a version a change of the masking profile withheld: neither its passages nor its brief', async () => {
    const [project, space, owner, doc, ns, briefNs] = ['prj-copies', 'space-copies', 'owner-copies', `doc_${'c'.repeat(32)}`, 'c0c0c0c0c0c0c0c0', 'c1c1c1c1c1c1c1c1'];
    const [tag, briefTag] = ['[PERSON_0123456789abcdef]', '[PERSON_fedcba9876543210]'];
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${owner}, 'Copies')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${project}, ${space}, 'A Space')`;
    for (const n of [ns, briefNs]) {
        await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${project}, ${n}, 'family', ${space}, ${'c'.repeat(32)}, '{"suite":true}')`;
    }
    // Its version at its second stage, its brief naming the one tag the brief alone holds.
    await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
        source_fingerprint, erasure_mark, version_at, version_ticket, speaker, source, brief, brief_ns, brief_residue, tags) VALUES (${project}, ${space}, ${doc},
        'subject', ${owner}, ${`mem_${'c'.repeat(32)}`}, 1, 1, 2, ${EMPTY_SOURCE}, ARRAY[1, 2, 0]::pg_catalog.int8[], now(), 1, 'person', 'document',
        ${s.sql.json({ title: 'TEST', kind: 'notes', summary: `TEST ${briefTag} signed.`, parties: [], defined_terms: [], sections: [] })}, ${briefNs},
        '{"unread": 0, "dropped": 0, "tooLong": 0, "bare": 0, "cut": 0, "said": 0}', ARRAY[${briefTag}]::text[])`;
    await s.sql.begin(async (q) => {
        await q`SELECT pg_catalog.set_config('genesysbrain.transitions', ${`${project}/${doc}`}, true)`;
        await q`INSERT INTO core.passages ${q({ project_id: project, space_key: spaceKeyOf(project, space), document_id: doc, version: 1, ordinal: 1, page: 1,
            is_table: false, text: `TEST ${tag} signed.`, tags: [tag], tier3_ns: ns })}`;
    });
    const holders = async () => {
        const column = copiedColumn(s.db, sql`${project}::pg_catalog.text`, { kind: 'subject', subject: sql`${owner}::pg_catalog.text` }, [tag, briefTag], sql`SELECT 1 WHERE false`);
        const [row] = await s.db.execute<{ c: CopiedColumn | null }>(sql`SELECT ${column} AS c`);
        return (row!.c?.holders ?? []).map(([, holder]) => holder?.[0] ?? null);
    };
    assert.deepEqual(await holders(), [ns, briefNs], 'the control: the page\'s write holds the one, the brief\'s the other');
    await s.sql`UPDATE core.documents SET withheld_at = now() WHERE project_id = ${project} AND document_id = ${doc}`;
    assert.deepEqual(await holders(), [null, null]);
});

// @lesson -- red with the kernel's facts of a row reading no withheld mark (storeReads.ts, documentReadFacts, memoryReadFacts): the kernel's
// twin of the rule allowing a version the rule's SQL reads as a tombstone, and every read that decides its rows again disagreeing.
test('@lesson the kernel reads a withheld version and its records as the rule\'s SQL does: tombstones no reader reads, its owner neither', () => {
    const reader = { kind: 'subject', subject: 'owner-withheld' } as const;
    const scope = { projectId: 'prj-w', clusterIds: ['space-w'] };
    const row = { projectId: 'prj-w', clusterId: 'space-w', ownerKind: 'subject', ownerId: 'owner-withheld', spacePublication: null };
    const document = (withheldAt: Date | null) => decideMemoryRead(documentReadFacts({ ...row, documentId: 'doc-w', withheldAt }), reader, scope).readable;
    const record = (withheldAt: Date | null) => decideMemoryRead(memoryReadFacts({ ...row, memoryId: 'mem-w', deletedAt: null, deletionClaim: null, withheldAt }), reader, scope).readable;
    assert.deepEqual([document(null), record(null)], [true, true], 'the control: its owner reads them');
    assert.deepEqual([document(new Date()), record(new Date())], [false, false]);
});
