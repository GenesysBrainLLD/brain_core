// What the ingest by document asks of the masker, on the real path: a page's request through the core's sealed route and channel to the
// masker's real server on mTLS, carrying the registry's generation the core read and the document's session; the masker reads both
// strictly, stamps the generation in masked_by, which the core stores; its answer carries the keys of the names in clear, the Tier 3 marks
// and a page's URL writings in the wire's shape, which the channel holds; a session of no grammar is no masking at all, the channel's
// failure. The route sends the published generation it read, and a named page's session (documentSession.test.ts); here a hook adds a
// session, and a generation of its own, to a request of no page. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IngestMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import { publishGeneration } from '../../services/core/src/repositories/identityGenerations.ts';
import { PROJECT, sealedWorld } from './testing/world.ts';

const WAITS = { timeout: 60_000 };
const DOUBLE = { names: [{ surface: 'Odalys Quenfeld', category: 'person' as const }, { surface: 'Torvane Ashby Holdings', category: 'organization' as const }] };
const CONTENT = 'Odalys Quenfeld, aged 41, signed for Torvane Ashby Holdings and paid $2,300.00.';
const SESSION = { id: '0123456789abcdef0123456789abcdef', erasureMark: 0, last: true as const };

test('@lesson the contract core <-> masker for a document\'s page: the registry\'s generation and the session reach the masker\'s server, the stamp the core stores carries the generation, the answer\'s keys and marks pass the channel; a session of no grammar is the channel\'s failure', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    let answered: { readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[]; readonly tier3Tags: readonly unknown[]; readonly namespace: string } | null = null;
    world.hooks.beforeMask = (request) => ({ ...request, registryGeneration: 7, session: SESSION });
    world.hooks.onMasked = async (answer) => { answered = answer; };
    const session = await world.signIn();
    const reply = await world.ingest(session, CONTENT);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const [row] = await world.h.scratch.sql<Array<{ masked_by: string }>>`SELECT masked_by FROM core.tier3_namespaces WHERE project_id = ${PROJECT}`;
    assert.equal((JSON.parse(row!.masked_by) as { readonly registryGeneration: number | null }).registryGeneration, 7, 'the stamp the core keeps');
    assert.ok(answered !== null);
    const a = answered as { readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[]; readonly tier3Tags: readonly unknown[]; readonly namespace: string };
    // No profile set, every category masked: no name left in clear, no key; the amount's mark the writer reads.
    assert.deepEqual([a.erasureKeys, a.pieceKeys], [[], []]);
    assert.deepEqual(a.tier3Tags, [{ tag: `[AMOUNT_${a.namespace}_1]`, personal: false }]);

    // A session of no grammar: the masker's reader refuses the body, and the route answers as for any failure of the channel, writing nothing.
    world.hooks.beforeMask = (request) => ({ ...request, session: { ...SESSION, id: 'not-a-session' } });
    const refused = await world.ingest(session, 'Odalys Quenfeld signed again.');
    assert.equal(refused.status, 503, JSON.stringify(refused.body));
    assert.equal((refused.body as { readonly code?: string }).code, 'masker_unavailable');
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.tier3_namespaces WHERE project_id = ${PROJECT}`;
    assert.equal(n, 1, 'nothing written for the refused page');
    // Without the hook, the route's own: the published generation it read, none, the first page's two names publishing nothing.
    world.hooks.beforeMask = undefined;
    assert.equal((await world.ingest(session, 'Torvane Ashby Holdings replied.')).status, 202);
    const stamps = await world.h.scratch.sql<Array<{ masked_by: string }>>`SELECT masked_by FROM core.tier3_namespaces WHERE project_id = ${PROJECT}`;
    assert.deepEqual(stamps.map((s) => (JSON.parse(s.masked_by) as { readonly registryGeneration: number | null }).registryGeneration).sort(), [0, 7]);
});

test('@lesson every page\'s masking by the sealed route carries the registry\'s generation its first statement read, and the stamp the core keeps names it: 0 before any publication, one more at each, none for a page that teaches the registry a name', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const sent: unknown[] = [];
    world.hooks.beforeMask = (request) => { sent.push(request.registryGeneration); return request; };
    const session = await world.signIn();
    const publish = () => world.h.database.db.transaction((tx) => publishGeneration(tx, PROJECT, []));
    for (const [content, then] of [['Odalys Quenfeld signed the TEST lease.', publish], ['Odalys Quenfeld signed it again.', null],
        ['Torvane Ashby Holdings countersigned.', publish], ['Odalys Quenfeld filed it.', null]] as const) {
        const reply = await world.ingest(session, content);
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        await then?.();
    }
    assert.deepEqual(sent, [0, 1, 1, 2], 'a new name, a publication; a known one; a new one, a publication; a known one');
    const stamps = await world.h.scratch.sql<Array<{ masked_by: string }>>`SELECT masked_by FROM core.tier3_namespaces WHERE project_id = ${PROJECT}`;
    assert.deepEqual(stamps.map((s) => (JSON.parse(s.masked_by) as { readonly registryGeneration: number | null }).registryGeneration).sort(), [0, 1, 1, 2]);
    const [row] = await world.h.scratch.sql<Array<{ generation: string }>>`SELECT max(generation)::text AS generation FROM core.identity_generations WHERE project_id = ${PROJECT}`;
    assert.equal(row?.generation, '2', 'the table the route read');
});

test('@lesson a page\'s keys of the names left in clear and its Tier 3 marks reach its held job by the sealed route: the default profile\'s marks live, the keys a profile that leaves names in clear answers; a mark of no tag of the content is the masker\'s defect, 500, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const heldSource = async (jobId: string | undefined) => (await world.h.scratch.sql<Array<{ request: { readonly source: Record<string, unknown> } }>>`
        SELECT request FROM core.ingest_jobs WHERE job_id = ${jobId ?? ''} AND state = 'held'`)[0]?.request.source;
    let answered: IngestMaskAnswer | null = null;
    world.hooks.onMasked = async (answer) => { answered = answer; };
    const plain = await world.ingest(session, 'TEST paid $310.00 for the TEST invoice.');
    assert.equal(plain.status, 202, JSON.stringify(plain.body));
    const namespace = (answered as IngestMaskAnswer | null)?.namespace;
    const marks = [{ tag: `[AMOUNT_${namespace}_1]`, personal: false }];
    const plainSource = await heldSource(plain.body.jobId);
    assert.deepEqual(plainSource?.tier3Tags, marks, 'the default profile\'s mark, in the held job');
    assert.deepEqual([plainSource?.erasureKeys, plainSource?.pieceKeys], [undefined, undefined], 'no key, no member');

    // A profile that leaves names in clear answers their keys: the core carries them as they came.
    const keys = { erasureKeys: [`ek1_${'e'.repeat(64)}`], pieceKeys: [`ec1_${'d'.repeat(64)}`, `ec1_${'c'.repeat(64)}`] };
    world.hooks.answered = (answer) => ({ ...answer, ...keys });
    const keyed = await world.ingest(session, 'TEST paid $310.00 for the TEST invoice again.');
    assert.equal(keyed.status, 202, JSON.stringify(keyed.body));
    const keyedSource = await heldSource(keyed.body.jobId);
    assert.deepEqual([keyedSource?.erasureKeys, keyedSource?.pieceKeys, keyedSource?.tier3Tags],
        [keys.erasureKeys, keys.pieceKeys, [{ tag: `[AMOUNT_${(answered as IngestMaskAnswer | null)?.namespace}_1]`, personal: false }]]);

    // A mark of no tag of the content: what the contract does not take, 500, and no job of it.
    world.hooks.answered = (answer) => ({ ...answer, tier3Tags: [...answer.tier3Tags, { tag: `[AMOUNT_${answer.namespace}_9]`, personal: true }] });
    const wrong = await world.ingest(session, 'TEST paid $310.00 a third time.');
    assert.deepEqual([wrong.status, wrong.body.code], [500, 'internal'], JSON.stringify(wrong.body));
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE project_id = ${PROJECT} AND kind = 'page'`;
    assert.equal(n, 2, 'the two pages before it alone');
});

