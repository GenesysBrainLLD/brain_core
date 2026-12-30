// The administrator's list of a project's identities through the whole binding over a live Postgres (identityListRoute.ts): who reads
// it and who is refused, in the route's order; what a page holds of each identity -- its class at the current generation, its counts by its
// passages' tags under each type its class takes, its writings --, and the next page's cursor; what a list asked in clear hands the masker
// and the audit line it writes; and what each costs, its statements on the server's log, its round trips on the relay and its calls to the
// masker, a double that seals nothing. Needs a server.

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateReplyKey, openReply, type KeyHeld } from '../../../../packages/client/src/index.ts';
import {
    EXIT_FAMILIES, LIST_BODY_MOST_BYTES, LIST_CALL_OTHERS_BYTES, LIST_MATERIAL_MOST_BYTES, LIST_PAIRS_MOST, MASKER_CALL_MAX_BYTES, PAGE_MOST, SEALED_CLEAR, SERVICE_IDENTITY,
    exitsOf, isEdgeIdentityListRequest, type IdentityListRequest,
} from '../../../../packages/masker-wire/src/index.ts';
import { CLASS_IDENTITIES_MOST } from '../../../../packages/masker-wire/src/identity.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { materialFor } from '../repositories/clearMaterial.ts';
import { readIdentityList, type IdentityListRead } from '../repositories/identityList.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { insertEdgeChild } from '../repositories/testing/edgeCredentials.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import { countStructure, twice } from './bodyStructure.ts';
import { EDGE_LIST_BODY_LIMIT_BYTES, EDGE_LIST_STRUCTURE, LIST_BODY_STRUCTURE } from './identityListRoute.ts';
import { SERVER_BOUNDS } from './server.ts';
import { maskerWith, refusal, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';
import { heldWaiters } from '../repositories/testing/waits.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const [A, B, C] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c'];
const [N1, N2, N3] = ['1111111111111111', '2222222222222222', '3333333333333333'];
/** A document's source fingerprint before its passages: the SHA-256 of nothing. */
const EMPTY_SOURCE = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
/** What the list's calls handed the masker. */
const asked: IdentityListRequest[] = [];
const SEALED = { head: 'aGVhZA.cGF5bG9hZA.c2ln', piece: 'aXY.Y3Q.dGFn' };

before(async () => {
    h = await startHarness({ relay: {}, masker: maskerWith({ identityList: async (request) => { asked.push(request); return SEALED; } }) });
    keys = apiKeyWorld(h.scratch);
});
after(async () => { await h?.close(); });

/** A JSON text with each character of its strings written as six, \uXXXX: the most bytes a body of its values takes. */
const sixfold = (text: string) => text.replace(/"(?:[^"\\]|\\.)*"/gu, (string) =>
    `"${[...(JSON.parse(string) as string)].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')}"`);

test('a list\'s budget is twice its largest valid body\'s: its reply key, its consent and the most pairs, within its bytes each character written as six', async () => {
    const largest = JSON.stringify({ replyKey: (await generateReplyKey()).publicJwk, consent: { mode: 'masked' }, pairs: LIST_PAIRS_MOST });
    assert.deepEqual(countStructure(Buffer.from(largest)).count, { depth: 2, values: 9, keys: 8 });
    assert.deepEqual(LIST_BODY_STRUCTURE, twice({ depth: 2, values: 9, keys: 8 }));
    const written = sixfold(largest);
    assert.deepEqual(JSON.parse(written), JSON.parse(largest));
    assert.ok(Buffer.byteLength(written) <= LIST_BODY_MOST_BYTES, `${Buffer.byteLength(written)} bytes`);
});

test('the edge\'s call\'s budget is twice its largest valid body\'s: a digest, the audience, a project, the most of a page, a cursor, in clear and the most pairs, within its bytes each character written as six', () => {
    const largest = JSON.stringify({
        credentialDigest: 'e'.repeat(64), audience: 'edge-rest', projectId: projectIdOf('lists-budget'), limit: PAGE_MOST, cursor: 'f'.repeat(16), clear: true, pairs: LIST_PAIRS_MOST,
    });
    assert.equal(isEdgeIdentityListRequest(JSON.parse(largest)), true, 'the control: a body the route reads');
    assert.deepEqual(countStructure(Buffer.from(largest)).count, { depth: 1, values: 8, keys: 7 });
    assert.deepEqual(EDGE_LIST_STRUCTURE, twice({ depth: 1, values: 8, keys: 7 }));
    assert.ok(Buffer.byteLength(sixfold(largest)) <= EDGE_LIST_BODY_LIMIT_BYTES, `${Buffer.byteLength(sixfold(largest))} bytes`);
});

let worlds = 0;

/**
 * A project of the Space `s1`: its owner, an administrator by a grant, a member, a stranger; A and B persons of one class at generation 1,
 * C an organization; A on two pages of two documents, once under another of a name's types, B on the second, C on none.
 */
