// A person's erasure by the core's runner (services/core/src/worker/erasureRunner.ts) on the real database, the masker's own rewrite of her
// names left in clear (services/masker/src/pipeline/clearNames.ts), each call through the masker's own reader and checks before its keys
// (services/masker/src/server/readers.ts; calls/erasure.ts, erasureRewrite), and its pieces' keys of her names (services/masker/src/tags/erasure.ts)
// under keys of the suite's own: her name of one word, which another's whole name holds as its first word, its last or one between, in a
// row of hers and in one of theirs, the rows' keys saying which names stand whole in clear there, as an ingest records them; the keys of her
// words beside another's; and a version in flight, each source its later stages send after her erasure authentic to the masker. Neither
// service's suite, since it runs both (.dependency-cruiser.cjs, core-reaches-no-masker). Every value is invented. Needs a server, as the
// suites of services/core/src/repositories/.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Database, DatabaseHandle } from '../../packages/db/src/index.ts';
import { whole } from '../../packages/identity-classes/src/testing/whole.ts';
import { sql } from 'drizzle-orm';
import { MASKER_CALL_MAX_BYTES, MAX_CONTENT_UNITS, STEP_PART_BYTES } from '../../packages/masker-wire/src/index.ts';
import { BRIEF_CALLER } from '../../services/core/src/ingest/document/brief.ts';
import { PASSAGE_UNITS } from '../../services/core/src/ingest/document/cut.ts';
import { codePoints } from '../../services/core/src/ingest/document/derived.ts';
import { SCHEMA_CALLER } from '../../services/core/src/ingest/document/schemaStep.ts';
import { runStageOne } from '../../services/core/src/ingest/document/stageOne.ts';
import { runStageThree } from '../../services/core/src/ingest/document/stageThree.ts';
import { runStageTwo } from '../../services/core/src/ingest/document/stageTwo.ts';
import { confirmErasure, readErasureProposal } from '../../services/core/src/repositories/personErasures.ts';
import { sessionProof } from '../../services/core/src/repositories/testing/classesWorld.ts';
import { everyRow, standingIn } from '../../services/core/src/repositories/testing/columnScan.ts';
import { aheadOf } from '../../services/core/src/repositories/testing/held.ts';
import { blobUnder } from '../../services/core/src/repositories/testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import {
    AT, claimed, derivedMasker, embedder, firstPorts, laterDoubles, laterPorts, passedUntil, receive, stageJob, stageKey, stageWorld, threadOf, throughStages, type LaterDoubles,
    type StageWorld,
} from '../../services/core/src/repositories/testing/stageWorld.ts';
import { createErasureRunner, type ErasureRunnerOptions } from '../../services/core/src/worker/erasureRunner.ts';
import { authenticated } from '../../services/masker/src/calls/derivedMask.ts';
import { erasureOthers, erasureRewrite, rewrittenText } from '../../services/masker/src/calls/erasure.ts';
import { createBooks } from '../../services/masker/src/calls/erasureBook.ts';
import { readingBook } from '../../services/core/src/masker/testing/readingBook.ts';
import { MaskerRefused } from '../../services/masker/src/calls/refusal.ts';
import { MAX_MODEL_TOKENS, contentTokens } from '../../services/masker/src/ner/tokens.ts';
import { othersRead } from '../../services/masker/src/pipeline/clearNames.ts';
import { readErasureOthers, readErasureRewrite } from '../../services/masker/src/server/readers.ts';
import { MOST_PIECES, erasureKey, erasureKeysOf, erasurePieceKeys, pieceKey, piecesOfWord } from '../../services/masker/src/tags/erasure.ts';
import { deriveTagKeys, forgetTagKeys } from '../../services/masker/src/tags/keys.ts';
import { maskedTextEntries } from '../../services/masker/src/tags/vocabulary.ts';
import { classesMasker } from '../identity/testing/classesMasker.ts';
import { TEST_CHANGE_OWNERS } from '../../services/core/src/repositories/testing/changeOwners.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const [HER, BO] = ['a1'.repeat(8), 'b2'.repeat(8)];
const tag = (of: string) => `[PERSON_${of}]`;

/** What the masker's own rewrite reaches once a call has passed every check it makes before its keys: no custody, the suite's keys stand for them. */
const PAST_ITS_CHECKS = new Error('the call passed the masker\'s checks before its keys');
const NO_CUSTODY = new Proxy({}, { get: () => { throw PAST_ITS_CHECKS; } }) as Parameters<typeof erasureRewrite>[1]['custody'];

/** The masker's calls of an erasure as a lesson counts them: its readings of the other names a text reads, its rewrites, and the bytes of the longest of each. */
type Calls = { calls: number; rewrites?: number; mostRead?: number; mostRewrite?: number };

/**
 * The masker's erasure calls with its own keys and rewrite under `keys`: her identities' erasure key and pieces' keys those of `hers`, a
 * dictionary sealed anew, sessions ended; each part of a reading of the other names a text reads held by its operation and read with its rewrite
 * (readingBook), each part and each rewrite counted in `read`.
 */
function masker(keys: ReturnType<typeof deriveTagKeys>, hers: string, read: Calls = { calls: 0 }): ErasureRunnerOptions['masker'] {
    const reading = readingBook((place, among) => whole(othersRead(place, keys, among)));
    return {
        async erasureHandles(request) {
            const given = new Set<string>();
            return { identities: request.identities.map((i) => ({ id: i.id, erasureKeys: erasureKeysOf(keys, { id: i.id, canonical: hers }), pieceKeys: erasurePieceKeys(keys, { id: i.id, canonical: hers }, given) })) };
        },
        async erasureRewrite(request) {
            assert.ok(request.others.every((key) => !request.erasureKeys.includes(key)), 'none of hers among the others, which the masker\'s reader refuses');
            // The call as the wire carries it, within the bytes the masker's server reads, read by the masker's own reader and its call up to its keys: what either
            // refuses, content_too_long among them, is its answer.
            const body = JSON.stringify(request);
            assert.ok(Buffer.byteLength(body) <= MASKER_CALL_MAX_BYTES, `a call of ${Buffer.byteLength(body)} bytes, past what the masker reads`);
            [read.rewrites, read.mostRewrite] = [(read.rewrites ?? 0) + 1, Math.max(read.mostRewrite ?? 0, Buffer.byteLength(body))];
            const given = readErasureRewrite(JSON.parse(body));
            if (given.staged === null) {
                await erasureRewrite(given, { custody: NO_CUSTODY, books: createBooks(() => 0), clock: () => 0, yieldToQuestions: async () => {} }, new AbortController().signal)
                    .catch((error: unknown) => { if (error !== PAST_ITS_CHECKS) throw error; });
            }
            const { texts, others } = reading.rewriting(request);
            return { texts: texts.map((place, i) => whole(rewrittenText(place, keys, new Set(request.erasureKeys), others(i), request.unkeyed)).answer) };
        },
        async erasureOthers(request) {
            // A registration as the masker's reader reads it, its texts held to their bound; a part's keys within STEP_PART_BYTES beside the rest of the call.
            const body = JSON.stringify(request);
            const beside = Buffer.byteLength(JSON.stringify({ ...request, keys: [] }));
            assert.ok(Buffer.byteLength(body) <= Math.min(STEP_PART_BYTES + beside, MASKER_CALL_MAX_BYTES) || request.part === 0, `a part of ${Buffer.byteLength(body)} bytes, past its bound`);
            assert.ok(Buffer.byteLength(body) <= MASKER_CALL_MAX_BYTES, `a call of ${Buffer.byteLength(body)} bytes, past what the masker reads`);
            const given = readErasureOthers(JSON.parse(body));
            if (given.part === 0) await erasureOthers(given, { custody: NO_CUSTODY, books: createBooks(() => 0), clock: () => 0, yieldToQuestions: async () => {} }, new AbortController().signal);
            [read.calls, read.mostRead] = [read.calls + 1, Math.max(read.mostRead ?? 0, Buffer.byteLength(body))];
            return reading.others(request);
        },
        async erasureReseal(request) {
            return { epoch: request.currentEpoch, dictionary: [Buffer.from(blobUnder(request.currentEpoch, 0xcd)).toString('base64url')], given: [] };
        },
        async erasureForget() {
            return { sessions: 0 };
        },
        ...classesMasker(),
    };
}

/** A write of one page through the route and its first stage, its names in clear the keys given, as the masker hands them: its document. */
async function written(w: StageWorld, content: string, erasureKeys: readonly string[], pieceKeys: readonly string[] = []): Promise<string> {
    const page = await receive(s, w, { content, erasureKeys, pieceKeys });
    const [first] = await claimed(s, [stageJob(page, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), first!)).kind, 'committed');
    await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    return page.documentId;
}

const textOf = async (w: StageWorld, documentId: string) => (await s.sql<{ text: string }[]>`SELECT text FROM core.passages
    WHERE project_id = ${w.projectId} AND document_id = ${documentId}`)[0]!.text;

// @lesson -- her name of one word inside another's whole name in clear, a row's keys saying that name stands whole there, is not hers:
// the other's name stays byte for byte, in a row of theirs as in one of hers, and in an app's name beside the project's names, her word its first,
// its last or one between, and her name standing alone is written [REDACTED]. Red with the runner's rewrite handing the masker no other name's key:
// "[REDACTED] Othmere"; and with an administrator's text rewritten beside none (storeErasure.ts, administeredAfter; erasureMaterial.ts, othersAmong): "Dara [REDACTED]".
test('her erasure leaves another\'s whole name in clear byte for byte, her name of one word its first word, its last or one between, in a row of theirs, in one of hers and in an app\'s name; her name alone is rewritten', async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(72));
    t.after(() => forgetTagKeys(keys));
    const names = ['velrin', 'velrin othmere', 'dara velrin', 'ama velrin toss'].map((canonical) => erasureKey(keys, canonical));
    const hers = await written(w, `TEST ${tag(HER)} wrote to Velrin Othmere, Dara Velrin and Ama Velrin Toss; Velrin signed.`, names);
    const theirs = await written(w, `TEST ${tag(BO)} signed as Velrin Othmere; copied to Dara Velrin, Ama Velrin Toss and Velrin.`, names);
    const { appId } = await stageKey(s, w);
    await s.sql`UPDATE core.apps SET name = 'TEST The agent of Velrin for Dara Velrin' WHERE app_id = ${appId}`;
    const proof = await sessionProof(s, w.owner, 'admin', AT.getTime());
    const proposal = await readErasureProposal(s.db, proof, w.projectId, HER);
    const erasureId = `era_${'c'.repeat(32)}`;
    await confirmErasure(s.db, proof, {
        projectId: w.projectId, erasureId, identity: HER, generation: proposal.generation, identities: [HER], at: AT.getTime() + 3_000,
        operation: { keyDigest: 'c'.repeat(64), fingerprint: 'f'.repeat(64) },
    }, TEST_CHANGE_OWNERS);
    const clock = { at: AT.getTime() + 10_000 };
    const runner = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: s.db } as DatabaseHandle, masker: masker(keys, 'velrin'), now: () => clock.at });
    t.after(() => runner.close());
    // The control: the erasure ended, a put-off of its step of the Spaces by an older snapshot passed again.
    await passedUntil(t, s, w.projectId, [erasureId], () => runner.pass(), clock);
    assert.equal(await textOf(w, hers), 'TEST [REDACTED] wrote to Velrin Othmere, Dara Velrin and Ama Velrin Toss; [REDACTED] signed.', 'her row');
    assert.equal(await textOf(w, theirs), `TEST ${tag(BO)} signed as Velrin Othmere; copied to Dara Velrin, Ama Velrin Toss and [REDACTED].`, 'their row');
    assert.equal((await s.sql<{ name: string }[]>`SELECT name FROM core.apps WHERE app_id = ${appId}`)[0]!.name, 'TEST The agent of [REDACTED] for Dara Velrin', 'an app\'s name');
});

