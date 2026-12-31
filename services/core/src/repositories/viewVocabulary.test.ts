// A reader's view of the vocabulary's counts (services/core/src/schema/clear-vocabulary.ts, core.vocabulary_counted; vocabularySummary.ts;
// readRule.ts, viewParts): for every reader -- a member, the owner, an API key's app and its end user, a stranger --, the sum of its view's
// parts is summaryOf over the units the kernel's read rule lets it read, decided on each unit's owner row, the catalog's every reader's,
// and its known identities the registry's names those units name; a commit takes the sequence's next generation for each part it
// changes and leaves every other; a part emptied and made again never meets an old generation, so a summary kept before an erasure or
// a Space's deletion is never served again. Every value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { WORD_KEYS_MOST as WIRE_WORD_KEYS_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { summaryOf } from '../../../../packages/gbtag/src/testing/summary.ts';
import {
    decideMemoryRead, delegatedNamespace, type MemoryReader, type StoredMemoryReadFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { EMBEDDING_DIMENSIONS, WORD_KEYS_MOST } from '../schema/columns.ts';
import { createViewVocabularyCache, fingerprintOf, type ReaderView } from '../search/readerView.ts';
import { viewParts } from './readRule.ts';
import { eraseDocument, erasePerson } from './storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import {
    WAITS, claimed, derivedMasker, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageKey, stageWorld, throughStages, type Received,
    type StageKey, type StageWorld,
} from './testing/stageWorld.ts';
import { KNOWN_IDENTITIES_BOUND, carriedParts, knownOfRow } from './sealedIngestFacts.ts';
import { readViewVocabulary } from './vocabularySummary.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'a1'.repeat(8)}]`;
const HIM = `[PERSON_${'b2'.repeat(8)}]`;
const THEM = `[PERSON_${'c3'.repeat(8)}]`;

/** An entry of the grammar invented of a word: its word count, then 20 base64url characters of its digest. */
const entry = (phrase: string): string => `${phrase.split(' ').length}${createHash('sha256').update(`TEST ${phrase}`).digest('base64url').slice(0, 20)}`;
/** A text's entries as the doubles invent them: one for each word of it, lower case, each once. */
const entriesOf = (text: string): string[] => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(entry))].sort();

/** A version's first stage, claimed and run to its commit; the second stage it enqueued claimed and left, so that the next claim is its own. */
async function firstStage(w: StageWorld, written: Received): Promise<void> {
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed', 'the first stage committed');
    await claimed(s, [stageJob(written, 2)]);
}

/** A page of its own document, written by a subject in a Space or by a key in its app's namespace or its end user's, committed. */
async function page(w: StageWorld, by: { readonly writer?: string; readonly clusterId?: string; readonly key?: StageKey; readonly endUser?: string }, content: string, publish = false): Promise<Received> {
    const at = { ...w, writer: by.writer ?? w.writer, clusterId: by.clusterId ?? w.clusterId };
    const written = await receive(s, at, {
        content, vocabulary: entriesOf(content.replace(/\[[A-Z]+_[0-9a-f]+\]/gu, ' ')), ...(publish ? { publish } : {}),
        ...(by.key === undefined ? {} : { key: by.key, ...(by.endUser === undefined ? {} : { owner: { kind: 'app_end_user' as const, id: `${by.key.appId}/${by.endUser}` } }) }),
    });
    await firstStage(at, written);
    return written;
}