async function listWorld() {
    const n = ++worlds;
    const w = { projectId: projectIdOf(`lists-${n}`), owner: `owner-l${n}`, admin: `admin-l${n}`, member: `member-l${n}`, stranger: `stranger-l${n}` };
    await rows(h).project(w.projectId, w.owner);
    await rows(h).space(w.projectId, 's1');
    await keys.admin(w.projectId, w.admin, w.owner);
    await rows(h).member(w.projectId, 's1', w.member);
    await rows(h).user(w.stranger);
    for (const [id, type] of [[A, 'PERSON'], [B, 'PERSON'], [C, 'ORGANIZATION']] as const) {
        await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', ${type}, ${id.repeat(4)})`;
    }
    await h.scratch.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark, runtime) VALUES (${w.projectId}, 1, now(), 0, NULL)`;
    await h.scratch.sql`INSERT INTO core.identity_roots (project_id, generation, entity_id, root_id) VALUES (${w.projectId}, 1, ${B}, ${A})`;
    await writtenIn(w, `doc_${'1'.repeat(32)}`, N1, [`[PERSON_${A}] chaired.`]);
    await writtenIn(w, `doc_${'2'.repeat(32)}`, N2, [`[PERSON_${A}] met [PERSON_${B}].`, `[ORGANIZATION_${A}] hired.`]);
    return w;
}

/** A document of `w`'s owner in `space`, written in the namespace `ns` with a dictionary of 64 bytes, its passages `texts`, each its tags. */
async function writtenIn(w: { projectId: string; owner: string }, doc: string, ns: string, texts: readonly string[], space = 's1') {
    await h.scratch.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
        source_fingerprint, erasure_mark, version_at, version_ticket, speaker, source) VALUES (${w.projectId}, ${space}, ${doc}, 'subject', ${w.owner},
        ${`mem_${doc.slice(-1).padStart(32, '0')}`}, 1, 1, 1, ${EMPTY_SOURCE}, ${h.scratch.sql.array([1, 1, 0])}::pg_catalog.int8[], now(), 1, 'person', 'document')`;
    await h.scratch.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${ns}, 'family', ${space}, ${ns.padEnd(32, '0')}, '{"suite":true}')`;
    await h.scratch.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
        VALUES (${w.projectId}, ${ns}, 1, 1, ${space}, ${ns.padEnd(32, '0')}, ${Buffer.concat([Buffer.from([1, 0, 0, 0, 0]), Buffer.alloc(59, 0xab)])})`;
    // The passages as a stage writes them, in its document's transition (core.written_in_a_transition), which the suite forges.
    await h.scratch.sql.begin(async (q) => {
        await q`SELECT pg_catalog.set_config('genesysbrain.transitions', ${`${w.projectId}/${doc}`}, true)`;
        for (const [k, text] of texts.entries()) {
            const tags = [...text.matchAll(/\[[A-Z]+_[0-9a-f]{16}\]/gu)].map((m) => m[0]);
            await q`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, tags, tier3_ns, space_key)
                VALUES (${w.projectId}, ${doc}, 1, ${k + 1}, 1, ${text}, false, ${tags}, ${ns}, ${spaceKeyOf(w.projectId, space)})`;
        }
    });
}

const PATH = (projectId: string) => `/v1/projects/${projectId}/identity-lists`;

const [NA1, NA2, NA3, NB, ND] = ['a1', 'a2', 'a3', 'b1', 'd1'].map((x) => x.repeat(8)) as [string, string, string, string, string];
const D = '0d0d0d0d0d0d0d0d';
/** A writing's dictionary as the fixtures write one: 64 bytes. */
const WRITING_BYTES = 64;
/** A writing of the fixtures as the call writes it (repositories/identityList.ts): its JSON, its comma and its one piece's. */
const WRITTEN = Buffer.byteLength(JSON.stringify({ namespace: NA1, family: NA1.padEnd(32, '0'), space: 's1', pieces: [Buffer.alloc(WRITING_BYTES).toString('base64url')] })) + 2;
/** An input's or a first writing's entry in the call (repositories/identityList.ts): two ids of 16 hex in JSON and a comma. */
const ENTRY = 40;

/**
 * A project of persons each on writings of its own, every writing a document's page and a dictionary of WRITING_BYTES: A on three, B on
 * one, D on one past a page of two; its newest generation's state of `state` bytes, none for 0, and a veto of A and B.
 */