// @lesson -- red with an administrator's text read and rewritten beside every name of the project's texts at once (erasureReading.ts, holdingHer;
// storeErasure.ts, administeredAfter; erasureMaterial.ts, othersAmong): past one call's bytes no call is read and her erasure never ends; red with a part's
// answer put in the place of the parts' before it ("Dara [REDACTED]"), her key or a word's handed among the names, which the masker refuses, or a part cut
// with the rest of its call uncounted (erasureRunner.ts, readPart).
test('her erasure in a project whose texts hold more names whole in clear than one call carries reads them in parts beside an app\'s name a reading finds her in, each within its bound, and leaves another\'s whole name there byte for byte', { timeout: 300_000 }, async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(74));
    t.after(() => forgetTagKeys(keys));
    // Another's name holding hers, its key on a row of the project that a lot reads before the rest; her key there too, and a word's.
    await written(w, `TEST ${tag(HER)} wrote to Dara Velrin and to Velrin.`, ['velrin', 'dara velrin'].map((canonical) => erasureKey(keys, canonical)), [pieceKey(keys, 'velrin')]);
    // More names whole in clear than one call carries, a thousand to a passage of a document of its own, which sorts last, each passage with a word's key.
    const rows = Math.ceil(MASKER_CALL_MAX_BYTES / (71 * 1_000)) + 1;
    const documentId = `doc_${'f'.repeat(32)}`;
    await s.db.transaction(async (tx) => {
        // Planted in one transaction, its statement as long as it takes, which no request's is.
        await tx.execute(sql`SET LOCAL statement_timeout = 0`);
        await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at,
            version_ticket, speaker, source, source_fingerprint, erasure_mark)
            VALUES (${w.projectId}, ${w.clusterId}, ${documentId}, 'subject', ${w.writer}, ${`pdf_${'f'.repeat(16)}`}, 1, 1, 1, now(), 1, 'person', 'document', ${'5e'.repeat(32)}, '{1,1,0}')`);
        await tx.execute(sql`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key, erasure_keys, piece_keys)
            SELECT ${w.projectId}, ${documentId}, 1, n, 1, 'TEST Names in clear.', false, pg_catalog.md5(${w.projectId} || '/' || ${w.clusterId}),
                ARRAY(SELECT 'ek1_' || pg_catalog.lpad(pg_catalog.to_hex(n::pg_catalog.int8 * 1000 + i), 64, '0') FROM pg_catalog.generate_series(0, 999) AS i),
                ARRAY['ec1_' || pg_catalog.lpad(pg_catalog.to_hex(n), 64, '0')]
            FROM pg_catalog.generate_series(1, ${rows}::pg_catalog.int4) AS n`);
        await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id) WHERE project_id = ${w.projectId} AND document_id = ${documentId}`);
    });
    // And a turn of a thread holding a name of its own in clear: a lot of a later table than the passages', which holds no name of the app's.
    await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed it?', row: { erasure_keys: [erasureKey(keys, 'oren velt')] } }]);
    const [{ bytes }] = await s.sql<Array<{ bytes: number }>>`SELECT sum(pg_catalog.octet_length(k) + 3)::int AS bytes FROM core.passages p, pg_catalog.unnest(p.erasure_keys) AS k
        WHERE p.project_id = ${w.projectId}`;
    assert.ok(bytes > MASKER_CALL_MAX_BYTES, `the control: ${bytes} bytes of names' keys`);
    const { appId } = await stageKey(s, w);
    await s.sql`UPDATE core.apps SET name = 'TEST The agent of Velrin for Dara Velrin' WHERE app_id = ${appId}`;
    const read = { calls: 0 };
    await erased(t, w, keys, 'velrin', 'e', s.db, read);
    assert.equal((await s.sql<{ name: string }[]>`SELECT name FROM core.apps WHERE app_id = ${appId}`)[0]!.name, 'TEST The agent of [REDACTED] for Dara Velrin', 'an app\'s name');
    assert.ok(read.calls >= 2 * Math.ceil(bytes / STEP_PART_BYTES), `the control: the names read in parts by the reading that found the app's name and by the rewrite, ${read.calls} calls`);
});

// @lesson -- red with a document's other names handed whole to each call that rewrites a text of it (storeErasure.ts, hersAmong; erasureReading.ts, holdingHer;
// erasureRunner.ts, narrowedOthers): past one call's bytes no rewrite is read and her erasure never ends; red with a text rewritten beside none of them ("Dara
// [REDACTED]"), and with every text of the document read for them, a call's worth of names in each of its calls.
test('her erasure in a document whose rows hold more names whole in clear than one call carries rewrites each of its texts that holds her beside the names its reading answers, each call within a part, and leaves another\'s whole name there byte for byte', { timeout: 300_000 }, async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(75));
    t.after(() => forgetTagKeys(keys));
    // Her passage, another's name holding hers in it, her key and its on its row; and, in its document, more names whole in clear than one call carries, a
    // thousand to a passage after hers, each passage with a word's key.
    const documentId = await written(w, `TEST ${tag(HER)} wrote to Dara Velrin and to Velrin.`, ['velrin', 'dara velrin'].map((canonical) => erasureKey(keys, canonical)),
        [pieceKey(keys, 'velrin')]);
    const rows = Math.ceil(MASKER_CALL_MAX_BYTES / (71 * 1_000)) + 1;
    await s.sql.begin(async (q) => {
        // Planted by the suite's own role in one transaction, no stage's transition around it, which no trigger then asks; as long as it takes.
        await q`SET LOCAL session_replication_role = replica`;
        await q`SET LOCAL statement_timeout = 0`;
        await q`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key, erasure_keys, piece_keys)
            SELECT p.project_id, p.document_id, p.version, p.ordinal + n, p.page, 'TEST Names in clear.', false, p.space_key,
                ARRAY(SELECT 'ek1_' || pg_catalog.lpad(pg_catalog.to_hex(n::pg_catalog.int8 * 1000 + i), 64, '0') FROM pg_catalog.generate_series(0, 999) AS i),
                ARRAY['ec1_' || pg_catalog.lpad(pg_catalog.to_hex(n), 64, '0')]
            FROM core.passages p, pg_catalog.generate_series(1, ${rows}::int4) AS n WHERE p.project_id = ${w.projectId} AND p.document_id = ${documentId}`;
        await q`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id) WHERE project_id = ${w.projectId} AND document_id = ${documentId}`;
    });
    const [{ bytes }] = await s.sql<Array<{ bytes: number }>>`SELECT sum(pg_catalog.octet_length(k) + 3)::int AS bytes FROM core.passages p, pg_catalog.unnest(p.erasure_keys) AS k
        WHERE p.project_id = ${w.projectId} AND p.document_id = ${documentId}`;
    assert.ok(bytes > MASKER_CALL_MAX_BYTES, `the control: ${bytes} bytes of names' keys in her document`);
    const read: Calls = { calls: 0 };
    const started = performance.now();
    await erased(t, w, keys, 'velrin', 'b', s.db, read);
    const ms = Math.round(performance.now() - started);
    const [hers] = await passagesOf(w, documentId);
    assert.equal(hers!.text, 'TEST [REDACTED] wrote to Dara Velrin and to [REDACTED].', 'her passage, another\'s whole name in it left byte for byte');
    console.log(JSON.stringify({ lesson: 'a document past a call', keyBytes: bytes, names: rows * 1_000 + 1, ms, ...read }));
    const parts = Math.ceil(bytes / STEP_PART_BYTES);
    // Read twice, her passage at the erasure of her rows and again at the reading of the texts after it, each a part a call; no other text of it read.
    assert.ok(read.calls >= 2 * parts && read.calls <= 2 * (parts + 1), `the document's names read in parts for her passage alone, ${read.calls} calls`);
    assert.ok(read.mostRead! <= STEP_PART_BYTES + 64 * 1_024 && read.mostRewrite! <= STEP_PART_BYTES, `each call within a part: ${read.mostRead} and ${read.mostRewrite} bytes`);
});

/** Her erasure of `hers`, confirmed by the project's owner, run by the runner on `db` and the masker's calls under `keys` until it ends; `id`, a hex character, its own. */
async function erased(t: TestContext, w: StageWorld, keys: ReturnType<typeof deriveTagKeys>, hers: string, id = 'd', db: Database = s.db, read?: Calls): Promise<void> {
    const proof = await sessionProof(s, w.owner, 'admin', AT.getTime());
    const proposal = await readErasureProposal(s.db, proof, w.projectId, HER);
    const erasureId = `era_${id.repeat(32)}`;
    await confirmErasure(s.db, proof, {
        projectId: w.projectId, erasureId, identity: HER, generation: proposal.generation, identities: [HER], at: AT.getTime() + 3_000,
        operation: { keyDigest: id.repeat(64), fingerprint: 'f'.repeat(64) },
    }, TEST_CHANGE_OWNERS);
    const clock = { at: AT.getTime() + 10_000 };
    const runner = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db } as DatabaseHandle, masker: masker(keys, hers, read), now: () => clock.at });
    t.after(() => runner.close());
    await passedUntil(t, s, w.projectId, [erasureId], () => runner.pass(), clock);
}

/** A document's passages, each its text and its lists of keys, in order. */
const passagesOf = (w: StageWorld, documentId: string) => s.sql<{ text: string; erasure_keys: string[]; piece_keys: string[] }[]>`SELECT text, erasure_keys,
    piece_keys FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${documentId} ORDER BY ordinal`;