/** The later stages' doubles of a note: its brief, a created type, a record; each stored text's entries invented of its words. */
function noteDoubles() {
    const base = laterDoubles([]);
    const proposal = {
        name: 'test_view_ledger', standard: null, description: 'TEST A ledger of the canal.', fields: [{ name: 'basin', type: 'string', description: 'TEST The basin.' }],
        succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
    };
    const record = { type: 'event', fields: { name: 'TEST lock', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants: [],
        statement: `TEST ${HER} opened the lock.`, evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [] };
    const answer = (caller: string): unknown => {
        if (caller.startsWith(BRIEF_CALLER)) return { title: 'TEST Lock', kind: 'note', summary: `TEST ${HER} opened the lock.`, parties: [], defined_terms: [], sections: [], period: null, attribution: [] };
        if (caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [proposal] };
        if (caller.startsWith(RECORDS_CALLER)) return { records: [record], passages: [] };
        throw new Error(`the model double has no answer for ${caller}`);
    };
    let n = 0;
    const apart = async (texts: readonly string[]) => texts.map(() => {
        n += 1;
        return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === n % EMBEDDING_DIMENSIONS ? 1 : 0.001));
    });
    return { doubles: { ...base, masker: derivedMasker({ vocabulary: entriesOf }), model: { ...base.model, model: { completeJson: async (call: { caller: string }) => answer(call.caller) } } }, apart };
}

type Unit = { readonly facts: StoredMemoryReadFacts | null; readonly entries: readonly string[]; readonly ids: readonly string[] };

/** Every unit of the project, each with the read facts of its owner's row as the kernel reads them; a type's version none. */
async function unitsOf(projectId: string): Promise<Unit[]> {
    const rows = await s.sql<Array<{
        entries: string[]; ids: string[]; d_cluster: string | null; d_id: string | null; d_kind: string | null; d_owner: string | null; d_publication: unknown;
        m_cluster: string | null; m_id: string | null; m_kind: string | null; m_owner: string | null; m_publication: unknown;
        m_deleted: boolean | null; m_claimed: boolean | null;
    }>>`SELECT u.entries, u.ids, d.cluster_id AS d_cluster, d.document_id AS d_id, d.owner_kind AS d_kind, d.owner_id AS d_owner, d.space_publication AS d_publication,
            m.cluster_id AS m_cluster, m.memory_id AS m_id, m.owner_kind AS m_kind, m.owner_id AS m_owner, m.space_publication AS m_publication,
            m.deleted_at IS NOT NULL AS m_deleted, m.deletion_claim IS NOT NULL AS m_claimed
        FROM core.vocabulary_units u
        LEFT JOIN core.documents d ON d.project_id = u.project_id AND d.document_id = u.document_id
        LEFT JOIN core.memories m ON m.project_id = u.project_id AND m.cluster_id = u.cluster_id AND m.memory_id = u.memory_id
        WHERE u.project_id = ${projectId}`;
    return rows.map((r) => ({
        entries: r.entries, ids: r.ids,
        facts: r.d_id !== null
            ? { projectId, clusterId: r.d_cluster!, memoryId: r.d_id, ownerKind: r.d_kind!, ownerId: r.d_owner!, deleted: false, deletionClaimed: false, spacePublication: r.d_publication ?? null }
            : r.m_id !== null
                ? { projectId, clusterId: r.m_cluster!, memoryId: r.m_id, ownerKind: r.m_kind!, ownerId: r.m_owner!, deleted: r.m_deleted!, deletionClaimed: r.m_claimed!, spacePublication: r.m_publication ?? null }
                : null,
    }));
}

/** The oracle: summaryOf over the units the kernel lets `reader` read in `spaceIds`, the catalog's every reader's, with the types of the registry's names; those that they name, the most named first, a tie by id, to the bound. */
async function oracle(projectId: string, reader: MemoryReader, spaceIds: readonly string[]) {
    const units = (await unitsOf(projectId)).filter((u) => u.facts === null || decideMemoryRead(u.facts, reader, { projectId, clusterIds: spaceIds }).readable);
    const counted = new Map<string, number>();
    for (const u of units) for (const value of new Set([...u.entries, ...u.ids])) counted.set(value, (counted.get(value) ?? 0) + 1);
    const named = new Set(units.flatMap((u) => u.ids));
    const registry = await s.sql<Array<{ id: string; type: string }>>`SELECT entity_id AS id, entity_type AS type FROM core.entity_identity
        WHERE project_id = ${projectId} AND entity_class = 'name'`;
    const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return {
        summary: summaryOf(new Map([...counted].filter(([v]) => v.length === 21)), new Map([...counted].filter(([v]) => v.length === 16)), new Map(registry.map((r) => [r.id, r.type as 'PERSON' | 'ORGANIZATION' | 'LOCATION']))),
        known: registry.filter((r) => named.has(r.id)).sort((a, b) => (counted.get(b.id)! - counted.get(a.id)!) || byCodeUnit(a.id, b.id)).slice(0, KNOWN_IDENTITIES_BOUND),
    };
}

