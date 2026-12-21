// The inventory of a person's erasure (erasureInventory.ts) held to the schema it inventories, on a database made from the delivered DDL:
// every column of every table, whatever its type, named once, as holding her or as holding no person, so that a column added is red until it
// is named; every archive DESIGN_TABLE lists named, with the step of the erasure that reaches it or, held by no table yet, what will; on a
// project where the real route and stages planted her, an administrator linked two of her identities and a release showed her name to a
// model, every column her handles stand in one named as holding her; and an erasure run to its end on a project where she stands in every
// column named so, its stores' apart, which storeErasure.test.ts holds class by class: none holds her after it. The person is invented, as
// every value here. Needs a server, as the suites of this directory (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readingBook } from '../masker/testing/readingBook.ts';
import { sql } from 'drizzle-orm';
import { runStageThree } from '../ingest/document/stageThree.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { KEPT_CANONICAL_BYTES } from '../schema/masking-registry.ts';
import { writeClasses, type ClassesOperation } from './identityClasses.ts';
import { confirmErasure, readErasureProposal } from './personErasures.ts';
import { askAsMember, type Asked } from './personRequests.ts';
import { blobUnder } from './testing/maskedJob.ts';
import { ERASURE_INVENTORY, ERASURE_STEPS, HOLDS_NO_PERSON } from './erasureInventory.ts';
import { releaseAudited } from './releaseAudits.ts';
import { ERASURE_COLUMNS } from './storeErasure.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { askedOnce, sessionProof } from './testing/classesWorld.ts';
import { columnsOf, standingIn } from './testing/columnScan.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { AT, laterDoubles, laterPorts, receive, stageKey, stageWorld, threadOf, throughStages, upkeepServed } from './testing/stageWorld.ts';
import { deleteConversation } from './chatDeletions.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';
import { createErasureRunner, type ErasureRunnerOptions } from '../worker/erasureRunner.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';

/** The masker's computation of the classes, as its double computes it on no state. */
const CLASSES = classesDouble();

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER_ID = 'a1a1a1a1a1a1a1a1';
const HER = `[PERSON_${HER_ID}]`;
/** A second identity of hers, which an administrator links to the first. */
const HER_ALSO = `[PERSON_${'a5a5a5a5a5a5a5a5'}]`;
const BO = `[PERSON_${'b2b2b2b2b2b2b2b2'}]`;
const HER_KEY = `ek1_${'e5'.repeat(32)}`;
const HER_PIECE = `ec1_${'f6'.repeat(32)}`;

/** The columns the inventory names as holding her, as `table.column`: its archives' columns, the stores' by ERASURE_COLUMNS. */
const holding = new Set(ERASURE_INVENTORY.flatMap((a) => (a.columns ?? []).map((column) => `${a.archive.replace(/^core\./, '')}.${column}`)));

test('every column of every table of the schema, whatever its type, is named once, as holding her or as holding no person', async () => {
    const catalog = await columnsOf(s);
    const named = (table: string): string[] => (table in ERASURE_COLUMNS ? Object.keys(ERASURE_COLUMNS[table]!)
        : [...ERASURE_INVENTORY.filter((a) => a.archive === `core.${table}`).flatMap((a) => a.columns ?? []), ...(HOLDS_NO_PERSON[table] ?? [])]);
    for (const [table, columns] of catalog) {
        const names = named(table);
        assert.deepEqual(columns.filter((c) => !names.includes(c)), [], `core.${table}: a column the inventory does not name`);
        if (!(table in ERASURE_COLUMNS)) assert.deepEqual([...names].sort(), [...columns].sort(), `core.${table}: named once each, and each a column of the table`);
    }
    // Nothing named holds her and no person at once, and every table named is one of the schema.
    const none = new Set(Object.entries(HOLDS_NO_PERSON).flatMap(([table, columns]) => columns.map((column) => `${table}.${column}`)));
    assert.deepEqual([...holding].filter((c) => none.has(c)), []);
    const tables = ERASURE_INVENTORY.filter((a) => a.columns !== undefined).map((a) => a.archive.replace(/^core\./, ''));
    assert.deepEqual([...tables, ...Object.keys(HOLDS_NO_PERSON)].filter((t) => !catalog.has(t)), []);
    // A store's columns that hold her are ERASURE_COLUMNS', every class but a writer's and no person's: one classification.
    for (const [table, classes] of Object.entries(ERASURE_COLUMNS)) {
        const hers = Object.entries(classes).filter(([, kind]) => kind !== 'none' && kind !== 'owner').map(([column]) => `${table}.${column}`);
        assert.deepEqual(hers.filter((c) => !holding.has(c)), [], table);
    }
});