// @lesson -- her handles' pieces' keys as the masker answers them, MOST_PIECES for her name of two words, meet no word of another's: a
// person sharing no word with her keeps every row whole, and his words' keys in a row of hers stay where hers go. Red with a padding key
// that a word of his gives (services/masker/src/tags/erasure.ts, paddingKey): the row of hers loses that word's key.
test('her erasure, her handles\' pieces\' keys MOST_PIECES as the masker answers them: a person sharing no word with her keeps his row whole and his words\' keys in a row of hers, from which her words\' keys go', async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(73));
    t.after(() => forgetTagKeys(keys));
    const [hers, his] = [['odalys', 'quenfeld'], ['brannoc', 'velt']].map((words) => words.map((word) => pieceKey(keys, word)));
    // Words of names partly under a tag stand in clear with their pieces' keys alone, as a masking hands them.
    const mine = await written(w, `TEST ${tag(HER)} met Brannoc and Velt; Odalys and Quenfeld signed.`, [], [...hers!, ...his!]);
    const theirs = await written(w, `TEST ${tag(BO)} met Brannoc and Velt.`, [], his!);
    const before = await passagesOf(w, theirs);
    const answered = erasurePieceKeys(keys, { id: HER, canonical: 'odalys quenfeld' }, new Set());
    assert.equal(answered.length, MOST_PIECES, 'the control: her handles\' keys');
    await erased(t, w, keys, 'odalys quenfeld');
    assert.deepEqual(await passagesOf(w, theirs), before, 'his row whole');
    assert.deepEqual((await passagesOf(w, mine)).map((p) => [p.text, p.erasure_keys, [...p.piece_keys].sort()]),
        [['TEST [REDACTED] met Brannoc and Velt; Odalys and Quenfeld signed.', [], [...his!].sort()]], 'his words\' keys stay in hers, hers go');
});

/**
 * A lease's later stages, the model writing her name in its brief and in its record where what it is shown holds it: every source held to the
 * masker's own check of a source's entries (calls/derivedMask.ts, authenticated), each text's entries the masker's of it, her name's keys with
 * each that holds it.
 */
function leaseDoubles(keys: ReturnType<typeof deriveTagKeys>, name: string, its: { readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[] },
    participants: ReadonlyArray<{ readonly tag: string; readonly role: string }> = []): LaterDoubles {
    const base = laterDoubles([]);
    const inner = derivedMasker({ vocabulary: (text) => maskedTextEntries(keys, text).vocabulary.entries, keys: { [name]: its } });
    const lease = (caller: string, prompt: string): unknown => {
        if (caller.startsWith(BRIEF_CALLER)) {
            return { title: 'TEST Lease', kind: 'lease', summary: `TEST ${prompt.includes(name) ? name : 'The tenant'} signed the lease.`, parties: [], defined_terms: [], sections: ['TEST Term'], period: null, attribution: [] };
        }
        if (caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [] };
        return { passages: [], records: [{ type: 'event', fields: { name: 'TEST signing', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
            participants, statement: prompt.includes(name) ? `TEST ${name} signed the lease at noon.` : 'TEST The lease ended at noon.', evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [] }] };
    };
    return {
        ...base, model: { ...base.model, model: { completeJson: async (call) => lease(call.caller, call.prompt) } },
        masker: { ...inner, async derivedMask(request) { authenticated(request.source, keys); return inner.derivedMask(request); } },
    };
}

/** What a stage ended as: its outcome, or the masker's refusal that stopped it. */
const endOf = (stage: Promise<{ readonly kind: string }>): Promise<string> => stage.then(({ kind }) => kind, (error: unknown) => (error instanceof MaskerRefused ? error.code : Promise.reject(error)));

// @lesson -- a version an erasure rewrote in clear between two of its stages ends without her: each source its later stages send is authentic
// to the masker's own check. Red with the erasure dropping the rewritten texts' unit, or leaving out what the page's other passages or the
// brief's other texts show: source_unauthentic, the version stopped at that stage.
for (const stage of [2, 3] as const) {
    test(`a version whose texts her erasure rewrote in clear before its stage ${stage} runs its later stages to their commits, every source of theirs authentic to the masker, her name in none`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(74));
        t.after(() => forgetTagKeys(keys));
        const name = 'Velrin Othmere';
        const its = { erasureKeys: [erasureKey(keys, 'velrin othmere')], pieceKeys: ['velrin', 'othmere'].map((word) => pieceKey(keys, word)) };
        const content = `TEST ${tag(HER)} wrote that ${name} signed the lease, ${'thrennvale'.repeat(28)}.\n\nTEST The lease ended at noon.`;
        const shown = maskedTextEntries(keys, content);
        const page = await receive(s, w, { content, ...its, vocabulary: shown.vocabulary.entries, uncounted: shown.uncounted });
        const doubles = leaseDoubles(keys, name, its);
        const next = await throughStages(s, w, page, stage, doubles);
        const holding = async () => (await s.sql<{ text: string }[]>`SELECT text FROM core.passages WHERE project_id = ${w.projectId} AND strpos(text, 'Velrin') > 0
            UNION ALL SELECT brief::text FROM core.documents WHERE project_id = ${w.projectId} AND strpos(brief::text, 'Velrin') > 0`).length;
        assert.equal(await holding(), stage === 2 ? 1 : 2, 'the control: her name in clear in the page, and in its brief once written');
        await erased(t, w, keys, 'velrin othmere', String(stage));
        assert.equal(await holding(), 0);
        const before = doubles.masker.calls.length;
        if (stage === 2) {
            // The model reads the page as the erasure left it, and writes no name it does not show.
            const rewritten = leaseDoubles(keys, 'The tenant', { erasureKeys: [], pieceKeys: [] });
            assert.equal(await endOf(runStageTwo(laterPorts(w, s.db, rewritten), next)), 'committed');
            const [three] = await claimed(s, [stageJob(page, 3)]);
            assert.equal(await endOf(runStageThree(laterPorts(w, s.db, rewritten), three!)), 'committed');
            assert.ok(rewritten.masker.calls.some((call) => call.source.texts.some((text) => text.includes('[REDACTED] signed the lease'))), 'the control: the rewritten passage, a source');
        } else {
            assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), next)), 'committed');
            const sent = doubles.masker.calls.slice(before).flatMap((call) => call.source.texts);
            assert.ok(sent.includes('TEST [REDACTED] signed the lease.') && sent.includes('TEST The lease ended at noon.'), 'the control: the rewritten brief and the page\'s other passage, sources');
        }
        assert.equal(await holding(), 0);
    });
}

/**
 * Names of hers, each as a page writes it, and its canonical; in a script that writes no space between words, what the page writes against its first
 * word and against its last.
 */
const NAMES_WRITTEN: ReadonlyArray<readonly [string, string, string?, string?]> = [
    ['Zelvian Corvaux', 'zelvian corvaux'],
    ['Zelvi\u00e1n d\u2019Orsay-Corvaux', 'zelvian dorsay corvaux'],
    ['\u0410\u043b\u0435\u0432\u0442\u0438\u043d\u0430 \u041f\u0435\u0442\u0440\u043e\u0432\u0430', '\u0430\u043b\u0435\u0432\u0442\u0438\u043d\u0430 \u043f\u0435\u0442\u0440\u043e\u0432\u0430'],
    ['\u0395\u03bb\u03ad\u03bd\u03b7 \u039c\u03b1\u03c1\u03ba\u03ac\u03ba\u03b7', '\u03b5\u03bb\u03b5\u03bd\u03b7 \u03bc\u03b1\u03c1\u03ba\u03b1\u03ba\u03b7'],
    ['\u05d3\u05e0\u05d4 \u05e2\u05de\u05d9', '\u05d3\u05e0\u05d4 \u05e2\u05de\u05d9'],
    ['\u0633\u0644\u0645\u0649 \u0639\u0644\u064a', '\u0633\u0644\u0645\u0649 \u0639\u0644\u064a'],
    ['\uae40 \ubbfc\uc11c', '\uae40 \ubbfc\uc11c'],
    ['\u0905\u0928\u0940\u0924\u093e \u0930\u093e\u0935', '\u0905\u0928\u0924 \u0930\u0935'],
    ['\u7c7e\u5c71 \u6f84\u9999', '\u7c7e\u5c71 \u6f84\u9999', '\u62c5\u5f53\u306f', '\u3055\u3093\u3067\u3059\u3002'],
    ['\u3075\u3086\u306e \u3042\u304a\u3044', '\u3075\u3086\u306e \u3042\u304a\u3044', '\u308f\u305f\u3057\u306f', '\u3067\u3059\u3002'],
    ['\u949f \u5c9a\u6eaa', '\u949f \u5c9a\u6eaa', '\u8054\u7cfb\u4eba', '\u5728\u5317\u4eac\u5de5\u4f5c\u3002'],
    ['\u0e27\u0e34\u0e20\u0e32 \u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c', '\u0e27\u0e20\u0e32 \u0e27\u0e23\u0e19\u0e17', '\u0e04\u0e38\u0e13', '\u0e17\u0e33\u0e07\u0e32\u0e19\u0e17\u0e35\u0e48\u0e1a\u0e49\u0e32\u0e19'],
];
/** A line of `length` characters, in words of five. */
const filled = (length: number): string => Array.from({ length: Math.ceil(length / 6) }, (_, i) => `w${(i % 1_000).toString().padStart(4, '0')}`).join(' ').slice(0, length).replace(/ $/u, '.');
/**
 * How a page's own layout leaves a name in two passages, its first word at the end of one and the rest at the start of the next: the page that does it, `given` the first word and `rest` the rest.
 */
const CUTS: Readonly<Record<string, (given: string, rest: string) => string>> = {
    'a line past the passages\' bound, at a space of it': (given, rest) => `${filled(PASSAGE_UNITS - codePoints(given) - 1)} ${given} ${rest} signed the lease at noon.`,
    'lines that fill a passage, at the end of one': (given, rest) => `${filled(PASSAGE_UNITS - codePoints(given) - 9)} ${given}\n${rest} signed the lease at noon.`,
    'a blank line': (given, rest) => `TEST The lease of March was read to ${given}\n\n${rest} signed the lease at noon.`,
    'a table, at the end of a line of its': (given, rest) => `TEST The list of March.\n\nNo | Given name\n7 | ${given}\n${rest} | Desk 12`,
};

