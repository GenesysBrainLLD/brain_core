// A person's erasure proposed and confirmed (personErasures.ts), on the real database: given one of her identities, the proposal at the
// current generation holds her class's identities an administrator's links reach, the writings of a URL standing for one of them, and
// the identifiers, domains, e-mails and phones a write holds beside her, each by its relation, and nothing of another person's class;
// each candidate with the masked passage it stands in; the confirmation writes the record and its audit line only for ids its generation's
// proposal holds, at a generation the project keeps, and names one erasure for one operation asked again; and the list of those not finished
// is read off their own index. Every id is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { MAX_ERASURE_IDENTITIES } from '../../../../packages/masker-wire/src/index.ts';
import { CONFIRMED_MOST } from '../../../../packages/surface/src/index.ts';
import { PERSON_ERASURE_IDENTITIES_MOST } from '../schema/person-erasures.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { administrationRefusal } from './administration.ts';
import { publishGeneration } from './identityGenerations.ts';
import { writeClasses, type ClassesOperation } from './identityClasses.ts';
import { confirmErasure, listPersonErasures, readErasureProposal, type ErasureConfirmation } from './personErasures.ts';
import { postgresError } from './postgresError.ts';
import { candidatePassages } from './storeErasure.ts';
import { askedOnce, classesWorld, sessionProof, type ClassesWorld } from './testing/classesWorld.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { claimed, embedder, firstPorts, lockWaits, receive, stageJob, stageWorld } from './testing/stageWorld.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';

/** The masker's computation of the classes, as its double computes it on no state. */
const CLASSES = classesDouble();

let s: ScratchDatabase;
const AT = Date.UTC(2026, 10, 27, 12, 0, 0);
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