/** Archives that hold a person, each by the inventory's name for it: a list kept apart from the inventory, which names every one. */
const DESIGN_TABLE = [
    'core.entity_identity', 'core.entity_values', 'core.family_tier3_dictionaries', 'core.identity_roots', 'core.identity_links', 'core.identity_vetoes',
    'core.identity_judgments', 'core.identity_proposals', 'core.identity_keys', 'core.passages', 'core.table_lines', 'core.passage_lexicon', 'core.record_vectors', 'core.documents',
    'core.memories', 'core.record_participants', 'core.written_as_one', 'core.record_types', 'core.vocabulary_units', 'core.ingest_jobs', 'core.url_writings',
    'core.seen_together',
    'the masker\'s sessions and caches', 'the identity steps in flight', 'core.identity_generations', 'the separate occurrences of the identity step',
];

test('every archive that holds a person is named, with the step of the erasure that reaches it or, held by no table yet, what will erase it', () => {
    const archives = new Map(ERASURE_INVENTORY.map((a) => [a.archive, a]));
    assert.deepEqual(DESIGN_TABLE.filter((name) => !archives.has(name)), []);
    for (const a of ERASURE_INVENTORY) {
        const reach = a.erasedBy;
        assert.ok('step' in reach ? ERASURE_STEPS.includes(reach.step) : reach.unit === 'the separate occurrences', a.archive);
        assert.ok(a.holds.length > 0 && a.reachedBy.length > 0, a.archive);
        // An archive no table of the schema holds yet: no column of it is named.
        if ('unit' in reach) assert.equal(a.columns, undefined, a.archive);
    }
});

test('every column her handles stand in, once the route and the stages planted her, her identities were linked and a release showed her, is one named as holding her', async () => {
    const w = await stageWorld(s);
    const admin = `TEST-admin-${w.projectId}`;
    await apiKeyWorld(s).admin(w.projectId, admin, w.owner);
    const written = await receive(s, w, {
        content: `TEST ${HER} met ${BO}; ${HER_ALSO} signed for ${HER}. Avery Quill wrote it down.`, erasureKeys: [HER_KEY], pieceKeys: [HER_PIECE],
    });
    const doubles = laterDoubles([HER, BO]);
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed');
    await writeClasses(s.db, CLASSES, await sessionProof(s, admin, 'admin', AT.getTime()), w.projectId, { kind: 'link', pair: [HER_ID, HER_ALSO.slice(8, 24)], type: null }, askedOnce(), AT.getTime() + 2_000);
    const [{ incarnation }] = await s.sql<Array<{ incarnation: string }>>`SELECT incarnation_id::text AS incarnation FROM core.projects WHERE project_id = ${w.projectId}`;
    await s.db.execute(sql`WITH line AS (${releaseAudited({ project: { id: w.projectId, incarnation: incarnation! }, actor: { kind: 'subject', id: w.owner },
        releasedTo: 'edge-rest:answer', tags: [HER, BO], destination: 'eu-model', retentionDays: 30 })}) SELECT id FROM line`);
    const found = await standingIn(s, [HER, HER_ID, HER_KEY, HER_PIECE]);
    assert.deepEqual(found.filter((c) => !holding.has(c)), [], 'a column holds her that the inventory does not name as holding her');
    // The scan sees her where the route, the stages and the classes' writer put her.
    for (const c of ['entity_identity.entity_id', 'passages.tags', 'passages.erasure_keys', 'passages.piece_keys', 'memories.tags', 'record_participants.participant',
        'identity_links.entity_id', 'identity_roots.root_id', 'audit_logs.target_doc_path', 'identity_operations.outcome', 'vocabulary_units.ids', 'release_audits.tags']) {
        assert.ok(found.includes(c), c);
    }
});