/** The view of `reader` in `spaceIds` read now, as the first statement would read its fingerprint. */
async function viewNow(projectId: string, reader: MemoryReader, spaceIds: readonly string[]): Promise<ReaderView> {
    const parts = viewParts(reader, spaceIds);
    return { projectId, key: JSON.stringify([projectId, reader, spaceIds]), spaceIds, parts, fingerprint: fingerprintOf((await readViewVocabulary(s.db, projectId, parts)).parts) };
}

/** A cache whose reads are counted. */
function countedCache() {
    const reads = { n: 0 };
    const cache = createViewVocabularyCache({ read: async (...args) => { reads.n += 1; return readViewVocabulary(...args); } });
    return { cache, reads };
}

// @lesson -- the summary and the known identities question.mask is handed are the reader's view's, never the project's, every Space's and
// every member's private rows among them. Red with the counts' parts summed whole (vocabularySummary.ts), with the known identities the
// project's, and with a unit's audience copied wrong at its insert (documentStages.ts): a published row read private, or another owner's.
test('@lesson for every reader the view\'s parts sum to summaryOf over the units the kernel\'s read rule lets it read, the catalog\'s every reader\'s, and its known identities are the registry\'s names those units name', WAITS, async () => {
    const w = await stageWorld(s);
    const other = `TEST-other-${w.projectId}`;
    const rows = searchWorld(s);
    await rows.space(w.projectId, 'space-b');
    await rows.member(w.projectId, 'space-b', other);
    await rows.member(w.projectId, 'space-b', w.member);
    const key = await stageKey(s, w);
    await page(w, {}, `TEST ${HER} kept the private ledger of the writer.`);
    await page(w, {}, `TEST ${HIM} kept the published ledger of the writer.`, true);
    await page(w, { writer: w.member }, `TEST ${THEM} kept the private note of the member.`);
    await page(w, { writer: w.member }, 'TEST The published note of the member.', true);
    await page(w, { writer: other, clusterId: 'space-b' }, `TEST ${HER} kept the private minutes of the other.`);
    await page(w, { writer: other, clusterId: 'space-b' }, `TEST ${HIM} kept the published minutes of the other.`, true);
    await page(w, { key }, `TEST ${THEM} kept the private record of the app.`);
    await page(w, { key }, 'TEST The published record of the app.', true);
    await page(w, { key, endUser: `eu_${'e1'.repeat(12)}` }, `TEST ${HER} kept the private draft of the end user.`);
    // A published note through its later stages: its brief's unit, its record's, and a created type's, the catalog's.
    const { doubles, apart } = noteDoubles();
    const note = await receive(s, w, { content: `TEST ${HER} opened the lock of the basin.`, vocabulary: entriesOf('TEST opened the lock of the basin'), publish: true });
    const three = await throughStages(s, w, note, 3, doubles);
    assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles), embedRecords: apart }, three)).kind, 'committed');
    const units = await unitsOf(w.projectId);
    assert.deepEqual([units.filter((u) => u.facts === null).length, units.filter((u) => u.facts?.memoryId.length === 32 && u.facts.clusterId === 'default').length > 0],
        [1, true], 'the control: a created type\'s unit, the catalog\'s, and a record\'s among the units');
    const readers: Array<[string, MemoryReader, string[]]> = [
        ['the writer', { kind: 'subject', subject: w.writer }, ['default']],
        ['a member of both Spaces', { kind: 'subject', subject: w.member }, ['default', 'space-b']],
        ['the other Space\'s member', { kind: 'subject', subject: other }, ['space-b']],
        ['the owner', { kind: 'subject', subject: w.owner }, ['default', 'space-b']],
        ['the key\'s app', delegatedNamespace({ kind: 'app', id: key.appId }, { spaceIds: ['default'], readSpaceIds: [], readClear: 'forbidden' }), ['default']],
        ['the key\'s app reading its Space\'s published rows', delegatedNamespace({ kind: 'app', id: key.appId }, { spaceIds: ['default'], readSpaceIds: ['default'], readClear: 'forbidden' }), ['default']],
        ['the key\'s app reading the other Space\'s', delegatedNamespace({ kind: 'app', id: key.appId }, { spaceIds: ['default'], readSpaceIds: ['space-b'], readClear: 'forbidden' }), ['default', 'space-b']],
        ['the key\'s app reading its Space through its read cone alone', delegatedNamespace({ kind: 'app', id: key.appId }, { spaceIds: ['space-b'], readSpaceIds: ['default'], readClear: 'forbidden' }), ['default', 'space-b']],
        ['the key\'s end user', delegatedNamespace({ kind: 'app_end_user', id: `${key.appId}/eu_${'e1'.repeat(12)}` }, { spaceIds: ['default'], readSpaceIds: [], readClear: 'forbidden' }), ['default']],
        ['a stranger', { kind: 'subject', subject: 'TEST-stranger' }, []],
    ];
    const seen = new Map<string, string>();
    for (const [who, reader, spaces] of readers) {
        const view = await readViewVocabulary(s.db, w.projectId, viewParts(reader, spaces));
        const expected = await oracle(w.projectId, reader, spaces);
        assert.deepEqual(view.summary, expected.summary, `${who}: the summary`);
        assert.deepEqual(view.known, expected.known, `${who}: the known identities`);
        assert.ok(view.parts.every((p) => /^[1-9][0-9]*$/.test(p.generation)), `${who}: each part held at a generation`);
        seen.set(who, JSON.stringify(view.summary));
    }
    assert.equal(new Set(seen.values()).size, readers.length, 'the control: each reader a summary of its own');
    // An end user's request reads her rows in the key's write cone alone: through a key writing her Space and reading the other, as
    // through one of no read cone; through one reading her Space alone, none, as a stranger.
    const throughTheKey = async (spaceIds: string[], readSpaceIds: string[]) => {
        const reader = delegatedNamespace({ kind: 'app_end_user', id: `${key.appId}/eu_${'e1'.repeat(12)}` }, { spaceIds, readSpaceIds, readClear: 'forbidden' });
        const view = await readViewVocabulary(s.db, w.projectId, viewParts(reader, ['default']));
        assert.deepEqual(view.summary, (await oracle(w.projectId, reader, ['default'])).summary);
        return JSON.stringify(view.summary);
    };
    assert.equal(await throughTheKey(['default'], ['space-b']), seen.get('the key\'s end user'), 'her Space in the key\'s write cone');
    assert.equal(await throughTheKey(['space-b'], ['default']), seen.get('a stranger'), 'her Space in the key\'s read cone alone');
});