async function budgetWorld(state: number) {
    const n = ++worlds;
    const w = { projectId: projectIdOf(`lists-b${n}`), owner: `owner-b${n}` };
    await rows(h).project(w.projectId, w.owner);
    await rows(h).space(w.projectId, 's1');
    for (const id of [A, B, D]) {
        await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    }
    await h.scratch.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark, runtime, state)
        VALUES (${w.projectId}, 1, now(), 0, NULL, ${state === 0 ? null : Buffer.alloc(state, 7)})`;
    await h.scratch.sql`INSERT INTO core.identity_vetoes (project_id, entity_id, other_id, vetoed_by, vetoed_at, input_version) VALUES (${w.projectId}, ${A}, ${B}, 'TEST-admin', now(), 1)`;
    for (const [k, [ns, id]] of ([[NA1, A], [NA2, A], [NA3, A], [NB, B], [ND, D]] as const).entries()) {
        const doc = `doc_${String(k + 1).repeat(32)}`;
        await h.scratch.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
            source_fingerprint, erasure_mark, version_at, version_ticket, speaker, source) VALUES (${w.projectId}, 's1', ${doc}, 'subject', ${w.owner},
            ${`mem_${String(k + 1).padStart(32, '0')}`}, 1, 1, 1, ${EMPTY_SOURCE}, ${h.scratch.sql.array([1, 1, 0])}::pg_catalog.int8[], now(), 1, 'person', 'document')`;
        await h.scratch.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${ns}, 'family', 's1', ${ns.padEnd(32, '0')}, '{"suite":true}')`;
        await h.scratch.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
            VALUES (${w.projectId}, ${ns}, 1, 1, 's1', ${ns.padEnd(32, '0')}, ${Buffer.concat([Buffer.from([1, 0, 0, 0, 0]), Buffer.alloc(WRITING_BYTES - 5, 0xab)])})`;
        await h.scratch.sql.begin(async (q) => {
            await q`SELECT pg_catalog.set_config('genesysbrain.transitions', ${`${w.projectId}/${doc}`}, true)`;
            await q`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, tags, tier3_ns, space_key)
                VALUES (${w.projectId}, ${doc}, 1, 1, 1, ${`[PERSON_${id}] signed.`}, false, ${[`[PERSON_${id}]`]}, ${ns}, ${spaceKeyOf(w.projectId, 's1')})`;
        });
    }
    return w;
}

/** The session each world's owner reads with, signed in once: a sign-in is the costliest part of a read on a runner. */
const owners = new Map<string, string>();

/** The page of two read in clear by the project's owner, straight from the statement, its material bounded at `materialBytes`. */
async function readBounded(w: Awaited<ReturnType<typeof budgetWorld>>, materialBytes: number, pairs: number) {
    if (!owners.has(w.owner)) {
        const { bearer } = await h.signIn(w.owner);
        const [held] = await h.scratch.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(bearer)}`;
        owners.set(w.owner, held!.session_id);
    }
    const clear = { subject: w.owner, recipient: { kind: 'session' as const, session: owners.get(w.owner)! }, want: 'identities' as const, clear: [...EXIT_FAMILIES], at: h.clock.now() };
    return readIdentityList(h.database.db, w.projectId, w.owner, { limit: 2, after: '', clear, pairs, materialBytes });
}

test('a list\'s call holds beside its material no more than LIST_CALL_OTHERS_BYTES -- its page of PAGE_MOST identities of CLASS_IDENTITIES_MOST members escaped, its forms, a proof at the headers\' bound, its body, its policy and ids --, and with its material at its bound fits the channel\'s', (t) => {
    const id = (k: number) => k.toString(16).padStart(16, '0');
    const most = 2 ** 31 - 1;
    const page = {
        generation: most, nextCursor: id(0), pairs: LIST_PAIRS_MOST, presentation: exitsOf('clear', { forbidden: [...EXIT_FAMILIES], key: null, app: null, host: null }, SEALED_CLEAR, true).presentation,
        data: Array.from({ length: PAGE_MOST }, (_, k) => ({
            identity: id(k), type: 'ORGANIZATION', tag: `[ORGANIZATION_${id(k)}]`, root: id(k), members: Array.from({ length: CLASS_IDENTITIES_MOST }, (_, m) => id(m)),
            documents: most, passages: most, writings: most, forms: PAGE_MOST,
        })),
    };
    const call: IdentityListRequest = {
        workspace: projectIdOf('lists-others'), proof: 'p'.repeat(SERVER_BOUNDS.maxHeaderBytes), body: Buffer.alloc(LIST_BODY_MOST_BYTES).toString('base64url'), clientKey: 'k'.repeat(43),
        result: JSON.stringify(page), forms: Array.from({ length: PAGE_MOST }, () => Array.from({ length: PAGE_MOST }, (_, k) => id(k))),
        rendering: { policy: { forbidden: [...EXIT_FAMILIES], released: [...EXIT_FAMILIES], key: 'on_request', app: 'on_request', host: 'unverified' }, rows: [], writings: [], wraps: [], names: [], released: randomUUID() },
        pairs: { count: LIST_PAIRS_MOST, state: '', roots: [], inputs: [], firsts: [] },
    };
    const others = Buffer.byteLength(JSON.stringify(call));
    t.diagnostic(`a call's others at their most: ${others} bytes`);
    assert.ok(others <= LIST_CALL_OTHERS_BYTES, `${others} bytes`);
    assert.equal(LIST_MATERIAL_MOST_BYTES + LIST_CALL_OTHERS_BYTES, MASKER_CALL_MAX_BYTES);
});