// The person the last lesson plants, of it alone: a scan of a table that names no project reads every project's rows.
const [SHE, SHE_ALSO, SHE_MAIL, YAN, ZED, BOB] = ['a7', 'a8', 'c7', '06', '07', 'b7'].map((c) => c.repeat(8)) as [string, string, string, string, string, string];
const [SHE_KEY, SHE_PIECE, CLASS_KEY, SHE_WORD] = [`ek1_${'e7'.repeat(32)}`, `ec1_${'f7'.repeat(32)}`, `nk1_${'d7'.repeat(32)}`, `mw1_${'c7'.repeat(32)}`];
/** Her name's eight word keys, the first of which the lesson looks for. */
const SHE_WORDS = [SHE_WORD, ...Array.from({ length: 7 }, (_, n) => `mw1_${String(n).repeat(64)}`)];
const [CLEAR, CLEAR_NAME] = ['Ines Corvell', 'ines_corvell'];
/** Entries of her name's phrase and of a long word of hers, and of the name of a type that holds hers; what the identity step's archives and a generation's state hold of her, sealed; digests. */
const [PHRASE, LONG, OF_TYPE] = [`2${'p'.repeat(20)}`, `1${'q'.repeat(20)}`, `2${'r'.repeat(20)}`];
const SEALED = ['1d', '2d', '3d', '4d'].map((c) => c.repeat(93));
const ROWS = ['1c', '2c', '3c'].map((c) => c.repeat(32));
const [INPUTS, CONFIRMED] = ['4c'.repeat(32), '5c'.repeat(32)];
const ERASURE = `era_${'7'.repeat(32)}`;

/** The masker's calls of her erasure as doubles: her keys, her name in clear written [REDACTED], a dictionary sealed anew, the archives' rows that are hers. */
const READING = readingBook();
const MASKER: ErasureRunnerOptions['masker'] = {
    ...CLASSES,
    async erasureHandles(request) {
        return { identities: request.identities.map((i) => ({ id: i.id, erasureKeys: i.id === SHE ? [SHE_KEY] : [], pieceKeys: i.id === SHE ? [SHE_PIECE] : [] })) };
    },
    async erasureRewrite(request) {
        return { texts: READING.rewriting(request).texts.map(({ text }) => ({ text: text.replaceAll(CLEAR, '[REDACTED]').replaceAll(CLEAR_NAME, '[REDACTED]'), pieceKeys: [],
            vocabulary: { entries: [], ids: [] }, uncountedEntries: [] })) };
    },
    erasureOthers: (request) => READING.others(request),
    async erasureReseal(request) {
        return { epoch: request.currentEpoch, dictionary: [Buffer.from(blobUnder(request.currentEpoch, 0xcd)).toString('base64url')], given: [] };
    },
    async erasureForget() { return { sessions: 0 }; },
    async identityArchives(request) {
        const hers = (rows: ReadonlyArray<{ readonly key: string }>) => rows.map((row) => row.key).filter((key) => ROWS.includes(key));
        return { keys: hers(request.keys), judgments: hers(request.judgments), proposals: hers(request.proposals) };
    },
};