// @lesson -- red with each passage read by the masker alone (services/core/src/ingest/document/cut.ts, placesOf; storeErasure.ts, hersAmong, placeOf): the erasure ended with both halves
// of her name readable and no key of hers left on either; red with the page's unit left as it was, or a half's entries among the other's: a later stage refused source_unauthentic. The cut
// and the script vary: no half is told by its place, its length or its letters. Red with a word of a script that writes no space between words read whole (packages/masker-wire,
// erasureText.ts, unitsOf): a half written against other letters of it stayed in clear.
for (const [n, [cut, page]] of Object.entries(CUTS).entries()) {
    test(`a name of hers that ${cut} leaves in two passages, her key on both, goes from both, in any script, and the stages to come end, each source of theirs authentic to the masker`, async (t: TestContext) => {
        const keys = deriveTagKeys(new Uint8Array(32).fill(90 + n));
        t.after(() => forgetTagKeys(keys));
        for (const [i, [name, canonical, lead = '', tail = '']] of NAMES_WRITTEN.entries()) {
            const w = await stageWorld(s);
            const [given, rest] = [name.slice(0, name.indexOf(' ')), name.slice(name.indexOf(' ') + 1)];
            const its = { erasureKeys: [erasureKey(keys, canonical)], pieceKeys: [...new Set(canonical.split(' ').flatMap((word) => piecesOfWord(word)))].map((piece) => pieceKey(keys, piece)) };
            const content = page(`${lead}${given}`, `${rest}${tail}`);
            const shown = maskedTextEntries(keys, content);
            // Her identity, as another document of hers registered it.
            await written(w, `TEST ${tag(HER)} called at nine.`, []);
            const received = await receive(s, w, { content, ...its, vocabulary: shown.vocabulary.entries, uncounted: shown.uncounted });
            const two = await throughStages(s, w, received, 2, laterDoubles([]));
            const before = await passagesOf(w, received.documentId);
            const halves = before.filter((p) => p.text.includes(given) || p.text.includes(rest));
            const inTable = cut.startsWith('a table');
            assert.equal(halves.length, inTable ? 1 : 2, `the control: ${name} in two passages, or on two lines of one: ${before.map((p) => p.text.slice(-40)).join(' / ')}`);
            assert.ok(halves.every((p) => p.erasure_keys.includes(its.erasureKeys[0]!)), 'the control: her key on each');
            await erased(t, w, keys, canonical, i.toString(16));
            const after = await passagesOf(w, received.documentId);
            assert.deepEqual(after.map((p) => p.text), before.map((p) => p.text.replace(given, '[REDACTED]').replace(rest, '[REDACTED]')), `${name}: every other character as it was`);
            assert.deepEqual(after.flatMap((p) => [...p.erasure_keys, ...p.piece_keys]), [], name);
            assert.deepEqual(await standingIn(s, [given, rest], w.projectId), [], `${name}: in no column`);
            const doubles = leaseDoubles(keys, 'The tenant', { erasureKeys: [], pieceKeys: [] });
            assert.equal(await endOf(runStageTwo(laterPorts(w, s.db, doubles), two)), 'committed', name);
            const [three] = await claimed(s, [stageJob(received, 3)]);
            assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), three!)), 'committed', name);
            const sent = doubles.masker.calls.flatMap((call) => call.source.texts);
            assert.ok(after.filter((p) => p.text.includes('[REDACTED]')).every((p) => sent.includes(p.text)), `${name}: the control: each rewritten passage a source of a later stage`);
        }
    });
}

/** Names of hers in scripts that write no space between words, each its canonical, and a page that writes it inside words: at a word's start, in one, at its end. */
const RUNS: ReadonlyArray<readonly [string, string, string]> = [
    ['\u949f\u5c9a\u6eaa', '\u949f\u5c9a\u6eaa', 'TEST \u949f\u5c9a\u6eaa\u5728\u5317\u4eac\u5de5\u4f5c\u3002\u6211\u4eec\u7684\u540c\u4e8b\u949f\u5c9a\u6eaa\u5f88\u5fd9\u3002\u4eca\u5929\u6765\u7684\u662f\u949f\u5c9a\u6eaa\u3002'],
    ['\u7c7e\u5c71\u6f84\u9999', '\u7c7e\u5c71\u6f84\u9999', 'TEST \u7c7e\u5c71\u6f84\u9999\u3055\u3093\u306f\u6771\u4eac\u306b\u4f4f\u3093\u3067\u3044\u307e\u3059\u3002\u55b6\u696d\u90e8\u306e\u7c7e\u5c71\u6f84\u9999\u3055\u3093\u304c\u6765\u305f\u3002\u62c5\u5f53\u306f\u7c7e\u5c71\u6f84\u9999\u3002'],
    ['\u3075\u3086\u306e', '\u3075\u3086\u306e', 'TEST \u3075\u3086\u306e\u3061\u3083\u3093\u306f\u306d\u3053\u304c\u3059\u304d\u3002\u304d\u306e\u3046\u3075\u3086\u306e\u3068\u3042\u3063\u305f\u3002\u308f\u305f\u3057\u306f\u3075\u3086\u306e\u3002'],
    ['\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c', '\u0e27\u0e20\u0e32\u0e27\u0e23\u0e19\u0e17', 'TEST \u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c\u0e17\u0e33\u0e07\u0e32\u0e19\u0e17\u0e35\u0e48\u0e1a\u0e49\u0e32\u0e19 \u0e04\u0e38\u0e13\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c\u0e17\u0e33\u0e07\u0e32\u0e19 \u0e1c\u0e39\u0e49\u0e08\u0e31\u0e14\u0e01\u0e32\u0e23\u0e04\u0e37\u0e2d\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c'],
];

// @lesson -- red with a word of a script that writes no space between words read whole (packages/masker-wire, erasureText.ts, unitsOf; services/masker/src/
// pipeline/clearNames.ts, rewriteClearNames): her erasure ended done with her name in clear inside words of it, at a word's start, in one or at its end, in a
// passage her key was on and was taken off, and in one no key of hers was on.
for (const [n, [name, canonical, content]] of RUNS.entries()) {
    test(`her name inside words of a script that writes no space between words goes with her, at a word's start, in one or at its end, her key on its passage or none: ${canonical}`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(140 + n));
        t.after(() => forgetTagKeys(keys));
        const its = { erasureKeys: [erasureKey(keys, canonical)], pieceKeys: piecesOfWord(canonical).map((piece) => pieceKey(keys, piece)) };
        await written(w, `TEST ${tag(HER)} called at nine.`, []);
        const keyed = await written(w, content, its.erasureKeys, its.pieceKeys);
        const unkeyed = await written(w, content, []);
        assert.ok((await passagesOf(w, keyed))[0]!.erasure_keys.includes(its.erasureKeys[0]!), 'the control: her key on the passage');
        await erased(t, w, keys, canonical, n.toString(16));
        for (const [document, what] of [[keyed, 'her key on it'], [unkeyed, 'no key of hers on it']] as const) {
            assert.deepEqual((await passagesOf(w, document)).map((p) => [p.text, p.erasure_keys, p.piece_keys]), [[content.replaceAll(name, '[REDACTED]'), [], []]], what);
        }
        assert.deepEqual(await standingIn(s, [name], w.projectId), [], 'in no column');
    });
}

/** Her name's canonical and its other writing's; a form that writes it with a space between its words and prose that writes it without; each rewritten. */
const WRITTEN_TWICE: ReadonlyArray<readonly [string, string, readonly [string, string], readonly [string, string]]> = [
    ['\u7c7e\u5c71 \u6f84\u9999', '\u7c7e\u5c71\u6f84\u9999', ['TEST \u6c0f\u540d\uff1a\u7c7e\u5c71\u3000\u6f84\u9999', 'TEST \u7c7e\u5c71\u6f84\u9999\u3055\u3093\u306f\u6771\u4eac\u306b\u4f4f\u3093\u3067\u3044\u307e\u3059\u3002'], ['TEST \u6c0f\u540d\uff1a[REDACTED]', 'TEST [REDACTED]\u3055\u3093\u306f\u6771\u4eac\u306b\u4f4f\u3093\u3067\u3044\u307e\u3059\u3002']],
    ['\u949f\u5c9a\u6eaa', '\u949f \u5c9a\u6eaa', ['TEST \u8054\u7cfb\u4eba\uff1a\u949f\u3000\u5c9a\u6eaa', 'TEST \u949f\u5c9a\u6eaa\u5728\u5317\u4eac\u5de5\u4f5c\u3002'], ['TEST \u8054\u7cfb\u4eba\uff1a[REDACTED]', 'TEST [REDACTED]\u5728\u5317\u4eac\u5de5\u4f5c\u3002']],
];

// @lesson -- red with her keys of a name of a script that writes no space between words its canonical's alone (services/masker/src/tags/erasure.ts,
// erasureKeysOf), or a stretch's canonical read as written alone (pipeline/clearNames.ts, rewriteClearNames): her erasure ended done, the writing her
// canonical does not hold in clear, in a row her key was on, in one no key was on, and in one the masking keyed by that writing. Where hers is the
// joined writing, the spaced one's key, an identity the masking minted of its own, stays on its row: no key of hers can say where its space stands.
for (const [n, [canonical, other, texts, after]] of WRITTEN_TWICE.entries()) {
    test(`her name of a script that writes no space between words goes from a form that writes it with a space and from prose without, whichever her canonical holds: ${canonical}`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(160 + n));
        t.after(() => forgetTagKeys(keys));
        const [hers, theirs] = [erasureKey(keys, canonical), erasureKey(keys, other)];
        const spaced = canonical.includes(' ');
        await written(w, `TEST ${tag(HER)} called at nine.`, []);
        const documents = [await written(w, texts[0], [spaced ? hers : theirs]), await written(w, texts[1], [spaced ? theirs : hers]), await written(w, texts[0], []), await written(w, texts[1], [])];
        await erased(t, w, keys, canonical, (10 + n).toString(16));
        for (const [i, document] of documents.entries()) {
            const what = `${i % 2 === 0 ? 'the form' : 'the prose'}, ${i < 2 ? 'keyed' : 'no key on it'}`;
            assert.deepEqual((await passagesOf(w, document)).map((p) => [p.text, p.erasure_keys, p.piece_keys]), [[after[i % 2]!, i === 0 && !spaced ? [theirs] : [], []]], what);
        }
    });
}

// @lesson -- red with two units of one word read as joined by nothing plain (services/masker/src/pipeline/clearNames.ts, rewriteClearNames, plain): another's
// whole name inside a word of a script that writes no space between words, the row's keys saying it stands whole there, lost the name of hers inside it.
test('her erasure leaves another\'s whole name inside a word of a script that writes no space between words byte for byte, her name its start, its end or inside it, in a row of hers and in one of theirs; her name alone goes', async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(150));
    t.after(() => forgetTagKeys(keys));
    const names = ['\u5c9a\u6eaa', '\u949f\u5c9a\u6eaa', '\u5c9a\u6eaa\u660e', '\u53f6\u5c9a\u6eaa\u534e'].map((canonical) => erasureKey(keys, canonical));
    const hers = await written(w, `TEST ${tag(HER)}\u7ed9\u949f\u5c9a\u6eaa\u3001\u5c9a\u6eaa\u660e\u548c\u53f6\u5c9a\u6eaa\u534e\u5199\u4fe1\uff1b\u5c9a\u6eaa\u7b7e\u4e86\u5b57\u3002`, names);
    const theirs = await written(w, `TEST ${tag(BO)}\u7b7e\u540d\u4e3a\u949f\u5c9a\u6eaa\uff1b\u6284\u9001\u5c9a\u6eaa\u660e\u3001\u53f6\u5c9a\u6eaa\u534e\u548c\u5c9a\u6eaa\u3002`, names);
    await erased(t, w, keys, '\u5c9a\u6eaa', '9');
    assert.equal(await textOf(w, hers), 'TEST [REDACTED]\u7ed9\u949f\u5c9a\u6eaa\u3001\u5c9a\u6eaa\u660e\u548c\u53f6\u5c9a\u6eaa\u534e\u5199\u4fe1\uff1b[REDACTED]\u7b7e\u4e86\u5b57\u3002', 'her row');
    assert.equal(await textOf(w, theirs), `TEST ${tag(BO)}\u7b7e\u540d\u4e3a\u949f\u5c9a\u6eaa\uff1b\u6284\u9001\u5c9a\u6eaa\u660e\u3001\u53f6\u5c9a\u6eaa\u534e\u548c[REDACTED]\u3002`, 'their row');
});