/** The project's wraps, of the masker's 60 bytes each: the epoch key the fixtures' pieces are under (epoch 0) under two kids of a canonical form, and a root. */
async function wrapsOf(projectId: string) {
    for (const [purpose, cluster, kid] of [[2, 's1', 'A'], [2, 's1', 'B'], [1, null, 'A']] as const) {
        await h.scratch.sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
            VALUES (${projectId}, ${purpose}, ${cluster}, ${cluster ?? ''}, 0, ${`${kid.repeat(42)}A`}, ${Buffer.alloc(60, 1)})`;
    }
}

/** The bytes of the material a read hands the masker, each in the JSON the call writes and its comma: as the route carries it (renderedOf). */
function carriedBytes(read: IdentityListRead): number {
    const forms = read.page.map((row) => row.namespaces);
    const { writings, wraps } = materialFor(read.material!, new Set([...forms.flat(), ...(read.pairs?.firsts.map(([, ns]) => ns) ?? [])]));
    const items = [...writings, ...wraps, ...(read.pairs === null ? [] : [...read.pairs.roots, ...read.pairs.inputs, ...read.pairs.firsts])];
    return items.reduce((bytes, item) => bytes + Buffer.byteLength(JSON.stringify(item)) + 1, read.pairs === null ? 0 : read.pairs.state.length);
}

// @lesson -- red with a writing counted by its pieces' bytes alone, its pieces as stored, the wraps, the state as stored or its roots left out
// of the bound (repositories/identityList.ts, sizes, wrapped and room): a bound some material passes.
test('@lesson the material a list hands the masker is within its bound as the call writes it, asked with pairs or not: each writing\'s JSON and its pieces in base64url, the wraps of its Spaces, the state in base64url, its roots, the inputs\' and firsts\' entries', { timeout: 120_000 }, async () => {
    const w = await budgetWorld(29 + 256);
    await wrapsOf(w.projectId);
    const all = await readBounded(w, 1_000_000, 3);
    const wraps = materialFor(all.material!, new Set(all.material!.writings.map((writing) => writing.namespace))).wraps;
    assert.deepEqual([all.material!.writings.length, wraps.length, all.pairs?.roots.length, all.pairs?.firsts.length], [4, 2, 1, 3], 'the control: all of it carried');
    for (const pairs of [0, 3]) {
        // Every 11 bytes, fewer than any part the count could leave out of a writing, a wrap, the state or a root: each would pass a bound.
        for (let bound = 0; bound <= carriedBytes(all) + WRITTEN; bound += 11) {
            const read = await readBounded(w, bound, pairs);
            assert.ok(carriedBytes(read) <= bound, `${carriedBytes(read)} bytes within ${bound}, pairs ${pairs}`);
        }
    }
});

// @lesson -- red with the page's writings kept identity by identity (repositories/identityList.ts, kept's order): A's second writing kept
// before B's first, and B no form; or with the page's writings taking the whole bound where pairs are asked, or half where none is.
test('@lesson asked in clear, a page\'s writings are kept within the bound of its material, half of it where pairs are asked, every identity\'s first writing before any second, each writing counted once; its forms are those kept', { timeout: 60_000 }, async () => {
    const w = await budgetWorld(0);
    const two = await readBounded(w, 2 * WRITTEN, 0);
    assert.deepEqual(two.page.map((row) => [row.identity, row.namespaces]), [[A, [NA1]], [B, [NB]]]);
    assert.deepEqual(two.material!.writings.map((writing) => writing.namespace).sort(), [NA1, NB].sort());
    const all = await readBounded(w, 4 * WRITTEN, 0);
    assert.deepEqual(all.page.map((row) => [row.identity, row.namespaces]), [[A, [NA1, NA2]], [B, [NB]]], 'the first of each, as many as the page holds');
    const paired = await readBounded(w, 4 * WRITTEN, 3);
    assert.deepEqual(paired.page.map((row) => [row.identity, row.namespaces]), [[A, [NA1]], [B, [NB]]], 'with pairs, half of the bound');
    const none = await readBounded(w, WRITTEN - 1, 0);
    assert.deepEqual(none.page.map((row) => [row.identity, row.namespaces]), [[A, []], [B, []]], 'past the bound at the first writing, none');
    // A writing two identities stand on counted once: A on N1 and N2, B on N2, within two writings.
    const shared = await listWorld();
    const read = await readBounded({ projectId: shared.projectId, owner: shared.owner }, 2 * WRITTEN, 0);
    assert.deepEqual(read.page.map((row) => [row.identity, row.namespaces]), [[A, [N1, N2]], [B, [N2]]]);
});

// @lesson -- red with the state, the inputs or the first writings read past what the page leaves of the bound (repositories/identityList.ts,
// room and firsts_kept): a state past it carried, or D's first writing with it.
test('@lesson asked with pairs, the state, the inputs and the names\' first writings are kept within what the page leaves of the bound, each input and first an entry, a writing the page holds no more; a first past it is left, and a state past it carries no pairs', { timeout: 60_000 }, async () => {
    // A sealed row's shape: its 29 bytes of head and tag, and a content padded to a power of two (identity_generations_state_chk).
    const STATE = 29 + 256;
    const w = await budgetWorld(STATE);
    // The page takes three writings; what it leaves holds the state in base64url, the veto's entry and the three firsts' entries and D's
    // writing, to the byte: 3 writings, the state, 4 entries and a writing.
    const [PAGE, WRITTEN_STATE] = [3 * WRITTEN, Buffer.alloc(STATE).toString('base64url').length];
    const whole = await readBounded(w, PAGE + WRITTEN_STATE + 4 * ENTRY + WRITTEN, 3);
    assert.deepEqual([whole.pairs?.inputs, whole.pairs?.firsts], [[[A, B]], [[A, NA1], [B, NB], [D, ND]]]);
    const short = await readBounded(w, PAGE + WRITTEN_STATE + 4 * ENTRY + WRITTEN - 1, 3);
    assert.deepEqual(short.pairs?.firsts, [[A, NA1], [B, NB]], 'D\'s first writing past what the page leaves');
    assert.deepEqual(short.material!.writings.map((writing) => writing.namespace).sort(), [NA1, NA2, NB].sort(), 'the page\'s writings, D\'s none');
    // Half of a bound a byte short of two writings, the state and the veto's entry takes two writings: what is left holds no state.
    const none = await readBounded(w, 2 * WRITTEN + WRITTEN_STATE + ENTRY - 1, 3);
    assert.equal(none.pairs, null, 'the state and the veto past what the page leaves');
});

// @lesson -- red with a Space its deletion marked read by the list (repositories/identityList.ts, gone): its passages counted for an
// identity, its writing handed for a form or a pair's first writing, or its wraps counted in the call's bound.
test('@lesson a Space its deletion marked is read as none by the list, masked and in clear with pairs: its passages counted for no identity, its writings handed for no form and no first writing, its wraps counted in no bound', { timeout: 60_000 }, async () => {
    const w = await listWorld();
    const second = spaceIdOf('lists-two');
    await rows(h).space(w.projectId, second);
    await writtenIn(w, `doc_${'3'.repeat(32)}`, N3, [`[PERSON_${A}] signed.`, `[PERSON_${D}] filed.`], second);
    await h.scratch.sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
        VALUES (${w.projectId}, 2, ${second}, ${second}, 0, ${`${'B'.repeat(42)}A`}, ${Buffer.alloc(60, 1)})`;
    await h.scratch.sql`UPDATE core.identity_generations SET state = ${Buffer.alloc(29 + 256, 7)} WHERE project_id = ${w.projectId}`;
    const masked = async () => (await readIdentityList(h.database.db, w.projectId, w.owner, { limit: 25, after: '', clear: null, pairs: 0, materialBytes: LIST_MATERIAL_MOST_BYTES }))
        .page.map((row) => [row.identity, row.documents, row.passages, row.namespaces]);
    const owner = { projectId: w.projectId, owner: w.owner };
    const seen = async () => {
        const paired = await readBounded(owner, LIST_MATERIAL_MOST_BYTES, 3);
        return [paired.material!.writings.map((writing) => writing.namespace).sort(), paired.pairs?.firsts, (await readBounded(owner, 2 * WRITTEN, 0)).page.map((row) => [row.identity, row.namespaces])];
    };
    // The control: the second Space live, read like the first; its wrap takes from a bound of two writings, which then holds none.
    assert.deepEqual((await masked())[0], [A, 3, 4, [N1, N2, N3]]);
    assert.deepEqual(await seen(), [[N1, N2, N3], [[A, N1], [B, N2], [D, N3]], [[A, []], [B, []]]]);
    const admin = await h.signIn(w.owner, { use: 'admin' });
    assert.equal((await h.request('DELETE', `/v1/projects/${w.projectId}/spaces/${second}`, { headers: auth(admin.bearer) })).status, 204);
    assert.deepEqual((await masked())[0], [A, 2, 3, [N1, N2]], 'its passages counted for no identity');
    assert.deepEqual(await seen(), [[N1, N2], [[A, N1], [B, N2]], [[A, [N1, N2]], [B, [N2]]]], 'its writings handed for no form and no first, its wrap in no bound');
});