/** A project where she stands in every column the inventory classes as holding her, the stores' apart: her erasure confirmed with an account's, and what stands for her where no handle does. */
async function everywhere(): Promise<{ readonly projectId: string; readonly account: string; readonly marks: string[] }> {
    const w = await stageWorld(s);
    const { projectId } = w;
    const admin = `TEST-admin-${projectId}`;
    await apiKeyWorld(s).admin(projectId, admin, w.owner);
    const person = (id: string) => `[PERSON_${id}]`;
    const written = await receive(s, w, {
        content: `TEST ${person(YAN)}, ${person(ZED)} and ${person(BOB)} met ${person(SHE)}; ${person(SHE_ALSO)} wrote from [EMAIL_${SHE_MAIL}]. ${CLEAR} signed.`, erasureKeys: [SHE_KEY], pieceKeys: [SHE_PIECE], identityWords: { [SHE]: SHE_WORDS },
        vocabulary: [PHRASE], uncounted: [LONG], urlWritings: [{ writing: SHE, inPlaceOf: BOB }, { writing: ZED, inPlaceOf: SHE }],
    });
    const doubles = laterDoubles([person(SHE), person(BOB)]);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, written, 3, doubles))).kind, 'committed');
    await receive(s, w, { content: `TEST ${person(SHE)} signed page one.`, page: { sourceDoc: `pdf_${'7'.repeat(16)}`, number: 1, version: '7e'.repeat(16), pages: '1-2' } });
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject, created_by_kind, created_by, created_by_document, created_by_class)
        VALUES (${projectId}, ${`${CLEAR_NAME}_ledger`}, 1, 'auto', 'TEST A ledger.', '[{"name": "label", "type": "string", "description": "TEST its label", "required": false}]', '[]', 'each', '[]',
            'subject', ${w.writer}, ${written.documentId}, 'person')`;
    await s.sql`INSERT INTO core.vocabulary_units (project_id, type_name, type_version, entries) VALUES (${projectId}, ${`${CLEAR_NAME}_ledger`}, 1, ${[OF_TYPE]})`;
    // Her name in the texts an administrator wrote: the project's name, its Space's name and description, an app's name and a key's.
    const { appId, keyId } = await stageKey(s, w);
    await s.sql`UPDATE core.projects SET project_name = ${`TEST The ledgers of ${CLEAR}`} WHERE project_id = ${projectId}`;
    await s.sql`UPDATE core.clusters SET cluster_name = ${`TEST The yard of ${CLEAR}`}, description = ${`TEST Kept by ${CLEAR}.`} WHERE project_id = ${projectId}`;
    await s.sql`UPDATE core.apps SET name = ${`TEST The agent of ${CLEAR}`} WHERE app_id = ${appId}`;
    await s.sql`UPDATE core.api_keys SET name = ${`TEST The key of ${CLEAR}`} WHERE key_id = ${keyId}`;
    // Her class, whose root is another's, and its keys, made of her names too; the vetoes she is in at each side, a kept generation's state and
    // the step's archives.
    const proof = await sessionProof(s, admin, 'admin', AT.getTime());
    for (const operation of [{ kind: 'link', pair: [SHE, SHE_ALSO], type: null }, { kind: 'link', pair: [YAN, SHE], type: null }, { kind: 'veto', pair: [SHE, BOB] },
        { kind: 'veto', pair: [ZED, SHE] }] as ClassesOperation[]) {
        await writeClasses(s.db, CLASSES, proof, projectId, operation, askedOnce(), AT.getTime() + 2_000);
    }
    // A conversation whose turn named her, deleted: her id waits in the project's day's batch (chatDeletions.ts).
    const { conversationId } = await threadOf(s, w, { kind: 'subject', id: w.member }, [{ text: `TEST ${person(SHE)} asked.`, row: { tags: [person(SHE)] } }]);
    assert.ok((await deleteConversation(s.db, { projectId, spaceId: w.clusterId, conversationId, at: new Date(AT.getTime() + 2_100), audited: null })).deleted);
    const keyed = await s.sql`INSERT INTO core.identity_names (project_id, generation, entity_id, key) SELECT DISTINCT project_id, generation, root_id, ${CLASS_KEY} FROM core.identity_roots
        WHERE project_id = ${projectId} AND entity_id IN (${SHE}, ${SHE_ALSO}) RETURNING entity_id`;
    assert.deepEqual([...new Set(keyed.map((row) => row.entity_id))].sort(), [YAN, SHE], 'the control: her class before another joined it, and after, its root another\'s');
    await s.sql`UPDATE core.identity_generations SET state = decode(${SEALED[3]!}, 'hex'), inputs_fingerprint = ${INPUTS} WHERE project_id = ${projectId} AND generation = 1`;
    for (const [i, table] of ['identity_judgments', 'identity_proposals', 'identity_keys'].entries()) {
        await s.sql`INSERT INTO ${s.sql(`core.${table}`)} (project_id, key, sealed) VALUES (${projectId}, ${ROWS[i]!}, decode(${SEALED[i]!}, 'hex'))`;
    }
    // Her own values and dictionaries, their bytes hers alone: the doubles seal every one alike.
    const bytes = '5d'.repeat(8);
    await s.sql`UPDATE core.entity_values SET ciphertext = substring(ciphertext FOR length(ciphertext) - 8) || decode(${bytes}, 'hex') WHERE project_id = ${projectId} AND entity_id = ${SHE}`;
    await s.sql`UPDATE core.family_tier3_dictionaries SET ciphertext = substring(ciphertext FOR length(ciphertext) - 8) || decode(${bytes}, 'hex') WHERE project_id = ${projectId}`;
    await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${projectId}, ${SHE}, decode(${bytes} || repeat('00', ${KEPT_CANONICAL_BYTES - 8}), 'hex'), 0)`;
    for (const [requestId, asked] of [[`req_${'7'.repeat(24)}`, { kind: 'erasure', identity: SHE, other: null }], [`req_${'8'.repeat(24)}`, { kind: 'veto', identity: ZED, other: SHE }]] as Array<[string, Asked]>) {
        assert.ok((await askAsMember(s.db, proof, { projectId, requestId, asked, at: AT.getTime() + 2_500 })).made !== null, requestId);
    }
    const [{ incarnation }] = await s.sql<Array<{ incarnation: string }>>`SELECT incarnation_id::text AS incarnation FROM core.projects WHERE project_id = ${projectId}`;
    await s.db.execute(sql`WITH line AS (${releaseAudited({ project: { id: projectId, incarnation: incarnation! }, actor: { kind: 'subject', id: w.owner },
        releasedTo: 'edge-rest:answer', tags: [person(SHE), person(BOB)], destination: 'eu-model', retentionDays: 30 })}) SELECT id FROM line`);
    const { generation } = await readErasureProposal(s.db, proof, projectId, SHE);
    const confirmed = await confirmErasure(s.db, proof, {
        projectId, erasureId: ERASURE, identity: SHE, generation, identities: [SHE, SHE_ALSO, SHE_MAIL], account: w.member, at: AT.getTime() + 3_000,
        operation: { keyDigest: '7'.repeat(64), fingerprint: CONFIRMED },
    }, TEST_CHANGE_OWNERS);
    assert.equal(confirmed.created, ERASURE);
    const digests = await s.sql<Array<{ digest: string }>>`SELECT commitment AS digest FROM core.entity_identity WHERE project_id = ${projectId} AND entity_id = ${SHE}
        UNION ALL SELECT request_fingerprint FROM core.identity_operations WHERE project_id = ${projectId} UNION ALL SELECT asked_digest FROM core.person_requests WHERE project_id = ${projectId}`;
    return { projectId, account: w.member, marks: [bytes, CLEAR, CLEAR_NAME, PHRASE, LONG, CLASS_KEY, INPUTS, CONFIRMED, ...SEALED, ...ROWS, ...digests.map((row) => row.digest)] };
}