/**
 * A document of a first line and `lines` lines of a table, its pages each as full as the content's units and the model's tokens let it
 * be (MAX_CONTENT_UNITS, MAX_MODEL_TOKENS), through the route and its first stage, `keys` the first page's: its document.
 */
async function paged(w: StageWorld, first: string, line: (i: number) => string, lines: number, keys: { readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[] },
    source: string): Promise<string> {
    const texts: string[] = [];
    let page = first;
    for (let i = 0; i < lines; i++) {
        const next = `${page}\n${line(i)}`;
        if (next.length <= MAX_CONTENT_UNITS && contentTokens(next) <= MAX_MODEL_TOKENS) {
            page = next;
        } else {
            texts.push(page);
            page = line(i);
        }
    }
    texts.push(page);
    assert.ok(texts.every((text) => text.length <= MAX_CONTENT_UNITS && contentTokens(text) <= MAX_MODEL_TOKENS), 'the control: each page within the content\'s units and the model\'s tokens');
    let last;
    for (const [i, content] of texts.entries()) {
        last = await receive(s, w, { content, ...(i === 0 ? keys : {}), page: { sourceDoc: `pdf_${source.repeat(16)}`, number: i + 1, version: `4${source}`.repeat(16), pages: `1-${texts.length}` } });
    }
    const [stage] = await claimed(s, [stageJob(last!, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), stage!)).kind, 'committed');
    await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    return last!.documentId;
}

// @lesson -- red with the words beside a passage bounded in words alone (services/core/src/ingest/document/cut.ts, placesOf): a document whose pages each hold what the
// masker reads of a content, but whose lines hold words of 1,600 characters, goes to the masker a passage at a time with 24,029 characters beside it, past one text of
// the wire; the masker refuses it content_too_long at every try, and her erasure never ends, every later one of the project waiting behind it.
test('her erasure ends in a project whose documents hold words of thousands of characters, every page within the content\'s units and the model\'s tokens: a ledger of hexadecimal tokens her key names, and a table in a script written without spaces that no key names; her name goes from both, another\'s beside it stays whole', async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(81));
    t.after(() => forgetTagKeys(keys));
    const hers = 'zelvian corvaux';
    const its = { erasureKeys: [erasureKey(keys, hers)], pieceKeys: [...new Set(hers.split(' ').flatMap((word) => piecesOfWord(word)))].map((piece) => pieceKey(keys, piece)) };
    const hex = (length: number, seed: number) => Array.from({ length }, (_, i) => ((i * 7 + seed) % 16).toString(16)).join('');
    const unspaced = (length: number, seed: number) => Array.from({ length }, (_, i) => String.fromCodePoint(0x0e01 + ((i * 7 + seed) % 46))).join('');
    // Her identity, as another document of hers registered it.
    await written(w, `TEST ${tag(HER)} called at nine.`, []);
    const documents = [
        await paged(w, 'TEST The ledger Zelvian Corvaux kept with Brannoc Velrin.', (i) => `${hex(1_600, i)} | ${hex(1_600, i + 1)}`, 9, its, 'c'),
        await paged(w, 'TEST The minutes Zelvian Corvaux signed with Brannoc Velrin.', (i) => `${unspaced(1_500, i)} | ${unspaced(1_500, i + 1)}`, 9, { erasureKeys: [], pieceKeys: [] }, 'd'),
    ];
    const before = await Promise.all(documents.map((documentId) => passagesOf(w, documentId)));
    assert.ok(before.every((passages) => passages.length > 4 && passages.slice(1).every((p) => p.text.split(/ \| |\n/u).every((word) => word.length >= 1_500))), 'the control: tables of long words after her line');
    await erased(t, w, keys, hers, 'e');
    for (const [i, documentId] of documents.entries()) {
        assert.deepEqual((await passagesOf(w, documentId)).map((p) => p.text), before[i]!.map((p) => p.text.replace('Zelvian Corvaux', '[REDACTED]')), `document ${i + 1}: every other character as it was`);
    }
    assert.match((await passagesOf(w, documents[0]!))[0]!.text, /^TEST The ledger \[REDACTED\] kept with Brannoc Velrin\.$/u);
    assert.deepEqual(await standingIn(s, ['Zelvian', 'Corvaux'], w.projectId), [], 'in no column');
});

// @lesson -- a name no masking read stands in clear with no key. In a document a row of which holds her name by its key it goes with her all the
// same, another's whole name beside it left whole where its own document says one, each text vouched for by its unit. Red with the page's other
// passages read as they stand; and red with what the masker answered of a text handed back for another document's names (storeErasure.ts, remembering).
test('a passage beside the one her erasure rewrote, her name in clear in it and no key of it, is rewritten too, another\'s whole name left whole, each word vouched for by the page\'s unit', async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(75));
    t.after(() => forgetTagKeys(keys));
    const [hers, other] = ['velrin', 'velrin othmere'].map((canonical) => erasureKey(keys, canonical));
    const content = `TEST ${tag(HER)} wrote that Velrin signed for Velrin Othmere.\n\nTEST The clerk read Velrin and Velrin Othmere aloud.`;
    const page = await receive(s, w, { content, erasureKeys: [hers!, other!], vocabulary: maskedTextEntries(keys, content).vocabulary.entries });
    await throughStages(s, w, page, 2, laterDoubles([]));
    const unnamed = await receive(s, w, { content: `TEST ${tag(HER)} wrote that Velrin signed.\n\nTEST The clerk read Velrin and Velrin Othmere aloud.`, erasureKeys: [hers!] });
    const [stage] = await claimed(s, [stageJob(unnamed, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), stage!)).kind, 'committed');
    await s.sql`UPDATE core.passages SET erasure_keys = '{}', piece_keys = '{}' WHERE project_id = ${w.projectId} AND ordinal = 2`;
    await erased(t, w, keys, 'velrin', '5');
    const texts = (await passagesOf(w, page.documentId)).map((p) => p.text);
    assert.deepEqual(texts, ['TEST [REDACTED] wrote that [REDACTED] signed for Velrin Othmere.', 'TEST The clerk read [REDACTED] and Velrin Othmere aloud.']);
    assert.deepEqual((await passagesOf(w, unnamed.documentId)).map((p) => p.text), ['TEST [REDACTED] wrote that [REDACTED] signed.', 'TEST The clerk read [REDACTED] and [REDACTED] Othmere aloud.'],
        'a document that names no other whole');
    const [unit] = await s.sql<{ entries: string[] }[]>`SELECT entries || uncounted AS entries FROM core.vocabulary_units WHERE project_id = ${w.projectId} AND document_id = ${page.documentId} AND page = 1`;
    assert.doesNotThrow(() => authenticated({ texts, macs: [unit!.entries], macOf: [0, 0] }, keys));
});

/** A document brought through its three stages, whose one record has Bo as its tenant, then `plant`ed with a name in a text of it alone. */
const leased = (plant: (w: StageWorld, documentId: string) => Promise<unknown>) => async (w: StageWorld, keys: ReturnType<typeof deriveTagKeys>): Promise<void> => {
    const content = `TEST ${tag(BO)} signed the lease at noon.`;
    const page = await receive(s, w, { content, vocabulary: maskedTextEntries(keys, content).vocabulary.entries });
    const doubles = leaseDoubles(keys, 'The tenant', { erasureKeys: [], pieceKeys: [] }, [{ tag: tag(BO), role: 'tenant' }]);
    assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, page, 3, doubles))), 'committed');
    await plant(w, page.documentId);
};
const bookPage = (w: StageWorld, number: number, content: string) => receive(s, w, { content, page: { sourceDoc: `pdf_${'b'.repeat(16)}`, number, version: '4b'.repeat(16), pages: '1-2' } });
/** Another's whole name that holds hers, Zelvian Corvaux, whole in clear. */
const DARA = 'Dara Zelvian Corvaux';
/** Where her name may stand with no masking having read it, each in a text of the project no handle of hers names: what plants it there, alone. */
const UNREAD: Readonly<Record<string, (w: StageWorld, keys: ReturnType<typeof deriveTagKeys>) => Promise<unknown>>> = {
    'a Space\'s name': (w) => s.sql`UPDATE core.clusters SET cluster_name = 'TEST The yard of Zelvian Corvaux' WHERE project_id = ${w.projectId}`,
    'a Space\'s description': (w) => s.sql`UPDATE core.clusters SET description = 'TEST Kept by Zelvian Corvaux since the spring.' WHERE project_id = ${w.projectId}`,
    'the project\'s name': (w) => s.sql`UPDATE core.projects SET project_name = 'TEST The leases of Zelvian Corvaux' WHERE project_id = ${w.projectId}`,
    'an app\'s name': async (w) => s.sql`UPDATE core.apps SET name = 'TEST The agent of Zelvian Corvaux' WHERE app_id = ${(await stageKey(s, w)).appId}`,
    'a key\'s name': async (w) => s.sql`UPDATE core.api_keys SET name = 'TEST The key of Zelvian Corvaux' WHERE key_id = ${(await stageKey(s, w)).keyId}`,
    'a passage': (w) => written(w, 'TEST Zelvian Corvaux signed the lease.', []),
    'two passages of a page, half in each': (w) => written(w, 'TEST The lease was read to Zelvian\n\nCorvaux signed it.', []),
    'two pages of a document, half in each': async (w) => {
        await bookPage(w, 1, 'TEST The book of the yard was kept by Zelvian');
        const last = await bookPage(w, 2, 'Corvaux until the spring.');
        const [first] = await claimed(s, [stageJob(last, 1)]);
        assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), first!)).kind, 'committed');
        await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    },
    'two cells of a table': (w) => written(w, 'No | Given name | Surname\n7 | Zelvian | Corvaux\n8 | Ama | Wren', []),
    'a brief': leased((w, id) => s.sql`UPDATE core.documents SET brief = jsonb_set(brief, '{summary}', '"TEST Zelvian Corvaux signed."') WHERE project_id = ${w.projectId} AND document_id = ${id}`),
    'a period\'s label': leased((w, id) => s.sql`UPDATE core.documents SET document_period = '[2024-01-01,2024-12-31]', document_period_label = 'the year of Zelvian Corvaux' WHERE project_id = ${w.projectId} AND document_id = ${id}`),
    'a record\'s statement': leased((w, id) => s.sql`UPDATE core.memories SET content = 'TEST Zelvian Corvaux signed.' WHERE project_id = ${w.projectId} AND document_id = ${id}`),
    'a participant\'s role': leased((w) => s.sql`UPDATE core.record_participants SET role = 'agent of Zelvian Corvaux' WHERE project_id = ${w.projectId}`),
    'a turn': (w) => threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST What did Zelvian Corvaux sign?' }]),
    'an answer': (w) => threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed the lease?', answer: 'TEST Zelvian Corvaux signed it.' }]),
    'a page held for its document\'s first stage': (w) => bookPage(w, 1, 'TEST Zelvian Corvaux keeps the book.'),
};