// @lesson -- a view is read again only when the counts' generation it is kept under moved. Red with a commit that raises no generation
// (core.vocabulary_counted's update of a part) and with each part counting from 1 of its own instead of the one sequence.
test('@lesson a commit takes the one sequence\'s next generation for every part it changes and leaves every other: the writer\'s view moves with its own and its Space\'s published units, never with another\'s private ones', WAITS, async () => {
    const w = await stageWorld(s);
    const writer: MemoryReader = { kind: 'subject', subject: w.writer };
    const held = async (reader: MemoryReader) => new Map((await readViewVocabulary(s.db, w.projectId, viewParts(reader, ['default']))).parts.map((p) => [`${p.kind}/${p.ownerId}`, BigInt(p.generation)]));
    await page(w, {}, 'TEST The first private page of the writer.');
    const first = await held(writer);
    await page(w, {}, 'TEST The second private page of the writer.');
    const second = await held(writer);
    const own = `unpublished/${w.writer}`;
    assert.ok(second.get(own)! > first.get(own)!, `the writer's part raised: ${first.get(own)} to ${second.get(own)}`);
    await page(w, { writer: w.member }, 'TEST A private page of the member.');
    assert.deepEqual(await held(writer), second, 'another member\'s private page: the writer\'s view as it was');
    const member = (await held({ kind: 'subject', subject: w.member })).get(`unpublished/${w.member}`)!;
    assert.ok(member > second.get(own)!, 'one sequence: the member\'s part above every generation before it');
    await page(w, { writer: w.member }, 'TEST A published page of the member.', true);
    const published = await held(writer);
    assert.ok(published.get('space/')! > member && published.get(own) === second.get(own), 'the Space\'s published part, new; the writer\'s own as it was');
});