const auth = (bearer: string | null, more: Record<string, string> = {}) => ({ ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` }), ...more });

/** The list asked by `bearer` in `mode`, signed here: its reply, and its masked page opened with the key it was asked with. */
async function listed(projectId: string, bearer: string, mode: 'masked' | 'clear', query = '', pairs = 0) {
    const path = `${PATH(projectId)}${query}`;
    const replyKey: KeyHeld = await generateReplyKey();
    const body = { replyKey: replyKey.publicJwk, consent: { mode }, ...(pairs === 0 ? {} : { pairs }) };
    const proof = await h.proofFor(bearer, 'POST', path, { body: JSON.stringify(body) });
    const reply = await h.request('POST', path, { headers: auth(bearer, { 'gb-request-proof': proof }), body });
    if (reply.status !== 200) return { reply, page: null };
    const read = await openReply(JSON.stringify({ reply: (reply.body as { reply: string }).reply }), { replyKey, operationId: 'listIdentities', proof });
    assert.ok(read.ok, JSON.stringify(read));
    return { reply, page: JSON.parse(new TextDecoder().decode(read.plaintext)) as { generation: number; data: Array<Record<string, unknown>>; nextCursor: string | null; presentation: Record<string, unknown> } };
}

const codeOf = (reply: Reply) => [reply.status, (reply.body as { code?: string } | null)?.code ?? null];

// @lesson -- red with the caller read by 'admin' (identityListRoute.ts, callerRefused): an administrator's data session refused.
test('@lesson who reads: the project\'s owner and an administrator by a grant, with a data session or an administrator\'s; a member 403 operation_not_permitted, a stranger 403 not_a_member, an unknown project 404, a reply key of no grammar 400 before any statement', { timeout: 60_000 }, async () => {
    const w = await listWorld();
    for (const subject of [w.owner, w.admin]) {
        assert.equal((await listed(w.projectId, await h.bearerFor(subject), 'masked')).reply.status, 200, subject);
        assert.equal((await listed(w.projectId, (await h.signIn(subject, { use: 'admin' })).bearer, 'masked')).reply.status, 200, `${subject}, an administrator's session`);
    }
    assert.deepEqual(codeOf((await listed(w.projectId, await h.bearerFor(w.member), 'masked')).reply), [403, 'operation_not_permitted']);
    assert.deepEqual(codeOf((await listed(w.projectId, await h.bearerFor(w.stranger), 'masked')).reply), [403, 'not_a_member']);
    assert.deepEqual(codeOf((await listed(projectIdOf('lists-none'), await h.bearerFor(w.owner), 'masked')).reply), [404, 'project_not_found']);
    const bearer = await h.bearerFor(w.owner);
    const body = { replyKey: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } };
    h.log.clear();
    const bad = await h.request('POST', PATH(w.projectId), { headers: auth(bearer, { 'gb-request-proof': await h.proofFor(bearer, 'POST', PATH(w.projectId), { body: JSON.stringify(body) }) }), body });
    assert.deepEqual([codeOf(bad), h.log.statements().length], [[400, 'reply_key_invalid'], 0]);
});