// @lesson -- red with a store left out of those a reading reads (services/core/src/repositories/erasureReading.ts, STORES; storeErasure.ts, ADMINISTERED, an administrator's texts), or its
// find left out of what her rows' next erasure takes (storeErasure.ts, documentsRead, namingMessage, her held pages, administeredAfter; erasureRunner.ts, back): the erasure ended with her
// name in clear in a text no handle of hers names. Red with a passage read without what stands beside it in the next one, or on the next page (passagesLot, placesOf). Everything else of
// the project stays, another's name of her own surname among it, and another's whole name holding hers in an app's name: red with that name read beside no name of the project's
// texts (holdingHer, othersAmong), the erasure put off, the app found again at each reading, or "Dara [REDACTED]" where it is rewritten so too; or read beside a piece's key, refused.
for (const [n, [place, plant]] of Object.entries(UNREAD).entries()) {
    test(`her name in ${place}, which no masking read and no handle of hers names, goes with her, and nothing of another's does`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(120 + n));
        t.after(() => forgetTagKeys(keys));
        // Her identity, as a document of hers registered it.
        await written(w, `TEST ${tag(HER)} called at nine.`, []);
        const theirs = await written(w, `TEST ${tag(BO)} and Ama Corvaux keep the yard of Zelvian Hill.`, []);
        await threadOf(s, w, { kind: 'subject', id: w.member }, [{ text: 'TEST Did Ama Corvaux call?', answer: 'TEST She did.' }]);
        // Another's whole name that holds hers, its keys on the passage that names it, as an ingest records them, and in an app's name, which no key places.
        await written(w, `TEST ${DARA} keeps the gate.`, [erasureKey(keys, 'dara zelvian corvaux')], ['dara', 'zelvian', 'corvaux'].map((word) => pieceKey(keys, word)));
        await s.sql`UPDATE core.apps SET name = ${`TEST The agent of ${DARA}`} WHERE app_id = ${(await stageKey(s, w)).appId}`;
        await plant(w, keys);
        const holding = () => standingIn(s, ['Zelvian', 'Corvaux'], w.projectId);
        const keyed = await s.sql<{ text: string }[]>`SELECT text FROM core.passages WHERE project_id = ${w.projectId} AND cardinality(erasure_keys) + cardinality(piece_keys) > 0`;
        assert.deepEqual(keyed.map((row) => row.text), [`TEST ${DARA} keeps the gate.`], 'the control: no key on any row but on the other\'s whole name');
        const before = await everyRow(s, w.projectId);
        const stood = await holding();
        await erased(t, w, keys, 'zelvian corvaux', n.toString(16));
        const after = await everyRow(s, w.projectId);
        const names = (row: string) => row.includes('Zelvian') || row.includes('Corvaux');
        const others = (row: string) => row.includes('Ama Corvaux') || row.includes(DARA);
        // What another wrote of Ama Corvaux, of Dara Zelvian Corvaux and of a hill holds no name of hers, and stays; her own name, whole or half, is in no row.
        assert.deepEqual([...after.values()].flat().filter((row) => names(row) && !others(row)), [], `${place}: of ${stood.join(', ')}`);
        assert.equal((await passagesOf(w, theirs))[0]!.text, `TEST ${tag(BO)} and Ama Corvaux keep the yard of Zelvian Hill.`);
        const untouched = (table: string) => [...before.get(table) ?? []].filter((row) => !names(row) || others(row));
        for (const table of ['passages', 'passage_lexicon', 'table_lines', 'memories', 'record_participants', 'conversation_messages', 'conversations', 'projects', 'clusters', 'apps', 'api_keys']) {
            const left = new Set(after.get(table));
            assert.deepEqual(untouched(table).filter((row) => !row.includes(HER) && !left.has(row)), [], `${table}: a row of another's changed`);
        }
    });
}

// @lesson -- nothing but the form goes from a row that no handle of hers says is hers: red with its values of no one taken as a row of hers loses its own
// (storeErasure.ts, reattributed, FoundByText), attributed by nobody yet or marked unowned: a word written as her name cost another's amounts.
for (const attributed of [false, true]) {
    test(`a passage with a word written as her name and no handle of hers loses that word alone, its value ${attributed ? 'marked unowned' : 'not attributed yet'} kept; one her key is on loses its own`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(80));
        t.after(() => forgetTagKeys(keys));
        // Her identity, as another document of hers registered it.
        await written(w, `TEST ${tag(HER)} called at nine.`, []);
        const namespace = 'f7'.repeat(8);
        const [paid, cost] = [1, 2].map((n) => `[AMOUNT_${namespace}_${n}]`);
        const page = await receive(s, w, { content: `TEST Velrin paid ${paid} at noon.\n\nTEST The Velrin lamps cost ${cost} a year.`, namespace, erasureKeys: [erasureKey(keys, 'velrin')] });
        const [stage] = await claimed(s, [stageJob(page, 1)]);
        assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), stage!)).kind, 'committed');
        await s.sql`UPDATE core.passages SET erasure_keys = '{}', piece_keys = '{}' WHERE project_id = ${w.projectId} AND ordinal = 2`;
        if (attributed) await s.sql`UPDATE core.passages SET value_subjects = jsonb_build_object(${cost!}::text, 'unowned') WHERE project_id = ${w.projectId} AND ordinal = 2`;
        await erased(t, w, keys, 'velrin', attributed ? 'd' : 'e');
        assert.deepEqual((await passagesOf(w, page.documentId)).map((p) => p.text), ['TEST [REDACTED] paid [REDACTED] at noon.', `TEST The [REDACTED] lamps cost ${cost} a year.`]);
        const [row] = await s.sql`SELECT value_subjects FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${page.documentId} AND ordinal = 2`;
        assert.deepEqual(row!.value_subjects, attributed ? { [cost!]: 'unowned' } : null);
    });
}

// @lesson -- red with what the masker answered of a text handed back for it beside other names (storeErasure.ts, remembering): cut, beside one name more, the
// name of another's keyed between the reading ahead and the erasure's transaction lost hers in it; left as it was, beside one name less, hers stayed.
for (const [what, before, after, left] of [['keyed', [], ['velrin othmere'], 'Velrin Othmere'], ['whose key goes', ['velrin othmere'], [], '[REDACTED] Othmere']] as const) {
    test(`another's whole name ${what} between the reading ahead and the erasure's transaction is read as the transaction finds it: "${left}"`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(85));
        t.after(() => forgetTagKeys(keys));
        const document = await written(w, `TEST ${tag(HER)} wrote that Velrin paid.\n\nTEST Velrin Othmere signed.`, [erasureKey(keys, 'velrin')]);
        const keyed = (names: readonly string[]) => s.sql`UPDATE core.passages SET erasure_keys = ${names.map((name) => erasureKey(keys, name))} WHERE project_id = ${w.projectId} AND ordinal = 2`;
        await keyed(before);
        await erased(t, w, keys, 'velrin', before.length === 0 ? 'a' : 'b', aheadOf(s.db, 2, async () => { await keyed(after); }));
        assert.deepEqual((await passagesOf(w, document)).map((p) => p.text), ['TEST [REDACTED] wrote that [REDACTED] paid.', `TEST ${left} signed.`]);
    });
}

// @lesson -- a form of hers in small letters, where no key of hers says the row holds her, is a word, and stays: red with the rows no key is on rewritten
// as those one is on (storeErasure.ts, clearOf), or read so (hersAmong): a passage with the word alone written again, its vector cleared; and red with
// what the masker answered of a text handed back for the same text under her key (remembering).
test('a word in small letters written as her name stays in a passage no key of hers is on, beside her tag as beside nothing of hers, and goes from the same text her key is on', async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(84));
    t.after(() => forgetTagKeys(keys));
    const content = `TEST Velrin lit the velrin lamps.\n\nTEST Velrin lit the velrin lamps.\n\nTEST ${tag(HER)} lit the velrin lamps.\n\nTEST The velrin lamps are out.`;
    const document = await written(w, content, [erasureKey(keys, 'velrin')]);
    await s.sql`UPDATE core.passages SET erasure_keys = '{}' WHERE project_id = ${w.projectId} AND ordinal > 1`;
    await erased(t, w, keys, 'velrin', 'f');
    assert.deepEqual((await passagesOf(w, document)).map((p) => p.text),
        ['TEST [REDACTED] lit the [REDACTED] lamps.', 'TEST [REDACTED] lit the velrin lamps.', 'TEST [REDACTED] lit the velrin lamps.', 'TEST The velrin lamps are out.']);
    const vectors = await s.sql<{ kept: boolean }[]>`SELECT embedding IS NOT NULL AS kept FROM core.passage_lexicon WHERE project_id = ${w.projectId} ORDER BY ordinal`;
    assert.deepEqual(vectors.map((row) => row.kept), [false, false, false, true]);
});

// @lesson -- every text of such a document is read, whichever of its rows holds her key: red with a document left out whose record alone does
// (storeErasure.ts, documentsRead), or with its brief's or its records' texts not asked (hersAmong); red with the record deleted that nothing but
// her name's form in its text says is hers (partition, FoundByText): a fact of another's with a word written as her name was lost.
for (const keyed of ['passage', 'brief', 'record'] as const) {
    test(`a document done with, her name in clear in its passage, its brief and its record, and her key on its ${keyed} alone: her erasure takes it from all three, and the record itself ${keyed === 'record' ? 'goes, she its one subject' : 'stays, no handle of hers on it'}`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(78));
        t.after(() => forgetTagKeys(keys));
        const name = 'Velrin Othmere';
        const its = { erasureKeys: [erasureKey(keys, 'velrin othmere')], pieceKeys: ['velrin', 'othmere'].map((word) => pieceKey(keys, word)) };
        await written(w, `TEST ${tag(HER)} called at nine.`, []);
        const content = `TEST ${name} signed the lease at noon.`;
        const page = await receive(s, w, { content, ...its, vocabulary: maskedTextEntries(keys, content).vocabulary.entries });
        const doubles = leaseDoubles(keys, name, its);
        const three = await throughStages(s, w, page, 3, doubles);
        assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), three)), 'committed');
        const of = { project: w.projectId, document: page.documentId };
        if (keyed !== 'passage') await s.sql`UPDATE core.passages SET erasure_keys = '{}', piece_keys = '{}' WHERE project_id = ${of.project} AND document_id = ${of.document}`;
        if (keyed !== 'brief') await s.sql`UPDATE core.documents SET erasure_keys = '{}', piece_keys = '{}' WHERE project_id = ${of.project} AND document_id = ${of.document}`;
        if (keyed !== 'record') await s.sql`UPDATE core.memories SET erasure_keys = '{}', piece_keys = '{}' WHERE project_id = ${of.project} AND document_id = ${of.document}`;
        const holding = async () => (await s.sql<{ at: string }[]>`SELECT 'passage' AS at FROM core.passages WHERE project_id = ${of.project} AND strpos(text, 'Velrin') > 0
            UNION ALL SELECT 'brief' FROM core.documents WHERE project_id = ${of.project} AND strpos(brief::text, 'Velrin') > 0
            UNION ALL SELECT 'record' FROM core.memories WHERE project_id = ${of.project} AND strpos(content, 'Velrin') > 0`).map((row) => row.at);
        assert.deepEqual(await holding(), ['passage', 'brief', 'record'], 'the control');
        await erased(t, w, keys, 'velrin othmere', '9');
        assert.deepEqual(await holding(), []);
        const left = await s.sql<{ content: string }[]>`SELECT content FROM core.memories WHERE project_id = ${of.project} AND document_id = ${of.document}`;
        assert.deepEqual(left.map((row) => row.content), keyed === 'record' ? [] : ['TEST [REDACTED] signed the lease at noon.']);
    });
}