// @lesson -- a name the view's own page names, born of its parts, is lifted whole by any write that reads it whole, a write in a Space the
// reader may not read among them: red with the view's names read as the ingest's known identities are, none born of its parts.
test('@lesson a name the view names is known to it whatever its mark: a write the reader may not read that makes it whole moves no identity the view hands', WAITS, async () => {
    const w = await stageWorld(s);
    const writer: MemoryReader = { kind: 'subject', subject: w.writer };
    await page(w, {}, `TEST ${THEM} rang the weir bell.`);
    const them = 'c3'.repeat(8);
    const known = async () => (await readViewVocabulary(s.db, w.projectId, viewParts(writer, ['default']))).known;
    await s.sql`UPDATE core.entity_identity SET parts_only = true WHERE project_id = ${w.projectId} AND entity_id = ${them}`;
    const born = await known();
    await s.sql`UPDATE core.entity_identity SET parts_only = false WHERE project_id = ${w.projectId} AND entity_id = ${them}`;
    const whole = await known();
    assert.ok(born.some((k) => k.id === them), 'the view knows the name its own page names, born of its parts');
    assert.deepEqual(whole, born, 'made whole by a write elsewhere: the view hands the same identities');
});

// @lesson -- red with a person's name's word keys its write proposes left unkept (maskedIngest.ts, claimed; masking-registry.ts,
// word_keys) or unread by a read of the project's names (vocabularySummary.ts, readViewVocabulary; sealedIngestFacts.ts, carriedParts):
// a question's "Resi" after a write of "Resi Huber" sent in clear, the masker handed no word of the name.
test('@lesson a person\'s name\'s word keys its write proposes are kept with its identity, its first claim\'s, and handed with it by the view and by a turn\'s first statement', WAITS, async () => {
    const w = await stageWorld(s);
    const her = 'a1'.repeat(8);
    const words = Array.from({ length: WORD_KEYS_MOST }, (_, n) => `mw1_${(n + 1).toString(16).padStart(64, 'd')}`);
    const content = `TEST ${HER} rang the weir bell.`;
    await firstStage(w, await receive(s, w, { content, vocabulary: entriesOf('rang the weir bell'), identityWords: { [her]: words } }));
    // The same name proposed again with other keys: its first claim's stay.
    await receive(s, w, { content, identityWords: { [her]: words.map((k) => k.replace('mw1_d', 'mw1_f')) } });
    const [row] = await s.sql<Array<{ word_keys: string[] }>>`SELECT word_keys FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${her}`;
    assert.deepEqual(row!.word_keys, words);
    const view = await readViewVocabulary(s.db, w.projectId, viewParts({ kind: 'subject', subject: w.writer }, ['default']));
    assert.deepEqual(view.known.find((k) => k.id === her), { id: her, type: 'PERSON', words }, 'the view\'s');
    const parts = carriedParts(w.projectId, w.clusterId, sql`0`, sql`SELECT 1 WHERE false`);
    const [carried] = await s.db.select({ turn: parts.knownWithWords, write: parts.known }).from(sql`(SELECT 1) AS one`);
    assert.deepEqual(carried!.turn.map(knownOfRow).find((k) => k.id === her), { id: her, type: 'PERSON', words }, 'a turn\'s first statement\'s');
    assert.deepEqual(carried!.write.map(knownOfRow).find((k) => k.id === her), { id: her, type: 'PERSON' }, 'a write\'s, whose masking reads no word of it');
});