// @lesson -- red with the mapper that carries no vocabulary (packages/masker-wire, maskedIngestBody): the sealed route's page reached
// its held job without the entries the masker answered, and no count of the project could show its words.
test('@lesson a page\'s vocabulary reaches its held job by the sealed route as the masker answered its entries, in their order; its ids are the core\'s to read off the rows', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    let answered: IngestMaskAnswer | null = null;
    world.hooks.onMasked = async (answer) => { answered = answer; };
    const reply = await world.ingest(session, CONTENT);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const vocabulary = (answered as IngestMaskAnswer | null)?.vocabulary;
    assert.ok(vocabulary !== undefined && vocabulary.entries.length > 0 && vocabulary.ids.length === 2, 'the control: the masker answered entries and two tags\' ids');
    const [held] = await world.h.scratch.sql<Array<{ request: { readonly source: Record<string, unknown> } }>>`
        SELECT request FROM core.ingest_jobs WHERE job_id = ${reply.body.jobId ?? ''} AND state = 'held'`;
    assert.deepEqual(held?.request.source.vocabulary, vocabulary?.entries, 'the held job, the masker\'s entries');
});

// @lesson -- red with the mapper that carries no URL writing (packages/masker-wire, maskedIngestBody): the sealed route's page reaches its
// held job without the pairs the masker answered, and an erasure of a person has no way to the writing her URL took.
test('@lesson a page\'s URL writings reach its held job by the sealed route as the masker answered them, of two identities its anchors tag: a name its prose writes, which a URL writes otherwise; a page of none, no member', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [{ surface: 'Avery Quill', category: 'person' as const }] } });
    const session = await world.signIn();
    let answered: IngestMaskAnswer | null = null;
    world.hooks.onMasked = async (answer) => { answered = answer; };
    const heldSource = async (jobId: string | undefined) => (await world.h.scratch.sql<Array<{ request: { readonly source: Record<string, unknown> } }>>`
        SELECT request FROM core.ingest_jobs WHERE job_id = ${jobId ?? ''} AND state = 'held'`)[0]?.request.source;
    const reply = await world.ingest(session, 'Avery Quill signed. See https://example.org/staff/avery-quill');
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const writings = (answered as IngestMaskAnswer | null)?.urlWritings ?? [];
    assert.equal(writings.length, 1, 'the control: the masker answered the writing\'s pair');
    const source = await heldSource(reply.body.jobId);
    assert.deepEqual(source?.urlWritingsV1, writings, 'the held job, the masker\'s pairs');
    const tagged = new Set((source?.entityAnchors as readonly string[]).map((anchor) => anchor.slice(-17, -1)));
    assert.ok(writings.every((p) => tagged.has(p.writing) && tagged.has(p.inPlaceOf)), 'two identities the page\'s anchors tag');
    const plain = await world.ingest(session, 'Avery Quill signed again.');
    assert.equal(plain.status, 202, JSON.stringify(plain.body));
    assert.ok(!Object.hasOwn((await heldSource(plain.body.jobId)) ?? {}, 'urlWritingsV1'), 'no writing, no member');
});
