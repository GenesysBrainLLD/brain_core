// The records of a dense section on the real path: a write ingested through the sealed route and its version's three stages run by the
// worker, derived.mask the masker's real server on mTLS, its bounds its own; the records' model answer a double's, sixty records whose texts
// pass the masker's 20,000 units together. The core packs its derived writes by the masker's own measure, so that the masker refuses none;
// and pages that name one body on every line leave its derived writes as wide as their own tags.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRIEF_CALLER } from '../../services/core/src/ingest/document/brief.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { passagesAsked } from '../../services/core/src/ingest/document/testing/doubles.ts';
import { STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { PROJECT, sealedWorld } from './testing/world.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';

const WAITS = { timeout: 120_000 };

/** Sixty records of the version's first passage, each statement 405 UTF-16 units: past the masker's bound together, each far within it. */
const dense = (passage: number) => Array.from({ length: 60 }, (_, i) => ({
    ...STAGE_RECORD, fields: { ...STAGE_RECORD.fields, name: `TEST meeting ${i}` }, statement: `TEST ${String(i).padStart(2, '0')} ${'x'.repeat(400)}`, passage,
}));

// @lesson -- red with a section's records masked as one derived write (records.ts, maskedInChunks): sixty records past the masker's
// units together make one write past its bounds, which it refuses, content_too_long, and none of the section's records is written.
test('a section of sixty dense records on the real path: every record written, in two derived writes or more within the masker\'s own bounds, none past them', WAITS, async (t) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    const reply = await world.ingest(session, 'TEST The quarterly table of the meetings, each on a line of its own.');
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const transport = providerDouble((sent: Attempt) => (sent.caller.startsWith(RECORDS_CALLER)
        ? { text: JSON.stringify({ records: dense(Number(/<passage ordinal="(\d+)"/u.exec(sent.prompt)?.[1] ?? 1)), passages: [] }) }
        : stageAnswer(sent.caller)));
    const derivedBefore = world.calls.derived;
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.ended(3);
    assert.deepEqual(worker.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(worker.endings));
    const sql = world.h.scratch.sql;
    const [records] = await sql<Array<{ n: number; writes: number }>>`SELECT count(*)::int AS n, count(DISTINCT tier3_ns)::int AS writes FROM core.memories
        WHERE project_id = ${PROJECT} AND document_id IS NOT NULL`;
    assert.equal(records!.n, 60, 'every record written');
    assert.ok(records!.writes >= 2, `${records!.writes} records writes`);
    const [document] = await sql<Array<{ residue: { tooLong: number; unread: number } }>>`SELECT records_residue AS residue FROM core.documents WHERE project_id = ${PROJECT}`;
    assert.deepEqual([document!.residue.tooLong, document!.residue.unread], [0, 0], 'none too long, none unread');
    // The brief's call and the records' writes, each answered: the masker refused none.
    assert.equal(world.calls.derived - derivedBefore, 1 + records!.writes);
});

/** A page of a document of two, its version one: as the client sends a document's pages. */
const DOC = 'pdf_ac0eac0eac0eac0e';
const VERSION = 'ac0e0000'.repeat(4);
const pageOf = (n: number) => ({ provenance: { sourceDoc: DOC, pageNumber: String(n), docType: 'pdf', pages: '1-2', version: VERSION }, documentPage: `${DOC}/${n}/${VERSION}` });

// @lesson -- red with a derived write's room for its sources' forms as wide as their standings (services/masker/src/pipeline/derived.ts,
// formsOfWrite): over pages that name one body on every line, each record's write takes the pieces of the pages' standings.
test('a document whose two pages name one body on each of their 1,200 lines on the real path: its brief and every record written, each derived write of one piece naming the writes it was masked from and those they name', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [{ surface: 'Acme Corp', category: 'organization' }] } });
    const session = await world.signIn();
    for (const n of [1, 2]) {
        const reply = await world.ingest(session, 'Acme Corp paid.\n'.repeat(1_200), { ...pageOf(n), idempotencyKey: `00000000-0000-4000-8000-00000000000${n}` });
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
    }
    const brief = { title: 'Acme Corp payments', kind: 'notes', summary: 'Acme Corp paid each line.', parties: [], defined_terms: [], sections: [], period: null, attribution: [] };
    let asked = 0;
    const transport = providerDouble((sent: Attempt) => {
        if (sent.caller.startsWith(BRIEF_CALLER)) return { text: JSON.stringify(brief) };
        if (!sent.caller.startsWith(RECORDS_CALLER)) return stageAnswer(sent.caller);
        asked += 1;
        return { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: 'Acme Corp paid.', passage: passagesAsked(sent.prompt)[0]!.ordinal }], passages: [] }) };
    });
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.settled();
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const sql = world.h.scratch.sql;
    const [document] = await sql<Array<{ brief: unknown; residue: { tooLong: number; dropped: number } }>>`
        SELECT brief, records_residue AS residue FROM core.documents WHERE project_id = ${PROJECT}`;
    assert.ok(document!.brief !== null, 'the brief written');
    assert.deepEqual([document!.residue.tooLong, document!.residue.dropped], [0, 0], 'no record dropped');
    const [records] = await sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories WHERE project_id = ${PROJECT} AND document_id IS NOT NULL`;
    assert.ok(asked > 0 && records!.n === asked, `${records!.n} records of ${asked} answered`);
    // The brief's write and each record's: one piece, its own tags' slots alone, the pages' forms in the pages' writes it names.
    const pieces = await sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT}
        AND ns IN (SELECT brief_ns FROM core.documents WHERE project_id = ${PROJECT} UNION SELECT tier3_ns FROM core.memories WHERE project_id = ${PROJECT}) GROUP BY ns`;
    assert.ok(pieces.length >= 2 && pieces.every((p) => p.n === 1), JSON.stringify(pieces));
    // The brief's write names the pages' writes it read, and each record's the brief's and, through it, those pages' too, beside its own
    // section's: a later masking of a record reads every form they hold.
    const pages = (await sql<Array<{ ns: string }>>`SELECT DISTINCT tier3_ns AS ns FROM core.passages WHERE project_id = ${PROJECT}`).map((p) => p.ns);
    const named = await sql<Array<{ ns: string; sources: string[]; brief: boolean }>>`SELECT t.ns, t.sources, t.ns IN (SELECT brief_ns FROM core.documents WHERE project_id = ${PROJECT}) AS brief
        FROM core.tier3_namespaces AS t WHERE t.project_id = ${PROJECT} AND pg_catalog.cardinality(t.sources) > 0`;
    const briefWrite = named.find((w) => w.brief)!;
    assert.ok(briefWrite.sources.length >= 1 && briefWrite.sources.every((ns) => pages.includes(ns)), JSON.stringify(briefWrite));
    for (const write of named.filter((w) => !w.brief)) {
        assert.ok([briefWrite.ns, ...briefWrite.sources].every((ns) => write.sources.includes(ns)) && write.sources.every((ns) => ns === briefWrite.ns || pages.includes(ns)), JSON.stringify(write));
    }
    assert.ok(named.some((w) => !w.brief && w.sources.length === 3), 'a record of the other page names the brief\'s page through it');
});