// @lesson -- red with a CHECK of a name's word keys that holds less (masking-registry.ts, entity_identity_word_keys_chk): an e-mail's
// identity with word keys, nine keys, a key twice or one of another grammar kept, which a question would read as a person's.
test('@lesson an identity\'s word keys are a name\'s, a set of eight at most of their grammar: each other refused by its CHECK', WAITS, async () => {
    const w = await stageWorld(s);
    const key = (n: number) => `mw1_${n.toString(16).padStart(64, '0')}`;
    const insert = (id: string, cls: string, type: string, keys: readonly string[]) => s.sql`INSERT INTO core.entity_identity
        (project_id, entity_id, entity_class, entity_type, commitment, word_keys) VALUES (${w.projectId}, ${id}, ${cls}, ${type},
        ${id + createHash('sha256').update(id).digest('hex').slice(16)}, ${keys as string[]})`;
    const refused = (error: { constraint_name?: string }) => error.constraint_name === 'entity_identity_word_keys_chk';
    assert.equal(WORD_KEYS_MOST, WIRE_WORD_KEYS_MOST, 'the schema\'s bound, the wire\'s');
    const keys = (n: number) => Array.from({ length: n }, (_, k) => key(k));
    await insert('b2'.repeat(8), 'name', 'PERSON', keys(8));
    await insert('d4'.repeat(8), 'name', 'PERSON', []);
    await assert.rejects(insert('c3'.repeat(8), 'email', 'EMAIL', keys(8)), refused, 'an e-mail\'s');
    await assert.rejects(insert('c3'.repeat(8), 'name', 'PERSON', keys(9)), refused, 'nine');
    await assert.rejects(insert('c3'.repeat(8), 'name', 'PERSON', [...keys(7), key(1)]), refused, 'one twice');
    await assert.rejects(insert('c3'.repeat(8), 'name', 'PERSON', [...keys(7), `ml1_${'0'.repeat(64)}`]), refused, 'another grammar');
});

// @lesson -- past its bound a view's known identities are cut by its own counts, never by a name's first claim, any write's: a private
// page of a Space the reader may not read, naming one of the reader's names first, would cut it. Red with the cut by the first claim, by
// the id alone and by the least named first: the name the reader's rows name most, of the highest id, is kept by its counts alone.
test('@lesson past the bound a view\'s known identities are cut by its own counts: the name its rows name most is kept, and a private page of another Space that named it first moves none', { timeout: 600_000 }, async () => {
    const id = (i: number): string => (0x5000 + i).toString(16).padStart(16, '0');
    const tag = (i: number): string => `[PERSON_${id(i)}]`;
    const total = KNOWN_IDENTITIES_BOUND + 1;
    const known = async (othersFirst: boolean) => {
        const w = await stageWorld(s);
        const other = `TEST-other-${w.projectId}`;
        await searchWorld(s).space(w.projectId, 'space-b');
        await searchWorld(s).member(w.projectId, 'space-b', other);
        if (othersFirst) await page(w, { writer: other, clusterId: 'space-b' }, `TEST ${tag(total - 1)} met the auditor at noon.`);
        for (let start = 0; start < total; start += 410) {
            const named = Array.from({ length: Math.min(410, total - start) }, (_, k) => tag(start + k));
            await page(w, {}, `TEST ${(start === 0 ? [...named, tag(total - 1)] : named).join(' and ')} kept the ledger.`);
        }
        const view = await readViewVocabulary(s.db, w.projectId, viewParts({ kind: 'subject', subject: w.writer }, ['default']));
        return { summary: view.summary, ids: view.known.map((k) => k.id) };
    };
    const alone = await known(false);
    const crossed = await known(true);
    assert.deepEqual([alone.ids.length, crossed.summary], [KNOWN_IDENTITIES_BOUND, alone.summary], 'the controls: the bound reached; the same summary in both');
    assert.ok(alone.ids.includes(id(total - 1)) && !alone.ids.includes(id(total - 2)), 'the name named twice kept, the highest id of those named once cut');
    assert.deepEqual(crossed.ids, alone.ids, 'the known identities, as the reader\'s own rows decide them');
});

