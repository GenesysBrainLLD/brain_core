// The walk of what a deletion takes was made into (derivedAnswers.ts): the answers resting on a write it takes, on a write derived from one, or
// on a version it takes, in any thread and any Space, retired with every later answer of their threads, and of the turns it takes; every turn,
// every answer before, and another thread's answers kept column by column. Then its plan, on a project of many derived writes and many answers:
// each level read by its index of the sources. Every value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { NOTHING_TAKEN, RETIRED_NOTES, derivedWrites, retireDerived } from './derivedAnswers.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { statementLog } from './testing/statementLog.ts';
import { stageWorld, threadOf, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 300_000 };
const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const PERSON = `[PERSON_${hex(8)}]`;

type Row = Record<string, unknown>;

/** Every message of the project, each whole, by its place. */
async function messagesOf(w: StageWorld): Promise<Row[]> {
    return [...await s.sql<Row[]>`SELECT * FROM core.conversation_messages WHERE project_id = ${w.projectId} ORDER BY cluster_id, conversation_id, position`];
}

/** What an answer the walk planted holds: a tag in its text and member, a name's keys, results and a released answer, beside its sources. */
const holding = (sources: Row): Row => ({
    text: `It was ${PERSON}.`, tags: [PERSON], erasure_keys: [`ek1_${hex(32)}`], piece_keys: [`ec1_${hex(32)}`], entries: [`1${'E'.repeat(20)}`],
    answer: s.sql.json({ member: { text: `It was ${PERSON}.` }, memory: {} }), results: s.sql.json([{ handle: '[RESULT_1]' }]), released: Buffer.from('sealed'), ...sources,
});