// H and H2 hers, linked; W a writing of a URL standing for H; M and P an e-mail and a phone seen beside her; O a firm seen beside her, no
// candidate; A and B another person's class, B seen beside A alone and C a writing standing for A; J an identity under her root that no
// administrator linked, as a judge's link would leave one.
const [H, H2, W, M, P, O, A, B, C, J] = ['0c0c0c0c0c0c0c0c', '0c1c1c1c1c1c1c1c', '0d0d0d0d0d0d0d0d', '0e0e0e0e0e0e0e0e', '0f0f0f0f0f0f0f0f', '1a1a1a1a1a1a1a1a',
    '0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '1c1c1c1c1c1c1c1c', '1d1d1d1d1d1d1d1d'];
const NAMES: ReadonlyArray<readonly [string, string]> = [[H, 'PERSON'], [H2, 'PERSON'], [W, 'PERSON'], [O, 'ORGANIZATION'], [A, 'PERSON'], [C, 'PERSON'], [J, 'PERSON']];
const VALUES: ReadonlyArray<readonly [string, string, string]> = [[M, 'email', 'EMAIL'], [P, 'phone', 'PHONE'], [B, 'email', 'EMAIL']];
const link = (a: string, b: string): ClassesOperation => ({ kind: 'link', pair: [a, b], type: null });
const asAdmin = async (w: ClassesWorld, operation: ClassesOperation) => writeClasses(s.db, CLASSES, await sessionProof(s, w.admin, 'admin', AT), w.projectId, operation, askedOnce(), AT + 2_000);

/** A world of her identities and another's, her class linked, a page's relations of each written as its first stage writes them. */
async function world(): Promise<ClassesWorld> {
    const w = await classesWorld(s, 'proposal', NAMES);
    for (const [id, kind, type] of VALUES) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, ${kind}, ${type}, ${id.repeat(4)})`;
    }
    await asAdmin(w, link(H, H2));
    await asAdmin(w, link(A, C));
    for (const [ns, seen, writings] of [['1'.repeat(16), [H, M, P, O], [[W, H]]], ['2'.repeat(16), [A, B], [[C, A]]]] as const) {
        await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${ns}, 'family', 's1', ${'9'.repeat(32)}, '{}')`;
        for (const id of seen) await s.sql`INSERT INTO core.seen_together (project_id, ns, entity_id) VALUES (${w.projectId}, ${ns}, ${id})`;
        for (const [writing, standsFor] of writings) await s.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${ns}, ${writing}, ${standsFor})`;
    }
    return w;
}

const propose = async (w: Pick<ClassesWorld, 'projectId' | 'admin'>, identity: string, subject = w.admin) =>
    readErasureProposal(s.db, await sessionProof(s, subject, 'admin', AT), w.projectId, identity);
const listed = (read: Awaited<ReturnType<typeof propose>>) => read.candidates.map((c) => [c.relation, c.id, c.type, c.ns]);

test('the proposal holds her class, the writings of a URL standing for her and the values seen beside her, each by its relation, and nothing of another person\'s', async () => {
    const w = await world();
    const read = await propose(w, H);
    assert.equal(read.generation, 2);
    assert.deepEqual(listed(read), [
        ['class', H, 'PERSON', null], ['class', H2, 'PERSON', null], ['seen', M, 'EMAIL', '1'.repeat(16)], ['seen', P, 'PHONE', '1'.repeat(16)],
        ['url', W, 'PERSON', '1'.repeat(16)],
    ]);
    // Asked of her other identity, the same; asked of the other person, his alone.
    assert.deepEqual(listed(await propose(w, H2)), listed(read));
    assert.deepEqual(listed(await propose(w, A)).map(([relation, id]) => [relation, id]), [['class', A], ['class', C], ['seen', B]],
        'his writing C is his class\'s own, never a candidate twice');
});

/** A page received and cut into its passages by its first stage, its later stages left. */
async function stored(w: Awaited<ReturnType<typeof stageWorld>>, content: string, options: { readonly inPart?: readonly string[]; readonly namespace?: string } = {}) {
    const written = await receive(s, w, { content, ...options });
    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    return written;
}

// @lesson -- red with what stands beside her sought on the pages that write her as a person alone (personErasures.ts, `in_passage`): of a card's line, which wrote her name before a
// sentence said who she is, the e-mail is not proposed; red with the whole page's proposed, another contact's e-mail among it, or another name that her passage writes; or with a candidate's passage sought by the tag that its
// registry's type makes alone (storeErasure.ts, candidatePassages): she is shown in no passage.
test('@lesson where a passage names her under another type than a person\'s, the values beside her are its own, and none of the rest of its page; and the passage a candidate is shown in is one that writes it under any of its tags', async () => {
    const w = await stageWorld(s), byOwner = { projectId: w.projectId, admin: w.owner };
    const line = `TEST CARD [LOCATION_${H}] [ORGANIZATION_${'c4'.repeat(8)}] [EMAIL_${M}]`;
    const page = await stored(w, `${line}\n\nTEST [PERSON_${A}] writes from [EMAIL_${B}].`, { inPart: [H] });
    // A firm's page, with a phone too, which is no candidate of an erasure of the firm.
    await stored(w, `TEST [ORGANIZATION_${O}] answers at [PHONE_${P}].`);
    // A sentence says who she is, and is deleted since.
    const sentence = await stored(w, `TEST [PERSON_${H}] signed.`);
    await s.sql`DELETE FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${sentence.documentId}`;
    const passages = await s.sql<Array<{ ns: string; text: string; type: string }>>`SELECT p.tier3_ns AS ns, p.text, e.entity_type AS type FROM core.passages p, core.entity_identity e
        WHERE p.project_id = ${w.projectId} AND e.project_id = p.project_id AND e.entity_id = ${H} AND p.document_id = ${page.documentId} ORDER BY p.ordinal`;
    assert.deepEqual(passages.map(({ text, type }) => [text.includes(H), type]), [[true, 'PERSON'], [false, 'PERSON']], 'the control: her name under another type than the registry\'s, in one of the page\'s two passages');
    const { ns } = passages[0]!;
    assert.deepEqual(listed(await propose(byOwner, H)), [['class', H, 'PERSON', null], ['seen', M, 'EMAIL', ns]]);
    assert.deepEqual(listed(await propose(byOwner, O)), [['class', O, 'ORGANIZATION', null]], 'a firm\'s: itself alone');
    assert.deepEqual(listed(await propose(byOwner, A)), [['class', A, 'PERSON', null], ['seen', B, 'EMAIL', ns], ['seen', M, 'EMAIL', ns]], 'of whom the page says as a person: the page\'s');
    const standing = new Map((await candidatePassages(s.db, w.projectId, [H, O].map((id) => ({ tag: `[PERSON_${id}]`, ns: null })))).map((p) => [p.tag, p.text]));
    assert.deepEqual([standing.get(`[PERSON_${H}]`), standing.get(`[PERSON_${O}]`)], [line, `TEST [ORGANIZATION_${O}] answers at [PHONE_${P}].`]);
});

// @lesson -- red with the values of a passage that names her under another type ranked among those of the writes that name her as a person (personErasures.ts, `rank`): a value proposed at
// first gives its place to one of them where the list is cut, or is shown in the passage of the card's line in the place of its own.
test('@lesson what a passage that names her under another type adds comes past every other candidate: it takes the place of none where the list is cut, and a value that a write saw beside her keeps the write', async () => {
    const w = await stageWorld(s), byOwner = { projectId: w.projectId, admin: w.owner }, [card, letter] = ['a1'.repeat(8), 'b2'.repeat(8)];
    await stored(w, `TEST CARD [LOCATION_${H}] [EMAIL_${M}] [PHONE_${P}]`, { inPart: [H], namespace: card });
    await stored(w, `TEST [PERSON_${H}] wrote from [EMAIL_${M}].`, { namespace: letter });
    assert.deepEqual(listed(await propose(byOwner, H)), [['class', H, 'PERSON', null], ['seen', M, 'EMAIL', letter], ['seen', P, 'PHONE', card]]);
    const many = Array.from({ length: PERSON_ERASURE_IDENTITIES_MOST - 2 }, (_, i) => `f${i.toString(16).padStart(15, '0')}`);
    await s.sql`INSERT INTO core.entity_identity ${s.sql(many.map((id) => ({ project_id: w.projectId, entity_id: id, entity_class: 'email', entity_type: 'EMAIL', commitment: id.repeat(4) })))}`;
    await s.sql`INSERT INTO core.seen_together ${s.sql(many.map((id) => ({ project_id: w.projectId, ns: letter, entity_id: id })))}`;
    const read = await propose(byOwner, H);
    assert.deepEqual([read.truncated, read.candidates.map((c) => c.id)], [true, [H, M, ...many]]);
});

test('an identity the step linked under her root, which no administrator\'s link reaches, is proposed as the step\'s beside her class and confirmed as one', async () => {
    const w = await world();
    await s.db.transaction((tx) => publishGeneration(tx, w.projectId, [{ id: H2, root: H }, { id: J, root: H }]));
    const read = await propose(w, H);
    assert.equal(read.generation, 3);
    assert.deepEqual(read.candidates.filter((c) => c.relation === 'class' || c.relation === 'step').map((c) => [c.relation, c.id]), [['class', H], ['class', H2], ['step', J]]);
    assert.deepEqual(read.candidates.filter((c) => [A, B, C].includes(c.id)), [], 'nothing of another person\'s');
    assert.equal((await confirm(w, { generation: 3, identities: [H, J] })).refused, null, 'the step\'s link confirmed as a candidate');
    assert.deepEqual((await records(w)).map((r) => r.identities), [[H, J].sort()]);
});

test('a member and another project\'s administrator are proposed nothing; an administrator\'s data session is read with its use, as every read of the administration\'s', async () => {
    const w = await world();
    const other = await classesWorld(s, 'proposal-other', []);
    for (const read of [await propose(w, H, w.member), await propose(w, H, other.admin)]) assert.deepEqual([read.caller.session !== null, read.candidates], [true, []]);
    const data = await readErasureProposal(s.db, await sessionProof(s, w.admin, 'data', AT), w.projectId, H);
    assert.deepEqual([data.caller.session?.use, data.candidates.length], ['data', 5], 'the route answers it as an administrator\'s read, under any session');
});

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
type ByIdentities = Extract<ErasureConfirmation, { readonly identity: string }>;
const confirmation = (w: ClassesWorld, patch: Partial<ByIdentities> = {}): ByIdentities => ({
    projectId: w.projectId, erasureId: `era_${'e'.repeat(32)}`, identity: H, generation: 2, identities: [H, H2, M], at: AT + 3_000,
    operation: { keyDigest: digest('key'), fingerprint: digest('body') }, ...patch,
});
const confirm = async (w: ClassesWorld, patch: Partial<ByIdentities> = {}) =>
    confirmErasure(s.db, await sessionProof(s, w.admin, 'admin', AT), confirmation(w, patch), TEST_CHANGE_OWNERS);
const records = (w: ClassesWorld) => s.sql`SELECT erasure_id, identity, identities, generation::int4 AS generation, step FROM core.person_erasures WHERE project_id = ${w.projectId}`;

test('an erasure confirms as many ids as the masker\'s erasure calls take, and no more: its record\'s bound and the surface\'s', () => {
    assert.deepEqual([PERSON_ERASURE_IDENTITIES_MOST, CONFIRMED_MOST], [MAX_ERASURE_IDENTITIES, MAX_ERASURE_IDENTITIES]);
});

test('the confirmation writes the record of exactly the ids confirmed, at its generation, and an audit line that names the record alone', async () => {
    const w = await world();
    const written = await confirm(w);
    assert.deepEqual([written.refused, written.created], [null, `era_${'e'.repeat(32)}`]);
    assert.deepEqual((await records(w)).map((r) => ({ ...r })), [{ erasure_id: `era_${'e'.repeat(32)}`, identity: H, identities: [H, H2, M].sort(), generation: 2, step: 0 }]);
    const lines = await s.sql`SELECT action, actor_id, target_collection, target_doc_path FROM core.audit_logs WHERE project_id = ${w.projectId} AND action = 'person_erasure_confirmed'`;
    assert.deepEqual(lines.map((l) => ({ ...l })), [{ action: 'person_erasure_confirmed', actor_id: w.admin, target_collection: 'person_erasures', target_doc_path: `person_erasures:era_${'e'.repeat(32)}` }]);
    // Asked again with its key, it names the erasure it wrote, its fingerprint for the route to compare, and writes nothing.
    const again = await confirm(w, { erasureId: `era_${'f'.repeat(32)}` });
    assert.deepEqual([again.created, again.named], [null, { erasureId: `era_${'e'.repeat(32)}`, fingerprint: digest('body') }]);
    assert.equal((await records(w)).length, 1);
});

// @lesson -- the confirmation is one statement outside a transaction, right at READ COMMITTED alone: what it waited for is read again. Red with the
// client's default level left to the database's (packages/db/src/index.ts, startupParameters): 40001, for a grant whose revocation it waited for.
test('a confirmation runs at READ COMMITTED whatever the database\'s default: the grant revoked while it waits is read again, the confirmation refused its caller and nothing written', { timeout: 60_000 }, async (t) => {
    const w = await world();
    const proof = await sessionProof(s, w.admin, 'admin', AT);
    await s.sql.unsafe(`ALTER DATABASE "${s.name}" SET default_transaction_isolation = 'repeatable read'`);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const product = connectDatabase(url.toString(), { max: 1 });
    t.after(async () => {
        await product.close();
        await s.sql.unsafe(`ALTER DATABASE "${s.name}" RESET default_transaction_isolation`);
    });
    const holder = await s.sql.reserve();
    t.after(async () => { await holder`ROLLBACK`.catch(() => {}); holder.release(); });
    await holder`BEGIN`;
    await holder`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = subject WHERE project_id = ${w.projectId} AND subject = ${w.admin}`;
    const confirming = confirmErasure(product.db, proof, confirmation(w), TEST_CHANGE_OWNERS).catch((error: unknown) => ({ code: postgresError(error)?.code }));
    await lockWaits(t, s, 1, 'the confirmation, on the grant', confirming);
    await holder`COMMIT`;
    const written = await confirming;
    assert.ok('caller' in written, `the confirmation failed: ${JSON.stringify(written)}`);
    assert.deepEqual([administrationRefusal(written.caller, 'admin'), written.created, (await records(w)).length], ['not_a_member', null, 0]);
});

test('nothing is written of an id no proposal at the generation holds, at a generation the project keeps no more, or of an identity it does not hold', async () => {
    const w = await world();
    assert.equal((await confirm(w, { identities: [H, A] })).refused, 'not_proposed', 'another person\'s identity');
    assert.equal((await confirm(w, { identities: [H, O] })).refused, 'not_proposed', 'a firm seen beside her: no candidate');
    assert.equal((await confirm(w, { generation: 9 })).refused, 'generation_not_kept');
    assert.equal((await confirm(w, { identity: 'ffffffffffffffff', identities: ['ffffffffffffffff'] })).refused, 'identity_not_found');
    assert.deepEqual([...await records(w), ...await s.sql`SELECT 1 FROM core.audit_logs WHERE project_id = ${w.projectId} AND action = 'person_erasure_confirmed'`], []);
    // A newer generation published meanwhile: the confirmation of what generation 2 showed holds.
    await asAdmin(w, link(A, J));
    assert.equal((await confirm(w)).refused, null);
});

test('an id her class held at the generation shown and holds no more is not taken: a veto said since, even one that reaches her through a third identity', async () => {
    const w = await classesWorld(s, 'veto-since', [[H, 'PERSON'], [C, 'PERSON'], [B, 'PERSON']]);
    await asAdmin(w, link(H, C));
    const shown = (await asAdmin(w, link(C, B))).generation;
    assert.deepEqual((await propose(w, H)).candidates.map((c) => c.id), [B, H, C].sort(), 'the control: Bo of her class, by Carl, at the generation shown');
    await asAdmin(w, { kind: 'veto', pair: [H, B] });
    assert.equal((await confirm(w, { generation: shown, identities: [H, C, B] })).refused, 'not_proposed', 'Bo, whom a veto keeps from her since');
    assert.equal((await confirm(w, { generation: shown, identities: [H, C] })).refused, null, 'her and Carl, of her class at both generations');
});

test('a confirmation at generation 0 is taken only while no generation is published', async () => {
    const w = await world();
    assert.equal((await confirm(w, { generation: 0, identities: [H] })).refused, 'generation_not_kept');
    const none = await classesWorld(s, 'no-generation', [[H, 'PERSON']]);
    assert.equal((await confirm(none, { generation: 0, identities: [H] })).refused, null);
});

test('a proposal holds one candidate for each id, and no more ids than a confirmation takes: her class first, then the writings, then the values, the cut said', async () => {
    const w = await world();
    const values = Array.from({ length: 300 }, (_, i) => `f${i.toString(16).padStart(15, '0')}`);
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        SELECT ${w.projectId}, v, 'email', 'EMAIL', pg_catalog.repeat(v, 4) FROM pg_catalog.unnest(${values}::pg_catalog.text[]) AS v`;
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${'3'.repeat(16)}, 'family', 's1', ${'9'.repeat(32)}, '{}')`;
    await s.sql`INSERT INTO core.seen_together (project_id, ns, entity_id) SELECT ${w.projectId}, ${'3'.repeat(16)}, v FROM pg_catalog.unnest(${[H, M, ...values]}::pg_catalog.text[]) AS v`;
    const read = await propose(w, H);
    assert.deepEqual([read.candidates.length, read.truncated, new Set(read.candidates.map((c) => c.id)).size], [PERSON_ERASURE_IDENTITIES_MOST, true, PERSON_ERASURE_IDENTITIES_MOST]);
    assert.deepEqual(read.candidates.filter((c) => c.relation !== 'seen').map((c) => [c.relation, c.id]), [['class', H], ['class', H2], ['url', W]], 'her class and her writing, never cut');
    assert.deepEqual(read.candidates.filter((c) => c.id === M).map((c) => c.ns), ['1'.repeat(16)], 'her e-mail, seen in two writes, once, at the first');
    assert.equal((await propose(w, A)).truncated, false);
});

test('a writing of a value type that stands for her, seen beside her in its write as well, is proposed by its writing, never cut as a value', async () => {
    const w = await world();
    const U = '0e1e1e1e1e1e1e1e';
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${U}, 'identifier', 'IDENTIFIER', ${U.repeat(4)})`;
    await s.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${'1'.repeat(16)}, ${U}, ${H})`;
    await s.sql`INSERT INTO core.seen_together (project_id, ns, entity_id) VALUES (${w.projectId}, ${'1'.repeat(16)}, ${U})`;
    assert.deepEqual((await propose(w, H)).candidates.filter((c) => c.id === U).map((c) => c.relation), ['url']);
});

test('each candidate comes with the masked passage it stands in: the first of the project holding its tag, of its write where its relation names one', async () => {
    const w = await stageWorld(s);
    const stored = async (content: string) => {
        const written = await receive(s, w, { content });
        const [one] = await claimed(s, [stageJob(written, 1)]);
        assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
        await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
        return written;
    };
    const first = await stored(`TEST [PERSON_${H}] wrote to [EMAIL_${M}].`);
    const second = await stored(`TEST [EMAIL_${M}] answered [PERSON_${A}].`);
    const ns = async (documentId: string) => (await s.sql<{ ns: string }[]>`SELECT tier3_ns AS ns FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${documentId}`)[0]!.ns;
    const [ofFirst, ofSecond] = [await ns(first.documentId), await ns(second.documentId)];
    // Her e-mail in both writes, asked of each: whichever comes first by document, each answers its own write's passage.
    const found = await candidatePassages(s.db, w.projectId, [{ tag: `[EMAIL_${M}]`, ns: ofSecond }, { tag: `[EMAIL_${M}]`, ns: ofFirst },
        { tag: `[PERSON_${H}]`, ns: null }, { tag: `[PERSON_${J}]`, ns: null }]);
    assert.deepEqual(found.map((p) => [p.tag, p.ns, p.documentId, p.text]).sort(), [
        [`[EMAIL_${M}]`, ofSecond, second.documentId, `TEST [EMAIL_${M}] answered [PERSON_${A}].`],
        [`[EMAIL_${M}]`, ofFirst, first.documentId, `TEST [PERSON_${H}] wrote to [EMAIL_${M}].`],
        [`[PERSON_${H}]`, null, first.documentId, `TEST [PERSON_${H}] wrote to [EMAIL_${M}].`],
    ].sort());
    assert.notEqual(ofFirst, ofSecond);
});

// @lesson -- red with the unfinished asked by their state alone (personErasures.ts, listPersonErasures): a state no column holds, which no index
// leads to, so that each page of the few not finished read every erasure the project ever ended. Red too with a page read for a caller who
// does not administer the project.
test('@lesson a page of the erasures not finished, beside two thousand that ended, reads their own index alone, in its order; the plan is the server\'s, of the statement the list sends', async () => {
    const w = await world();
    const made = (await confirm(w)).created;
    await s.sql`INSERT INTO core.person_erasures (project_id, erasure_id, generation, step, confirmed_by, confirmed_at, idempotency_key_digest, available_at, attempts, finished_at, outcome)
        SELECT ${w.projectId}, 'era_' || pg_catalog.md5(i::text), 1, 9, ${w.admin}, ${new Date(AT - 86_400_000)}::timestamptz + (i || ' s')::interval, pg_catalog.repeat(pg_catalog.md5(i::text), 2),
            ${new Date(AT)}, 1, ${new Date(AT)}, '{}' FROM pg_catalog.generate_series(1, 2000) AS i`;
    await s.sql.unsafe('VACUUM ANALYZE core.person_erasures');
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ readonly text: string; readonly params: readonly unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    const proof = await sessionProof(s, w.admin, 'admin', AT);
    try {
        const page = await listPersonErasures(drizzle(client), proof, w.projectId, ['confirmed', 'erasing'], null, 25);
        assert.deepEqual([page.entries.map(({ erasureId, state }) => [erasureId, state]), page.more], [[[made, 'confirmed']], false], 'the control: the page');
        const another = await listPersonErasures(s.db, await sessionProof(s, 'TEST-no-administrator', 'admin', AT), w.projectId, null, null, 25);
        assert.deepEqual([another.entries, another.more], [[], false], 'no row for one who does not administer the project');
    } finally {
        await client.end({ timeout: 5 });
    }
    const [statement] = sent.filter(({ text }) => text.includes('core.person_erasures'));
    const plan = await s.sql.unsafe(`EXPLAIN (COSTS OFF) ${statement!.text}`, statement!.params as never[]) as unknown as Array<{ 'QUERY PLAN': string }>;
    const text = plan.map((line) => line['QUERY PLAN']).join('\n');
    const reads = [...text.matchAll(/(\S.*Scan.*) on person_erasures (\w+)/g)].map(([, how, alias]) => `${alias} ${how!.replace(/^-> +/u, '')}`);
    assert.deepEqual(reads.filter((read) => read.startsWith('e ')), ['e Index Scan using person_erasures_pending_idx'], text);
});