// @lesson -- red with the counts read under the identity's own type alone (repositories/identityList.ts, tagsOf): A's passage under another type not counted.
test('@lesson a page: each identity its type, its class at the current generation and its counts by its passages\' tags under each type its class takes, the next page\'s cursor past it', { timeout: 60_000 }, async () => {
    const w = await listWorld();
    const bearer = await h.bearerFor(w.owner);
    const { page } = await listed(w.projectId, bearer, 'masked', '?limit=2');
    assert.equal(page!.generation, 1);
    assert.deepEqual(page!.data.map((r) => [r.identity, r.type, r.tag, r.root, r.members, r.documents, r.passages, r.writings, r.forms]), [
        [A, 'PERSON', `[PERSON_${A}]`, A, [A, B], 2, 3, 2, 0],
        [B, 'PERSON', `[PERSON_${B}]`, A, [A, B], 1, 1, 1, 0],
    ]);
    assert.equal(page!.nextCursor, B);
    const next = await listed(w.projectId, bearer, 'masked', `?limit=2&cursor=${B}`);
    assert.deepEqual([next.page!.data.map((r) => [r.identity, r.root, r.members, r.documents]), next.page!.nextCursor], [[[C, C, [C], 0]], null]);
    assert.deepEqual(page!.presentation, { requested: 'masked', effective: 'masked' });
});

// @lesson -- red with the cursor read as it came (identityListRoute.ts, notACursor): a NUL handed to the statement, 500, or a cursor no list wrote read.
test('@lesson a cursor no list wrote -- a NUL, an id of other letters or length -- is 400 invalid_request, its issue invalid_cursor, before any statement', { timeout: 60_000 }, async () => {
    const w = await listWorld();
    const bearer = await h.bearerFor(w.owner);
    for (const cursor of ['%00', 'B'.repeat(16), '0'.repeat(15), `${A}0`]) {
        h.log.clear();
        const { reply } = await listed(w.projectId, bearer, 'masked', `?cursor=${cursor}`);
        assert.deepEqual([reply.status, reply.body, h.log.statements().length],
            [400, refusal('invalid_request', { issues: [{ in: 'query', name: 'cursor', code: 'invalid_cursor' }] }), 0], cursor);
    }
});