/** A derived write planted in the world's Space, its sources given, as a stage saves one. */
async function derivedWrite(w: StageWorld, ns: string, sources: readonly string[]): Promise<void> {
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'family', memory_id: hex(16), masked_by: 'TEST masker',
        sources: [...sources], generating_call: sources.length === 0 ? null : `brief:doc_${hex(16)}` } as never)}`;
}

/** An answer as the walk leaves it: its place, its id, when it was written, its role kept; all else of what it held gone. */
const retiredAs = (m: Row): Row => ({
    ...m, text: RETIRED_NOTES.deleted, entries: [], tags: [], erasure_keys: [], piece_keys: [], answer: {}, results: null, released: null, source_writes: [], source_versions: [], source_facts: [],
});

// @lesson -- red with the answers found by their writes, their versions or their facts alone, with a thread's later answers left, with a turn or
// an answer before the first found taken, or with an answer of a thread that rests on nothing taken taken (derivedAnswers.ts, retireDerived).
test('@lesson an answer resting on a write, a version or a fact a deletion takes is retired in any thread and any Space, with every later answer of its thread; every turn, every answer before it, another thread\'s answers kept column by column', WAITS, async () => {
    const w = await stageWorld(s);
    await searchWorld(s).space(w.projectId, 'second');
    const elsewhere = { ...w, clusterId: 'second' };
    const [taken, other] = [hex(8), hex(8)];
    const version = `doc_${hex(16)}:2`;
    const [fact, kept] = [`8${hex(16).slice(1)}`, `9${hex(16).slice(1)}`];
    const owner = { kind: 'subject' as const, id: w.writer };
    const a = await threadOf(s, w, owner, [
        { text: 'Who signed?', answer: 'An answer before.', answerRow: holding({ source_writes: [other] }) },
        { text: 'Who paid?', answer: 'It rests on it.', answerRow: holding({ source_writes: [other, taken] }) },
        { text: 'And then?', answer: 'A later answer.', answerRow: holding({}) },
    ]);
    const b = await threadOf(s, elsewhere, owner, [{ text: 'When?', answer: 'It saw the version.', answerRow: holding({ source_versions: [version] }) }]);
    const c = await threadOf(s, w, owner, [{ text: 'Where?', answer: 'Another source.', answerRow: holding({ source_writes: [other], source_versions: [`doc_${hex(16)}:1`], source_facts: [kept] }) }]);
    const d = await threadOf(s, w, owner, [{ text: 'Kept?', answer: 'Its thread listed it.', answerRow: holding({ source_facts: [kept, fact] }) }]);
    const before = await messagesOf(w);
    const { retired } = await s.db.transaction((tx) => retireDerived(tx, w.projectId, { writes: [taken], versions: [version], facts: [fact], copies: [] }, 'deleted'));
    assert.equal(retired, 4, 'the answer resting on the write, the later one of its thread, the one that saw the version, the one its thread listed the fact');
    const after = await messagesOf(w);
    const gone = new Set([`${w.clusterId}/${a.conversationId}/4`, `${w.clusterId}/${a.conversationId}/6`, `second/${b.conversationId}/2`, `${w.clusterId}/${d.conversationId}/2`]);
    assert.deepEqual(after, before.map((m) => (gone.has(`${m.cluster_id}/${m.conversation_id}/${m.position}`) ? retiredAs(m) : m)),
        'the four answers retired in place, every other row as it was');
    assert.equal(after.filter((m) => m.conversation_id === c.conversationId).length, 2, 'the control: the other thread\'s turn and answer');
    assert.equal((await s.db.transaction((tx) => retireDerived(tx, w.projectId, { writes: [taken], versions: [version], facts: [fact], copies: [] }, 'deleted'))).retired, 0, 'a second walk retires none again');
});

// @lesson -- red with the facts' list of an answer's sources held to no grammar, or admitted on a turn (conversation_messages_sources_chk), or a
// walk handed facts alone that retires none (derivedAnswers.ts, retireDerived's first condition).
test('@lesson an answer names among its sources a set of facts\' ids of the reserved form alone, a turn none; a fact\'s id alone finds it', WAITS, async () => {
    const w = await stageWorld(s);
    const owner = { kind: 'subject' as const, id: w.writer };
    const refused = async (row: Row, what: string) => {
        await assert.rejects(threadOf(s, w, owner, [{ text: 'Kept?', answer: 'It lists it.', answerRow: row }]),
            (error: { code?: string; constraint_name?: string }) => error.code === '23514' && error.constraint_name === 'conversation_messages_sources_chk', what);
    };
    const fact = `8${hex(16).slice(1)}`;
    await refused({ source_facts: [`7${hex(16).slice(1)}`] }, 'a client\'s id');
    await refused({ source_facts: [fact.toUpperCase()] }, 'capitals');
    await refused({ source_facts: [fact, fact] }, 'one twice');
    const a = await threadOf(s, w, owner, [{ text: 'Kept?', answer: 'It lists it.', answerRow: { source_facts: [fact] } }]);
    // A fact no write or version of which a deletion takes, its stages having staged none: its id alone finds the answer.
    assert.equal((await s.db.transaction((tx) => retireDerived(tx, w.projectId, { writes: [], versions: [], facts: [fact], copies: [] }, 'deleted'))).retired, 1, 'found by the fact alone');
    await s.sql`UPDATE core.conversation_messages SET source_facts = '{}' WHERE conversation_id = ${a.conversationId}`;
    await assert.rejects(s.sql`UPDATE core.conversation_messages SET source_facts = ${[fact]} WHERE conversation_id = ${a.conversationId} AND role = 'turn'`,
        (error: { code?: string; constraint_name?: string }) => error.code === '23514' && error.constraint_name === 'conversation_messages_sources_chk', 'a turn\'s');
});

// @lesson -- red with the walk's sources read at the writes taken alone, at one level of derivation, or with a write named by none of them
// followed (derivedAnswers.ts, derivedOf).
test('@lesson a write derived from one taken carries the walk to its end: an answer resting on a write derived from a derived write is retired, one resting on an unrelated derived write is not', WAITS, async () => {
    const w = await stageWorld(s);
    const [page, brief, section, unrelated] = [hex(8), hex(8), hex(8), hex(8)];
    await derivedWrite(w, page, []);
    await derivedWrite(w, brief, [page]);
    await derivedWrite(w, section, [brief]);
    await derivedWrite(w, unrelated, [hex(8)]);
    assert.deepEqual(await derivedWrites(s.db, w.projectId, [page]), [page, brief, section].sort(), 'the writes derived from the page, to their end');
    const owner = { kind: 'subject' as const, id: w.writer };
    const resting = await threadOf(s, w, owner, [{ text: 'Who?', answer: 'From the section.', answerRow: holding({ source_writes: [section] }) }]);
    const apart = await threadOf(s, w, owner, [{ text: 'What?', answer: 'From elsewhere.', answerRow: holding({ source_writes: [unrelated] }) }]);
    assert.equal((await s.db.transaction((tx) => retireDerived(tx, w.projectId, { writes: [page], versions: [], facts: [], copies: [] }, 'deleted'))).retired, 1);
    const [one] = await s.sql<Row[]>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${resting.conversationId} AND role = 'answer'`;
    const [two] = await s.sql<Row[]>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${apart.conversationId} AND role = 'answer'`;
    assert.deepEqual([one!.text, two!.text], [RETIRED_NOTES.deleted, 'It was ' + PERSON + '.']);
});

// @lesson -- red with a turn taken retiring the answers before it, or none after it (derivedAnswers.ts, walkOf's threads and an own row's place),
// or one retired already retired again (`held`, answer <> '{}'): counted twice, a row written again.
test('@lesson a turn taken retires every later answer of its thread, never one before it; taken again, it retires none again', WAITS, async () => {
    const w = await stageWorld(s);
    const owner = { kind: 'subject' as const, id: w.writer };
    const a = await threadOf(s, w, owner, [
        { text: 'One?', answer: 'First.', answerRow: holding({}) }, { text: 'Two?', answer: 'Second.', answerRow: holding({}) }, { text: 'Three?', answer: 'Third.', answerRow: holding({}) },
    ]);
    // The turn at place 3 its deletion's own, taken by it after the walk, every later answer of its thread going from it.
    const turn = sql`SELECT m.cluster_id, m.conversation_id, m.position, m.tier3_ns AS ns, true AS place, true AS going FROM core.conversation_messages m
        WHERE m.project_id = ${w.projectId} AND m.conversation_id = ${a.conversationId} AND m.position = 3`;
    assert.equal((await s.db.transaction((tx) => retireDerived(tx, w.projectId, NOTHING_TAKEN, 'deleted', turn))).retired, 2);
    const texts = await s.sql<Array<{ position: number; text: string }>>`SELECT position, text FROM core.conversation_messages WHERE conversation_id = ${a.conversationId} AND role = 'answer' ORDER BY position`;
    assert.deepEqual(texts.map((m) => [m.position, m.text]), [[2, `It was ${PERSON}.`], [4, RETIRED_NOTES.deleted], [6, RETIRED_NOTES.deleted]]);
    assert.equal((await s.db.transaction((tx) => retireDerived(tx, w.projectId, NOTHING_TAKEN, 'deleted', turn))).retired, 0,
        'taken again: none retired again');
});

// @lesson -- red with one note for every retirement (derivedAnswers.ts, walkOf's `retired`): an answer retired for a source the masking profile
// withholds, or that named a person erased, and the later answer of its thread, which reads it, retired with it for the same cause, say a deletion.
test('@lesson each retired answer, and each later answer of its thread retired with it, says why: a source it rested on deleted, withheld by the masking profile, or naming a person erased', WAITS, async () => {
    const w = await stageWorld(s);
    const owner = { kind: 'subject' as const, id: w.writer };
    assert.equal(new Set(Object.values(RETIRED_NOTES)).size, 3, 'the control: three notes, one a cause');
    for (const because of ['deleted', 'withheld', 'erased'] as const) {
        const taken = hex(8);
        const a = await threadOf(s, w, owner, [
            { text: 'Before?', answer: 'Before it.', answerRow: holding({}) }, { text: 'Who paid?', answer: 'It rests on it.', answerRow: holding({ source_writes: [taken] }) },
            { text: 'And then?', answer: 'A later answer.', answerRow: holding({}) },
        ]);
        assert.equal((await s.db.transaction((tx) => retireDerived(tx, w.projectId, { ...NOTHING_TAKEN, writes: [taken] }, because))).retired, 2, because);
        const texts = await s.sql<Array<{ position: number; text: string }>>`SELECT position, text FROM core.conversation_messages WHERE conversation_id = ${a.conversationId} AND role = 'answer' ORDER BY position`;
        assert.deepEqual(texts.map((m) => [m.position, m.text]), [[2, `It was ${PERSON}.`], [4, RETIRED_NOTES[because]], [6, RETIRED_NOTES[because]]], `${because}: the answer resting on it and the later one`);
    }
});

type PlanNode = { 'Relation Name'?: string; 'Node Type': string; 'Index Name'?: string; Plans?: PlanNode[] };

/** A logged detail's parameters, `$1 = '...', $2 = NULL`, as values: each text unquoted, NULL null. */
function parametersOf(detail: string): Array<string | null> {
    const values: Array<string | null> = [];
    for (const [, quoted, none] of detail.matchAll(/\$\d+ = (?:'((?:[^']|'')*)'|(NULL))/gu)) values.push(none === 'NULL' ? null : quoted!.replaceAll("''", "'"));
    return values;
}

// @lesson -- red with an index of the sources dropped (tier3_namespaces_sources_idx, conversation_messages_source_writes_idx, _source_versions_idx,
// _source_facts_idx or _source_types_idx), or a level, or a deletion's own rows, read by a condition no index serves: the walk then reads every
// namespace or every message; or with a list of writes, versions, facts or types handed whole to the index's condition (derivedAnswers.ts, restingOn), whose hundreds the planner
// holds every message against, or in parts the planner may hold every message of a small project against, each of them (its OFFSET 0).
test('@lesson the walk reads each level by an index of the sources: the derived writes by tier3_namespaces_sources_idx, the answers by their writes\', their versions\', their facts\' and their types\' indexes, a deletion\'s own rows by their places, no table read whole, on a project of a thousand answers or of many, however many writes, versions, facts and types a deletion took', WAITS, async () => {
    const w = await stageWorld(s);
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, cluster_id, ns, owner_kind, memory_id, masked_by, sources, generating_call)
        SELECT ${w.projectId}, ${w.clusterId}, pg_catalog.substr(pg_catalog.md5('n' || i), 1, 16), 'family', pg_catalog.md5('m' || i), 'TEST masker',
            CASE WHEN i > 2000 THEN ARRAY[pg_catalog.substr(pg_catalog.md5('n' || (i - 2000)), 1, 16)] ELSE '{}' END, CASE WHEN i > 2000 THEN 'brief:x' END
        FROM pg_catalog.generate_series(1, 6000) AS i`;
    await s.sql`INSERT INTO core.conversations (project_id, cluster_id, conversation_id, actor_kind, actor_id, owner_kind, owner_id, creation_key_digest, creation_fingerprint, private, off_record, last_position)
        SELECT ${w.projectId}, ${w.clusterId}, 'conv_' || pg_catalog.substr(pg_catalog.md5('c' || i), 1, 24), 'subject', ${w.writer}, 'subject', ${w.writer},
            pg_catalog.md5('k' || i) || pg_catalog.md5('K' || i), pg_catalog.md5('f' || i) || pg_catalog.md5('F' || i), false, false, 20
        FROM pg_catalog.generate_series(1, 2000) AS i`;
    const answered = async (from: number, to: number) => {
        await s.sql`INSERT INTO core.conversation_messages (project_id, cluster_id, conversation_id, position, role, family_id, text, answer, source_writes, source_versions, source_facts,
            source_types)
            SELECT ${w.projectId}, ${w.clusterId}, 'conv_' || pg_catalog.substr(pg_catalog.md5('c' || (i % 2000 + 1)), 1, 24), i / 2000 * 2 + 2, 'answer',
                '8' || pg_catalog.substr(pg_catalog.md5('a' || i), 2), 'An answer.', '{"member":{"text":"An answer."}}',
                ARRAY[pg_catalog.substr(pg_catalog.md5('n' || (i % 6000 + 1)), 1, 16)], ARRAY['doc_' || pg_catalog.md5('d' || (i % 3000)) || ':1'],
                CASE WHEN i % 4 = 0 THEN ARRAY['9' || pg_catalog.substr(pg_catalog.md5('f' || (i % 5000)), 2)] ELSE '{}' END,
                CASE WHEN i % 5 = 0 THEN ARRAY['typ_' || pg_catalog.substr(pg_catalog.md5('t' || (i % 40)), 1, 24) || ':1'] ELSE '{}' END
            FROM pg_catalog.generate_series(${from}::int, ${to}::int) AS i`;
        await s.sql`ANALYZE core.tier3_namespaces, core.conversation_messages`;
    };
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    const product = connectDatabase(log.url, { max: 1 });
    try {
        const first = (await s.sql<Array<{ ns: string }>>`SELECT pg_catalog.substr(pg_catalog.md5('n1'), 1, 16) AS ns`)[0]!.ns;
        // Walked in a transaction undone, so that the statement is planned below on the rows as they were.
        // A walk of what a deletion took elsewhere, and one with its own rows too: a turn and its answer, every later answer of the thread going from the turn.
        const conversation = (await s.sql<Array<{ c: string }>>`SELECT 'conv_' || pg_catalog.substr(pg_catalog.md5('c1'), 1, 24) AS c`)[0]!.c;
        const own = sql`SELECT m.cluster_id, m.conversation_id, m.position, m.tier3_ns AS ns, m.position = 2 AS place, true AS going FROM core.conversation_messages m
            WHERE m.project_id = ${w.projectId} AND m.cluster_id = ${w.clusterId} AND m.conversation_id = ${conversation} AND m.position IN (2, 4)`;
        const taken = { writes: [first], versions: [`doc_${'0'.repeat(32)}:1`], facts: [`9${'0'.repeat(31)}`], copies: [], types: [`typ_${'0'.repeat(24)}:1`] };
        const ids = Array.from({ length: 500 }, (_, i) => i.toString(16).padStart(31, '0'));
        const many = { ...taken, writes: ids.map((id) => id.slice(-16)), versions: ids.map((id) => `doc_0${id}:1`), facts: ids.map((id) => `9${id}`), types: ids.map((id) => `typ_${id.slice(-24)}:1`) };
        let seen = 0;
        for (const [from, to, asked] of [[0, 999, [[many]]], [1_000, 19_999, [[taken], [taken, own], [many]]]] as const) {
            await answered(from, to);
            await product.db.transaction(async (tx) => {
                for (const [what, rows] of asked) await retireDerived(tx, w.projectId, what, 'deleted', rows);
                tx.rollback();
            }).catch(() => undefined);
            const walks = log.logged().filter((l) => l.statement.includes('core.tier3_namespaces') && l.statement.includes('conversation_messages')).slice(seen);
            seen += walks.length;
            assert.equal(walks.length, asked.length, 'the control: the walks\' statements logged');
            for (const walk of walks) {
                const text = walk.statement.replace(/^(execute [^:]*|statement): /u, '');
                const [plan] = await s.sql.unsafe<Array<{ 'QUERY PLAN': Array<{ Plan: PlanNode }> }>>(`EXPLAIN (FORMAT JSON) ${text}`, parametersOf(walk.detail));
                const reads: Array<[string | null, string, string | null]> = [];
                const visit = (node: PlanNode) => {
                    if (node['Relation Name'] !== undefined || node['Index Name'] !== undefined) reads.push([node['Relation Name'] ?? null, node['Node Type'], node['Index Name'] ?? null]);
                    for (const child of node.Plans ?? []) visit(child);
                };
                visit(plan!['QUERY PLAN'][0]!.Plan);
                const indexes = new Set(reads.map(([, , index]) => index));
                for (const index of ['tier3_namespaces_sources_idx', 'conversation_messages_source_writes_idx', 'conversation_messages_source_versions_idx',
                    'conversation_messages_source_facts_idx', 'conversation_messages_source_types_idx']) {
                    assert.ok(indexes.has(index), `${index} read: ${JSON.stringify(reads)}`);
                }
                assert.deepEqual(reads.filter(([relation, type]) => type === 'Seq Scan' && (relation === 'conversation_messages' || relation === 'tier3_namespaces')), [],
                    `no table of the walk read whole: ${JSON.stringify(reads)}`);
            }
        }
    } finally {
        await product.close();
        await log.close();
    }
});