// @lesson -- red with a column of the inventory's her erasure does not reach: each stood for her before it, or at the step that writes it, and
// holds nothing of hers once it ended. Red with a type's name left in its unit (storeErasure.ts, unitRewritten), which the name of the type,
// renamed, stands in; and with any one archive's rows left.
test('an erasure run to its end leaves nothing of hers in any column named as holding her, where she stood in every one of them', { timeout: 120_000 }, async (t) => {
    const { projectId, account, marks } = await everywhere();
    const needles = [SHE, SHE_ALSO, SHE_MAIL, SHE_KEY, SHE_PIECE, SHE_WORD, ...marks];
    const changes = async () => s.sql<Array<{ document_id: string; change: string; changes: number; ticket: string }>>`SELECT document_id, change, changes, ticket::text AS ticket
        FROM core.document_changes WHERE project_id = ${projectId} ORDER BY document_id`;
    const changed = await changes();
    const stood = new Set([...await standingIn(s, needles), ...(await standingIn(s, [account])).filter((column) => column === 'person_erasures.account')]);
    const clock = { at: AT.getTime() + 10_000 };
    const runner = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: s.db } as DatabaseHandle, masker: MASKER, now: () => clock.at });
    t.after(() => runner.close());
    for (let passes = 1; ; passes++) {
        await runner.pass();
        const [record] = await s.sql<Array<{ finished: boolean; last_failure: string | null; available_at: Date }>>`SELECT finished_at IS NOT NULL AS finished, last_failure, available_at
            FROM core.person_erasures WHERE erasure_id = ${ERASURE}`;
        if (record!.finished) break;
        // Her handles and the stores' report, which the record keeps until its end: put off at the step of the Spaces, then at her account's.
        for (const column of await standingIn(s, needles, projectId)) stood.add(column);
        assert.ok(passes < 6 && ['upkeep_pending', 'requests_in_flight'].includes(record!.last_failure ?? ''), `pass ${passes}: ${record!.last_failure}`);
        if (record!.last_failure === 'upkeep_pending') await upkeepServed(t, s);
        clock.at = record!.available_at.getTime();
    }
    const classed = [...holding].filter((column) => !(column.split('.')[0]! in ERASURE_COLUMNS));
    assert.deepEqual(classed.filter((column) => !stood.has(column)), [], 'the control: a column named as holding her where she did not stand');
    assert.deepEqual([...stood].filter((column) => !holding.has(column)), [], 'she stood in no other');
    assert.deepEqual(await standingIn(s, needles), [], 'nothing of hers left');
    assert.ok(!(await standingIn(s, [account])).includes('person_erasures.account'), 'nor her account on the record');
    // The change rows, named as holding no person and read whole by standingIn: her erasure reaches the row of each document it rewrote,
    // `erased`, one change more at a later ticket, and leaves the others as they were (storeErasure.ts, changesErased).
    const erased = (await changes()).filter((row) => row.change === 'erased');
    assert.ok(erased.length > 0, 'the control: a document of hers rewritten');
    for (const row of erased) {
        const was = changed.find((before) => before.document_id === row.document_id);
        assert.ok(was !== undefined && row.changes === was.changes + 1 && BigInt(row.ticket) > BigInt(was.ticket), JSON.stringify([was, row]));
    }
    assert.deepEqual((await changes()).filter((row) => row.change !== 'erased'), changed.filter((row) => !erased.some((e) => e.document_id === row.document_id)));
    // The destination the release that showed her went to, kept on its record past its end, naming no one (erasureRunner.ts, the registry's step).
    const [{ recipients }] = await s.sql<Array<{ recipients: Array<{ destination: string; releases: number }> }>>`SELECT recipients FROM core.person_erasures
        WHERE erasure_id = ${ERASURE}`;
    assert.deepEqual(recipients.map((r) => [r.destination, r.releases]), [['eu-model', 1]]);
});