// @lesson -- red with the writings of a page read past its own (identityList.ts, named): the statement read C's, past the page, and the
// audit line counted it.
test('@lesson asked in clear: the masker handed the page\'s writings and each identity\'s form slots, the request\'s proof, its body as it came and the key that signed it, and the masked page; one audit line naming the session and the counts; a writing past the page read by none', { timeout: 60_000 }, async () => {
    const w = await listWorld();
    const N3 = '3333333333333333';
    await writtenIn(w, `doc_${'3'.repeat(32)}`, N3, [`[ORGANIZATION_${C}] filed.`]);
    const { reply, page } = await listed(w.projectId, await h.bearerFor(w.owner), 'clear', '?limit=2');
    assert.deepEqual(reply.body, { reply: (reply.body as { reply: string }).reply, rendered: SEALED });
    const call = asked.at(-1)!;
    assert.deepEqual(call.forms, [[N1, N2], [N2]]);
    assert.deepEqual(page!.data.map((r) => r.forms), [2, 1]);
    assert.deepEqual(call.rendering.writings.map((x) => x.namespace), [N1, N2]);
    assert.equal(JSON.parse(Buffer.from(call.body, 'base64url').toString()).consent.mode, 'clear');
    assert.equal(call.result, new TextDecoder().decode(new TextEncoder().encode(JSON.stringify(page))));
    const lines = await h.scratch.sql<Array<{ actor_id: string; target_collection: string; target_doc_path: string; after_state: string; id: string }>>`
        SELECT actor_id, target_collection, target_doc_path, after_state, id::text FROM core.audit_logs WHERE project_id = ${w.projectId} AND action = 'served_in_clear'`;
    assert.deepEqual(lines.map((l) => [l.actor_id, l.target_collection, l.target_doc_path.replace(/^session:[^:]+:/u, 'session:<id>:'), l.after_state]),
        [[w.owner, 'identities', 'session:<id>:identities', 'rows 2 writings 2 results 0']]);
    assert.equal(call.rendering.released, lines[0]!.id);
    const read = await readBounded({ projectId: w.projectId, owner: w.owner }, LIST_MATERIAL_MOST_BYTES, 0);
    assert.deepEqual(read.material!.writings.map((x) => x.namespace), [N1, N2], 'C\'s writing, past the page, read by no statement');
});

/** The edge's list as the masker asks it, for a child of `subject`'s session made here: what sends it. */
async function edgeCaller(subject: string) {
    const { bearer: mother } = await h.signIn(subject);
    const [held] = await h.scratch.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(mother)}`;
    const bearer = `gbe_TEST${randomBytes(30).toString('base64url').slice(0, 39)}`;
    await insertEdgeChild(h.database.db, held!.session_id, { tokenHash: bearerSecretHash(bearer), subject, createdAt: new Date(h.clock.now()), expiresAt: new Date(h.clock.now() + 900_000) });
    const credentialDigest = createHash('sha256').update(bearer, 'utf8').digest('hex');
    return (projectId: string, pairs: number) => h.request('POST', '/v1/edge/identity-list', {
        service: SERVICE_IDENTITY.masker, body: { credentialDigest, audience: 'edge-rest', projectId, limit: null, cursor: null, clear: true, pairs },
    });
}

/** What `send` answers, the page's statement held on a lock of the generations, before its snapshot, while `w`'s administrator's grant is taken. */
async function revokedWhileWaiting(w: { projectId: string; owner: string; admin: string }, send: () => Promise<Reply>): Promise<Reply> {
    const holder = await h.scratch.sql.reserve();
    try {
        await holder`BEGIN`;
        await holder`LOCK TABLE core.identity_generations IN ACCESS EXCLUSIVE MODE`;
        const answer = send();
        for (let k = 0; !(await heldWaiters(h.scratch.sql, h.scratch.name)).some((w) => w.relation === 'core.identity_generations'); k++) {
            assert.ok(k < 1000, 'the page\'s statement waits on the lock');
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
        await h.scratch.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = ${w.admin}`;
        await holder`COMMIT`;
        return await answer;
    } finally {
        holder.release();
    }
}

// @lesson -- red with the list's levels read as a Space's reader's (identityList.ts, levels): the pairs handed on, no audit line.
test('@lesson an administrator whose grant is taken before the page\'s statement reads it, the statement waiting on a lock before its snapshot, is refused in clear, with a session and at the edge: 403 not_a_member, no call of the masker, no pairs, no audit line', { timeout: 60_000 }, async () => {
    const STATE = 29 + 256;
    const [w, v] = [await listWorld(), await listWorld()];
    for (const x of [w, v]) await h.scratch.sql`UPDATE core.identity_generations SET state = ${Buffer.alloc(STATE, 7)} WHERE project_id = ${x.projectId}`;
    const edge = await edgeCaller(v.admin);
    const control = await edge(v.projectId, 3);
    assert.deepEqual([control.status, (control.body as { pairs: unknown }).pairs !== null], [200, true], 'the control');
    const demoted = await revokedWhileWaiting(v, () => edge(v.projectId, 3));
    assert.deepEqual([...codeOf(demoted), (demoted.body as { pairs?: unknown }).pairs], [403, 'not_a_member', undefined]);
    const bearer = await h.bearerFor(w.admin);
    const calls = asked.length;
    assert.deepEqual([(await listed(w.projectId, bearer, 'clear', '', 3)).reply.status, asked.length - calls, asked.at(-1)!.pairs?.count], [200, 1, 3], 'the control');
    const sealed = await revokedWhileWaiting(w, async () => (await listed(w.projectId, bearer, 'clear', '', 3)).reply);
    assert.deepEqual([...codeOf(sealed), asked.length - calls], [403, 'not_a_member', 1]);
    const lines = await h.scratch.sql`SELECT project_id FROM core.audit_logs WHERE project_id IN (${w.projectId}, ${v.projectId}) AND action = 'served_in_clear'`;
    assert.deepEqual(lines.map((l) => l.project_id).sort(), [w.projectId, v.projectId].sort(), 'the controls\' lines alone');
});