// @lesson -- an erasure moves the counts it takes out, and a summary kept before it is never served again: red with an erasure's commit
// that raised no generation, and with a part's own counter from 1, under which a part emptied and made again met its old generation.
test('@lesson after an erasure the view\'s summary holds none of the erased text\'s entries nor her id, and the summary kept before it is not served', WAITS, async () => {
    const w = await stageWorld(s);
    const writer: MemoryReader = { kind: 'subject', subject: w.writer };
    const { cache, reads } = countedCache();
    const erased = await page(w, {}, 'TEST The sluice keeper wrote it.');
    await page(w, {}, 'TEST The lock keeper wrote it.');
    const before = await cache.of(s.db, await viewNow(w.projectId, writer, ['default']));
    assert.ok(before.summary.entries.includes(entry('sluice')), 'the control: the page\'s words in the summary');
    await cache.of(s.db, await viewNow(w.projectId, writer, ['default']));
    assert.equal(reads.n, 1, 'the control: kept, read once');
    await eraseDocument(s.db, { projectId: w.projectId, documentId: erased.documentId });
    const after = await cache.of(s.db, await viewNow(w.projectId, writer, ['default']));
    assert.deepEqual([reads.n, after.summary.entries.includes(entry('sluice')), after.summary.entries.includes(entry('lock'))], [2, false, true],
        'the document erased, its part kept by the other page: read again, its words gone');
    await page(w, {}, `TEST ${HER} and ${HIM} signed the weir log.`);
    const named = await cache.of(s.db, await viewNow(w.projectId, writer, ['default']));
    assert.ok(named.summary.ids.includes('a1'.repeat(8)) && named.known.some((k) => k.id === 'a1'.repeat(8)), 'the control: her id and her name known');
    await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('erased by her tag alone'); });
    const without = await cache.of(s.db, await viewNow(w.projectId, writer, ['default']));
    assert.deepEqual([reads.n, without.summary.ids.includes('a1'.repeat(8)), without.summary.ids.includes('b2'.repeat(8))], [4, false, true], 'her erasure: read again, her id gone, his kept');
});

// @lesson -- a Space deleted and made again under its id holds its parts anew; red with a part's own counter from 1: its first commit
// meets the generation the old part's first commit held, and the summary kept of the old Space is served.
test('@lesson a Space deleted and made again never meets an old generation: the view\'s summary of the old Space is not served for the new', WAITS, async () => {
    const w = await stageWorld(s);
    const rows = searchWorld(s);
    await rows.space(w.projectId, 'space-c');
    await rows.member(w.projectId, 'space-c', w.writer);
    const writer: MemoryReader = { kind: 'subject', subject: w.writer };
    const { cache, reads } = countedCache();
    await page(w, { clusterId: 'space-c' }, 'TEST The culvert of the old Space.');
    const old = await cache.of(s.db, await viewNow(w.projectId, writer, ['space-c']));
    assert.ok(old.summary.entries.includes(entry('culvert')), 'the control: the old Space\'s page');
    await s.sql`DELETE FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = 'space-c'`;
    assert.deepEqual((await readViewVocabulary(s.db, w.projectId, viewParts(writer, ['space-c']))).parts, [], 'the control: its parts gone with it');
    await rows.space(w.projectId, 'space-c');
    await rows.member(w.projectId, 'space-c', w.writer);
    await page(w, { clusterId: 'space-c' }, 'TEST The causeway of the new Space.');
    const made = await cache.of(s.db, await viewNow(w.projectId, writer, ['space-c']));
    assert.deepEqual([reads.n, made.summary.entries.includes(entry('causeway')), made.summary.entries.includes(entry('culvert'))], [2, true, false], 'the new Space\'s summary, read again');
});