/** Her name planted, with no key, in one text alone of the document `page`, that its passages' texts do not show: how each place holds it. */
const PLACES: Readonly<Record<string, (w: StageWorld, documentId: string, name: string) => Promise<unknown>>> = {
    'a cell of its table': async (w, id, name) => {
        await s.sql`UPDATE core.table_lines SET cells = array_replace(cells, 'clerk', ${name}) WHERE project_id = ${w.projectId} AND document_id = ${id}`;
        await s.sql`UPDATE core.passages SET text = replace(text, 'clerk |', ${`${name} |`}) WHERE project_id = ${w.projectId} AND document_id = ${id} AND is_table`;
    },
    'its period\'s label': (w, id, name) => s.sql`UPDATE core.documents SET document_period = '[2024-01-01,2024-12-31]', document_period_label = ${`the year of ${name}`} WHERE project_id = ${w.projectId} AND document_id = ${id}`,
    'a record\'s evidence': (w, id, name) => s.sql`UPDATE core.memories SET evidence = ${`as ${name} says`} WHERE project_id = ${w.projectId} AND document_id = ${id}`,
    'a record\'s period\'s label': (w, id, name) => s.sql`UPDATE core.memories SET event_period = '[2024-01-01,2024-12-31]', event_period_label = ${`the year of ${name}`} WHERE project_id = ${w.projectId} AND document_id = ${id}`,
    'a record\'s field': (w, id, name) => s.sql`UPDATE core.memories SET extracted_fields = jsonb_set(extracted_fields, '{location}', to_jsonb(${`the yard of ${name}`}::text)) WHERE project_id = ${w.projectId} AND document_id = ${id}`,
    'a participant\'s role': (w, _id, name) => s.sql`UPDATE core.record_participants SET role = ${`agent of ${name}`} WHERE project_id = ${w.projectId}`,
    'a participant\'s period\'s label': (w, _id, name) => s.sql`UPDATE core.record_participants SET role_period = '[2024-01-01,2024-12-31]', role_period_label = ${`while ${name} was away`} WHERE project_id = ${w.projectId}`,
};
// @lesson -- red with any of a document's texts left out of those the masker reads (storeErasure.ts, hersAmong): her name stayed in that one, in clear.
for (const [n, [place, plant]] of Object.entries(PLACES).entries()) {
    test(`her name in ${place} alone, no key on its row, goes with her from a document another row of which holds her key`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(81));
        t.after(() => forgetTagKeys(keys));
        const name = 'Velrin Othmere';
        const its = { erasureKeys: [erasureKey(keys, 'velrin othmere')], pieceKeys: ['velrin', 'othmere'].map((word) => pieceKey(keys, word)) };
        const content = `TEST ${tag(HER)} wrote that ${name} signed the lease with ${tag(BO)}.\n\nName | Desk | Note\nclerk | 10 | yard`;
        const page = await receive(s, w, { content, ...its, vocabulary: maskedTextEntries(keys, content).vocabulary.entries });
        const doubles = leaseDoubles(keys, 'The tenant', { erasureKeys: [], pieceKeys: [] }, [{ tag: tag(BO), role: 'tenant' }]);
        const three = await throughStages(s, w, page, 3, doubles);
        assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), three)), 'committed');
        await s.sql`UPDATE core.passages SET erasure_keys = '{}', piece_keys = '{}' WHERE project_id = ${w.projectId} AND ordinal > 1`;
        const before = await standingIn(s, [name], w.projectId);
        await plant(w, page.documentId, name);
        const planted = (await standingIn(s, [name], w.projectId)).filter((column) => !before.includes(column));
        assert.ok(planted.length >= 1, 'the control: planted in a column no other row held it in');
        await erased(t, w, keys, 'velrin othmere', (n + 1).toString(16));
        assert.deepEqual(await standingIn(s, ['Velrin'], w.projectId), []);
    });
}

// @lesson -- her given name in one cell of a table and her surname in the next, which its passage's text shows as her name, go from both as from it: red with
// a name written once over the cells it runs across (services/masker/src/pipeline/clearNames.ts, parts), the line then a cell short and its row's cells another line's;
// red with the rows of the lines left as they were (storeErasure.ts, linesAfter). The cells beside them stay, and so does the line of another.
for (const keyed of [true, false]) {
    test(`her given name and her surname in two cells of a table, ${keyed ? 'her key on its passage' : 'no key on its passage'}, go from its cells as from its text, the cells beside them kept`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(83));
        t.after(() => forgetTagKeys(keys));
        const pieces = (...words: string[]) => words.map((word) => pieceKey(keys, word));
        const content = `TEST ${tag(HER)} keeps the list.\n\nNo | Given name | Surname | Desk\n7 | Velrin | Othmere | 12\n8 | Ama | Wren | 14`;
        const document = await written(w, content, [erasureKey(keys, 'velrin othmere')], pieces('velrin', 'othmere', 'ama', 'wren'));
        await s.sql`UPDATE core.passages SET erasure_keys = '{}' WHERE project_id = ${w.projectId} AND ordinal = ${keyed ? 1 : 2}`;
        await erased(t, w, keys, 'velrin othmere', keyed ? 'a' : 'b');
        const table = (await passagesOf(w, document))[1]!;
        assert.equal(table.text, 'No | Given name | Surname | Desk\n7 | [REDACTED] | [REDACTED] | 12\n8 | Ama | Wren | 14', 'each cell in its place');
        const lines = await s.sql<{ cells: string[] }[]>`SELECT cells FROM core.table_lines WHERE project_id = ${w.projectId} ORDER BY line_no`;
        assert.deepEqual(lines.map((line) => line.cells), [['No', 'Given name', 'Surname', 'Desk'], ['7', '[REDACTED]', '[REDACTED]', '12'], ['8', 'Ama', 'Wren', '14']]);
        assert.deepEqual([...table.piece_keys].sort(), pieces('ama', 'wren').sort(), 'the others\' words\' keys alone');
    });
}

// @lesson -- another's whole name, its key on one row of the document alone, stays whole in each of its rows, her name inside it, and a row that shows
// nothing else of hers is none she was found in: red with the names of the passages alone gathered (storeErasure.ts, hersAmong, others), or left out of the
// rewrite of a brief or a record, or of the reading (rewriteIn): "[REDACTED] Othmere", or a passage of theirs written again, its vector cleared.
for (const keyed of ['passage', 'brief', 'record'] as const) {
    test(`another's whole name, whose key is on the ${keyed} of a document alone, is left whole in its passage, its brief and its record, where hers inside it stands alone too`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(82));
        t.after(() => forgetTagKeys(keys));
        const [hers, other] = ['velrin', 'velrin othmere'].map((canonical) => erasureKey(keys, canonical));
        const said = 'Velrin, for Velrin Othmere,';
        const content = `TEST ${tag(HER)} wrote to ${tag(BO)} that ${said} signed the lease at noon.\n\nTEST The clerk read Velrin Othmere aloud.`;
        const its = { erasureKeys: [hers!, other!], pieceKeys: [] };
        const page = await receive(s, w, { content, ...its, vocabulary: maskedTextEntries(keys, content).vocabulary.entries });
        const doubles = leaseDoubles(keys, said, its, [{ tag: tag(BO), role: 'tenant' }]);
        const three = await throughStages(s, w, page, 3, doubles);
        assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), three)), 'committed');
        const of = (row: typeof keyed) => (row === keyed ? [hers!, other!] : [hers!]);
        await s.sql`UPDATE core.passages SET erasure_keys = CASE WHEN ordinal = 1 THEN ${of('passage')}::text[] ELSE '{}' END WHERE project_id = ${w.projectId}`;
        await s.sql`UPDATE core.documents SET erasure_keys = ${of('brief')} WHERE project_id = ${w.projectId}`;
        await s.sql`UPDATE core.memories SET erasure_keys = ${of('record')} WHERE project_id = ${w.projectId}`;
        const vectors = async () => (await s.sql<{ kept: boolean }[]>`SELECT embedding IS NOT NULL AS kept FROM core.passage_lexicon WHERE project_id = ${w.projectId} ORDER BY ordinal`).map((row) => row.kept);
        assert.deepEqual(await vectors(), [true, true], 'the control');
        await erased(t, w, keys, 'velrin', keyed === 'passage' ? 'a' : keyed === 'brief' ? 'b' : 'c');
        const cut = '[REDACTED], for Velrin Othmere,';
        assert.deepEqual((await passagesOf(w, page.documentId)).map((p) => p.text), [`TEST [REDACTED] wrote to ${tag(BO)} that ${cut} signed the lease at noon.`, 'TEST The clerk read Velrin Othmere aloud.']);
        const [row] = await s.sql<{ summary: string; content: string | null }[]>`SELECT brief ->> 'summary' AS summary, (SELECT m.content FROM core.memories m WHERE m.project_id = d.project_id) AS content
            FROM core.documents d WHERE d.project_id = ${w.projectId}`;
        assert.deepEqual([row!.summary, row!.content], [`TEST ${cut} signed the lease.`, `TEST ${cut} signed the lease at noon.`]);
        assert.deepEqual(await vectors(), [false, true], 'the passage that shows nothing of hers not written again');
    });
}