// @lesson -- red with the masked page read whoever asks (repositories/identityList.ts, readIdentityList, the page's administers): a member's,
// a stranger's or a demoted administrator's masked page lists the project's identities.
test('@lesson masked, the page\'s statement reads no identity for a subject who does not administer the project -- a member, a stranger, an administrator whose grant is taken --; the owner\'s and the administrator\'s pages the controls', { timeout: 60_000 }, async () => {
    const w = await listWorld();
    const read = (subject: string) => readIdentityList(h.database.db, w.projectId, subject, { limit: 25, after: '', clear: null, pairs: 0, materialBytes: LIST_MATERIAL_MOST_BYTES });
    for (const subject of [w.owner, w.admin]) assert.deepEqual((await read(subject)).page.map((row) => row.identity), [A, B, C], `the control: ${subject}`);
    await h.scratch.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = ${w.admin}`;
    for (const subject of [w.member, w.stranger, w.admin]) {
        const { page, more } = await read(subject);
        assert.deepEqual([page, more], [[], false], subject);
    }
});

// @lesson -- red with the masked page read whoever asks (repositories/identityList.ts, readIdentityList, the page's administers): an
// administrator whose grant is taken while the page's statement waits reads the project's identities.
test('@lesson an administrator whose grant is taken while the page\'s statement waits, asking masked: 200, a page of no identity and no cursor; the same request while the grant holds, the control, lists the three', { timeout: 60_000 }, async () => {
    const w = await listWorld();
    const bearer = await h.bearerFor(w.admin);
    const control = await listed(w.projectId, bearer, 'masked');
    assert.deepEqual([control.reply.status, control.page?.data.map((r) => r.identity)], [200, [A, B, C]], 'the control');
    const pages: Array<Awaited<ReturnType<typeof listed>>['page']> = [];
    const demoted = await revokedWhileWaiting(w, async () => {
        const asked = await listed(w.projectId, bearer, 'masked');
        pages.push(asked.page);
        return asked.reply;
    });
    assert.deepEqual([demoted.status, pages.map((page) => [page?.data, page?.nextCursor])], [200, [[[], null]]]);
});

// @lesson -- red with the presentation's exits read off nothing (identityListRoute.ts): a list every family's switch holds back calls the masker.
test('@lesson every family switched off, a list asked in clear is masked, POLICY_REQUIRES_MASKED: no call of the masker, no audit line', { timeout: 60_000 }, async () => {
    const w = await listWorld();
    await h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy)
        SELECT ${w.projectId}, f, 'forbidden', 'forbidden' FROM pg_catalog.unnest(${[...EXIT_FAMILIES]}::pg_catalog.text[]) f
        ON CONFLICT (project_id, family) DO UPDATE SET clear_policy = 'forbidden'`;
    const calls = asked.length;
    const { reply, page } = await listed(w.projectId, await h.bearerFor(w.owner), 'clear');
    assert.deepEqual([Object.keys(reply.body as object), page!.presentation.effective, page!.presentation.degradedReason, asked.length - calls], [['reply'], 'masked', 'POLICY_REQUIRES_MASKED', 0]);
    assert.equal((await h.scratch.sql`SELECT 1 FROM core.audit_logs WHERE project_id = ${w.projectId} AND action = 'served_in_clear'`).length, 0);
});

/** A request's statements, as the server logged them, and its round trips on the relay, its connection warm. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>): Promise<string> {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    await send();
    const roundTrips = h.relay!.counts().roundTrips - before;
    const statements = h.log.statements().length;
    t.diagnostic(`${what}: ${statements} statements, ${roundTrips} round trips`);
    return `${statements} and ${roundTrips}`;
}

test('what a list costs, as it declares: 2 statements and 4 round trips, masked or in clear, and in clear 1 call to the masker; refused at its caller 1 and 2', { timeout: 60_000 }, async (t) => {
    const w = await listWorld();
    const bearer = await h.bearerFor(w.owner);
    await listed(w.projectId, bearer, 'masked');
    for (const mode of ['masked', 'clear'] as const) {
        const calls = asked.length;
        assert.deepEqual([await counted(t, mode, async () => (await listed(w.projectId, bearer, mode)).reply), asked.length - calls], ['2 and 4', mode === 'clear' ? 1 : 0], mode);
    }
    const member = await h.bearerFor(w.member);
    assert.equal(await counted(t, 'a member', async () => (await listed(w.projectId, member, 'masked')).reply), '1 and 2');
});
