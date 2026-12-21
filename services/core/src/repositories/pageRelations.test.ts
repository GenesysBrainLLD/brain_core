// The relations a page's identities stand in (registryWrite.ts), written by the statement that saves the page's registry at its first
// stage, no statement more: each identity of a person, an identifier, a domain, an e-mail or a phone its write holds, seen together with
// the others of that write, an organization and a place none; each writing inside its URLs with the identity it stands for, as the masker
// handed the pair; a derived write's none. A write retired takes its rows, and an identity deleted the rows that name it. Every value is
// invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { sealedFamilyOf } from '../ingest/contract.ts';
import { StageTransaction, retireUnnamed, type StageJob } from './documentStages.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { AT, claimed, embedder, firstPorts, receive, stageJob, stageWorld, type StageWorld } from './testing/stageWorld.ts';
import { statementLog } from './testing/statementLog.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const id = (c: string) => c.repeat(16 / c.length);
/** The URL of a database of the suite's server. */
const urlOf = (database: string): string => {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${database}`;
    return u.toString();
};
const AVERY = `[PERSON_${id('a1')}]`;
const BO = `[PERSON_${id('b2')}]`;
const MAIL = `[EMAIL_${id('c3')}]`;
const PHONE = `[PHONE_${id('d4')}]`;
const DOMAIN = `[DOMAIN_${id('e5')}]`;
const CODE = `[IDENTIFIER_${id('f6')}]`;
const FIRM = `[ORGANIZATION_${id('a7')}]`;
const TOWN = `[LOCATION_${id('b8')}]`;

const WRITING = `[PERSON_${id('c9')}]`;

/** A page received and its first stage committed: the namespace of its write. */
async function stored(w: StageWorld, content: string, urlWritings?: ReadonlyArray<{ readonly writing: string; readonly inPlaceOf: string }>): Promise<string> {
    const written = await receive(s, w, { content, ...(urlWritings === undefined ? {} : { urlWritings }) });
    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    const [{ ns }] = await s.sql<{ ns: string }[]>`SELECT tier3_ns AS ns FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${written.documentId} LIMIT 1`;
    return ns;
}

const seenIn = async (w: StageWorld, ns: string) => (await s.sql<{ id: string }[]>`SELECT entity_id AS id FROM core.seen_together
    WHERE project_id = ${w.projectId} AND ns = ${ns} ORDER BY 1`).map((r) => r.id);

test('a page\'s first stage records the persons, identifiers, domains, e-mails and phones of its write, seen together, and no organization nor place', async () => {
    const w = await stageWorld(s);
    const ns = await stored(w, `TEST ${AVERY} of ${FIRM} in ${TOWN} wrote from ${MAIL} and ${PHONE} on ${DOMAIN}, file ${CODE}; ${BO} too.`);
    assert.deepEqual(await seenIn(w, ns), [id('a1'), id('b2'), id('c3'), id('d4'), id('e5'), id('f6')].sort());
});

test('a page\'s first stage records each writing of its URLs with the identity it stands in place of, as the masker handed the pair', async () => {
    const w = await stageWorld(s);
    const ns = await stored(w, `TEST ${AVERY} signed. See https://example.org/staff/${WRITING}.`, [{ writing: id('c9'), inPlaceOf: id('a1') }]);
    const pairs = await s.sql`SELECT writing_id, stands_for FROM core.url_writings WHERE project_id = ${w.projectId} AND ns = ${ns}`;
    assert.deepEqual(pairs.map((r) => [r.writing_id, r.stands_for]), [[id('c9'), id('a1')]]);
    assert.deepEqual(await seenIn(w, ns), [id('a1'), id('c9')], 'both persons of the write, seen together');
});

test('a derived write records no relation: its identities were the source\'s, which its sources\' writes hold', async () => {
    const w = await stageWorld(s);
    const sealed = sealedFor([AVERY, MAIL]);
    const job = { projectId: w.projectId, clusterId: w.clusterId } as StageJob;
    const family = sealedFamilyOf(sealed, sealed.namespace, { [id('a1')]: 'PERSON', [id('c3')]: 'EMAIL' });
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        VALUES (${w.projectId}, ${id('a1')}, 'name', 'PERSON', ${id('a1').repeat(4)}), (${w.projectId}, ${id('c3')}, 'email', 'EMAIL', ${id('c3').repeat(4)})`;
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
        VALUES (${w.projectId}, ${sealed.namespace}, 'family', ${w.clusterId}, ${'9'.repeat(32)}, '{}')`;
    await s.db.transaction((tx) => new StageTransaction(tx, job, () => AT).saveRegistry('9'.repeat(32), family));
    assert.deepEqual(await seenIn(w, sealed.namespace), []);
    assert.equal((await s.sql`SELECT 1 FROM core.family_tier3_dictionaries WHERE project_id = ${w.projectId} AND ns = ${sealed.namespace}`).length, 1, 'its registry saved');
});

test('a write retired takes its relations, and an identity deleted the rows that name it', async () => {
    const w = await stageWorld(s);
    const ns = await stored(w, `TEST ${AVERY} wrote from ${MAIL}.`);
    await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${id('c3')}`;
    assert.deepEqual(await seenIn(w, ns), [id('a1')]);
    await s.sql`DELETE FROM core.passages WHERE project_id = ${w.projectId} AND tier3_ns = ${ns}`;
    await s.db.transaction((tx) => retireUnnamed(tx, w.projectId, [ns]));
    assert.deepEqual(await seenIn(w, ns), []);
});

test('a page\'s first stage writes its relations in the statement that saves its registry: 16 statements and 29 round trips, a page with relations as one with none', async () => {
    const log = await statementLog(urlOf(s.name));
    const relay = await heldRelay(log.url);
    const product = connectDatabase(relay.url, { max: 1 });
    const cost: Record<string, { statements: number; roundTrips: number }> = {};
    try {
        await product.db.execute(sql`SELECT 1`);
        for (const [page, content, urlWritings] of [
            ['seen and a writing', `TEST ${AVERY} wrote from ${MAIL} and ${PHONE}; see https://example.org/staff/${WRITING}.`, [{ writing: id('c9'), inPlaceOf: id('a1') }]],
            ['seen', `TEST ${AVERY} wrote from ${MAIL} and ${PHONE}; ${BO} too.`, []],
            ['none', `TEST ${FIRM} in ${TOWN}.`, []],
        ] as const) {
            const w = await stageWorld(s);
            const [one] = await claimed(s, [stageJob(await receive(s, w, { content, urlWritings }), 1)]);
            log.clear();
            const trips = relay.counts().roundTrips;
            assert.equal((await runStageOne(firstPorts(w, product.db, embedder()), one!)).kind, 'committed');
            cost[page] = { statements: log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length, roundTrips: relay.counts().roundTrips - trips };
        }
    } finally {
        await product.close();
        await relay.close();
        await log.close();
    }
    const each = { statements: 16, roundTrips: 29 };
    assert.deepEqual(cost, { 'seen and a writing': each, seen: each, none: each });
});