// @lesson -- a record that a tag of hers, or a participant row of hers, says is hers alone goes as any does, the masker's finding her name in its
// text with no key no reason to keep it: red with the records found by their texts told apart by the key alone (storeErasure.ts, hersAmong, byText).
for (const by of ['tag', 'participant'] as const) {
    test(`a record of hers alone by its ${by}, her name in clear in it with no key, goes with her`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(79));
        t.after(() => forgetTagKeys(keys));
        const name = 'Velrin Othmere';
        const its = { erasureKeys: [erasureKey(keys, 'velrin othmere')], pieceKeys: ['velrin', 'othmere'].map((word) => pieceKey(keys, word)) };
        const content = `TEST ${tag(HER)} wrote that ${name} signed the lease at noon.`;
        const page = await receive(s, w, { content, ...its, vocabulary: maskedTextEntries(keys, content).vocabulary.entries });
        const doubles = leaseDoubles(keys, name, its, [{ tag: tag(HER), role: 'tenant' }]);
        const three = await throughStages(s, w, page, 3, doubles);
        assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), three)), 'committed');
        await s.sql`UPDATE core.memories SET erasure_keys = '{}', piece_keys = '{}', tags = ${by === 'tag' ? [tag(HER)] : []} WHERE project_id = ${w.projectId}`;
        if (by === 'tag') await s.sql`DELETE FROM core.record_participants WHERE project_id = ${w.projectId}`;
        const record = async () => (await s.sql`SELECT content, (SELECT count(*)::int FROM core.record_participants p WHERE p.project_id = m.project_id AND p.memory_id = m.memory_id) AS participants
            FROM core.memories m WHERE m.project_id = ${w.projectId}`).map((row) => [row.content, row.participants]);
        assert.deepEqual(await record(), [[`TEST ${name} signed the lease at noon.`, by === 'tag' ? 0 : 1]], 'the control');
        await erased(t, w, keys, 'velrin othmere', by === 'tag' ? 'b' : 'c');
        assert.deepEqual(await record(), []);
        const [{ outcome }] = await s.sql<Array<{ outcome: { deleted: { records: number }; rewritten: { records: number } } }>>`SELECT outcome FROM core.person_erasures WHERE project_id = ${w.projectId}`;
        assert.deepEqual([outcome.deleted.records, outcome.rewritten.records], [1, 0], 'at once: kept, its tag would have sent the erasure back for it');
    });
}

// @lesson -- a version in flight whose page shows her name, which no masking read, completes without her: the stage after her erasure wrote it
// from that page into a record, with the very key her erasure had looked for. Red with the passages of a document only whose brief holds her
// left as they are (storeErasure.ts, documentsRead, its brief's keys) where nothing reads the project's texts after it (erasureReading.ts).
for (const [by, stage] of [['its brief by her key', 3], ['a passage by her tag alone', 2], ['a passage by her tag alone', 3]] as const) {
    test(`a version in flight, her name in a passage no key says, the document holding her in ${by}: its stage ${stage} writes nothing of her after her erasure`, async (t: TestContext) => {
        const w = await stageWorld(s);
        const keys = deriveTagKeys(new Uint8Array(32).fill(77));
        t.after(() => forgetTagKeys(keys));
        const name = 'Velrin Othmere';
        const its = { erasureKeys: [erasureKey(keys, 'velrin othmere')], pieceKeys: ['velrin', 'othmere'].map((word) => pieceKey(keys, word)) };
        const byTag = by === 'a passage by her tag alone';
        const unnamed = leaseDoubles(keys, 'The tenant', { erasureKeys: [], pieceKeys: [] });
        const content = `${byTag ? `TEST ${tag(HER)} wrote the lease.` : 'TEST The lease is of March.'}\n\nTEST ${name} signed the lease at noon.`;
        const shown = maskedTextEntries(keys, content);
        // Her identity, as another document of hers registered it.
        await written(w, `TEST ${tag(HER)} called at nine.`, []);
        const page = await receive(s, w, { content, vocabulary: shown.vocabulary.entries, uncounted: shown.uncounted });
        const doubles = leaseDoubles(keys, name, its);
        const next = await throughStages(s, w, page, stage, byTag ? unnamed : doubles);
        const holding = async () => (await s.sql<{ at: string }[]>`SELECT 'passage' AS at FROM core.passages WHERE project_id = ${w.projectId} AND strpos(text, 'Velrin') > 0
            UNION ALL SELECT 'brief' FROM core.documents WHERE project_id = ${w.projectId} AND strpos(brief::text, 'Velrin') > 0
            UNION ALL SELECT 'record' FROM core.memories WHERE project_id = ${w.projectId} AND strpos(content, 'Velrin') > 0`).map((row) => row.at);
        assert.deepEqual(await holding(), byTag ? ['passage'] : ['passage', 'brief'], 'the control');
        assert.equal((await s.sql`SELECT 1 FROM core.passages WHERE project_id = ${w.projectId} AND cardinality(erasure_keys) > 0`).length, 0, 'the control: no key on the page');
        await erased(t, w, keys, 'velrin othmere', stage === 2 ? '8' : byTag ? 'e' : '7');
        assert.deepEqual(await holding(), [], 'her name in no text of the document');
        // The model writes her name into the record where what it is shown still holds it.
        if (stage === 2) assert.equal(await endOf(runStageTwo(laterPorts(w, s.db, unnamed), next)), 'committed');
        const three = stage === 2 ? (await claimed(s, [stageJob(page, 3)]))[0]! : next;
        assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), three)), 'committed');
        assert.ok((await s.sql`SELECT 1 FROM core.memories WHERE project_id = ${w.projectId}`).length > 0, 'the control: its record written');
        assert.deepEqual(await holding(), []);
    });
}

// @lesson -- a document done with, a page of it sent again as she is erased: the pages its next version has no new text of are carried, and its later
// stages, past her erasure, wrote her name, which no masking had read in one, into a new brief and a new record, with the very key her erasure had looked for.
// Red with no text read after her rows went (erasureReading.ts, passagesLot): no handle of hers names that page.
test('a document done with, a page of it sent again as she is erased: its next version carries no name of hers that no masking read, and its stages write none', async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(84));
    t.after(() => forgetTagKeys(keys));
    const name = 'Velrin Othmere';
    const its = { erasureKeys: [erasureKey(keys, 'velrin othmere')], pieceKeys: ['velrin', 'othmere'].map((word) => pieceKey(keys, word)) };
    const sourceDoc = `pdf_${'e'.repeat(16)}`;
    const page = (number: number, version: string, content: string) => receive(s, w, {
        content, page: { sourceDoc, number, version: version.repeat(16), pages: '1-2' }, vocabulary: maskedTextEntries(keys, content).vocabulary.entries,
    });
    await page(1, '5e', `TEST ${tag(HER)} wrote the lease.\n\nTEST ${name} signed the lease at noon.`);
    const unnamed = leaseDoubles(keys, 'The tenant', { erasureKeys: [], pieceKeys: [] });
    const three = await throughStages(s, w, await page(2, '5e', 'TEST The ledger of March.'), 3, unnamed);
    assert.equal(await endOf(runStageThree(laterPorts(w, s.db, unnamed), three)), 'committed');
    const alone = (number: number, content: string) => receive(s, w, { content, page: { sourceDoc, number }, vocabulary: maskedTextEntries(keys, content).vocabulary.entries });
    const again = await alone(1, 'TEST The lease, in its second edition.');
    const holding = async () => (await s.sql<{ at: string }[]>`SELECT 'passage' AS at FROM core.passages WHERE project_id = ${w.projectId} AND strpos(text, 'Velrin') > 0
        UNION ALL SELECT 'brief' FROM core.documents WHERE project_id = ${w.projectId} AND strpos(brief::text, 'Velrin') > 0
        UNION ALL SELECT 'record' FROM core.memories WHERE project_id = ${w.projectId} AND strpos(content, 'Velrin') > 0`).map((row) => row.at);
    const [at] = await s.sql<{ version: number; stage: number; received_version: number }[]>`SELECT version, stage, received_version FROM core.documents WHERE project_id = ${w.projectId}`;
    assert.deepEqual([{ ...at }, await holding()], [{ version: 1, stage: 3, received_version: 2 }, ['passage']], 'the control');
    await erased(t, w, keys, 'velrin othmere', 'f');
    assert.deepEqual(await holding(), []);
    // Its first page, sent again, refused with her erasure; the version its second makes carries the first as its readers see it.
    const [refused] = await claimed(s, [stageJob(again, 1)]);
    assert.equal(await endOf(runStageOne(firstPorts(w, s.db, embedder()), refused!)), 'refused');
    const doubles = leaseDoubles(keys, name, its);
    const last = await throughStages(s, w, await alone(2, 'TEST The ledger of April.'), 3, doubles);
    assert.equal(await endOf(runStageThree(laterPorts(w, s.db, doubles), last)), 'committed');
    const [done] = await s.sql<{ version: number; carried: boolean }[]>`SELECT version, EXISTS (SELECT 1 FROM core.passages p WHERE p.project_id = d.project_id AND p.text = 'TEST [REDACTED] signed the lease at noon.') AS carried
        FROM core.documents d WHERE project_id = ${w.projectId}`;
    assert.deepEqual([{ ...done }, await holding()], [{ version: 3, carried: true }, []]);
});

// @lesson -- a type keeps no key of its names: its text is rewritten with the other names whole in clear in the document it was generated from,
// in its passages or its brief alone. Red with none handed (storeErasure.ts, catalogAfter): another's whole name cut where a form of hers
// stands in it; red with the brief's left out (othersInClear). A type of a document that holds no such name is rewritten all the same.
test('her erasure leaves another\'s whole name in a type\'s name and description, where the document the type was generated from holds that name in clear; her name alone is rewritten there', async (t: TestContext) => {
    const w = await stageWorld(s);
    const keys = deriveTagKeys(new Uint8Array(32).fill(76));
    t.after(() => forgetTagKeys(keys));
    const [hers, other] = ['velrin', 'velrin othmere'].map((canonical) => erasureKey(keys, canonical));
    const inPassage = await written(w, `TEST ${tag(HER)} wrote of Velrin Othmere; Velrin signed.`, [hers!, other!]);
    const briefed = await receive(s, w, { content: `TEST ${tag(BO)} filed the lease.` });
    await throughStages(s, w, briefed, 3, laterDoubles([]));
    await s.sql`UPDATE core.documents SET erasure_keys = ${[other!]} WHERE project_id = ${w.projectId} AND document_id = ${briefed.documentId}`;
    const nobodys = await written(w, `TEST ${tag(BO)} signed.`, []);
    for (const [name, document] of [['velrin_othmere_lease', inPassage], ['brief_lease', briefed.documentId], ['plain_lease', nobodys]] as const) {
        await s.sql`INSERT INTO core.record_types ${s.sql({ project_id: w.projectId, type_name: name, version: 1, origin: 'auto', description: 'A lease Velrin Othmere granted; Velrin signed.',
            fields: s.sql.json([{ name: 'velrin_share', type: 'string', description: 'Her share.', required: false }]), unit_key: s.sql.json([]), personal_values: s.sql.json([]), succession: 'each',
            subject: s.sql.json([]), created_by_kind: 'subject', created_by: w.writer, created_by_document: document, created_by_class: 'person' })}`;
    }
    await erased(t, w, keys, 'velrin', '6');
    const types = await s.sql<{ type_name: string; description: string; field: string }[]>`SELECT type_name, description, fields -> 0 ->> 'name' AS field FROM core.record_types
        WHERE project_id = ${w.projectId} AND type_name LIKE '%lease' ORDER BY type_name`;
    assert.deepEqual(types.map((type) => ({ ...type })), [
        { type_name: 'brief_lease', description: 'A lease Velrin Othmere granted; [REDACTED] signed.', field: 'redacted_1' },
        { type_name: 'plain_lease', description: 'A lease [REDACTED] Othmere granted; [REDACTED] signed.', field: 'redacted_1' },
        { type_name: 'velrin_othmere_lease', description: 'A lease Velrin Othmere granted; [REDACTED] signed.', field: 'redacted_1' },
    ]);
});
