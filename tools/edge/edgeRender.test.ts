// The rendering at the edge, condition by condition, on the real servers and tables: rows in clear rendered by the masker in its TLS,
// each row by its own writings -- two pages' persons the coreference links each by its own page's form, an amount as written, a card by
// its last four digits --; a row another member keeps private never shown; the levels changed between the edge's two calls narrowing the
// rendering and never widening it; every material held to the request's scope; and what the core receives the same in two worlds with the
// same tags and other values. The pages are ingested at the edge and committed by the worker, its runners left at rest. Every name and number
// here is invented.
// The lessons of where a value comes from -- a row kept private, a value copied from it, a name a readable page writes, as it writes it --
// run on the sealed path too, the masker's rendering sealed for the reader's reply key and opened by the client's package (clearWorld).
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { connect as connectTls } from 'node:tls';
import { publicationAsked } from '../../services/core/src/ingest/contract.ts';
import { publishGeneration } from '../../services/core/src/repositories/identityGenerations.ts';
import { rows as searchWorld } from '../../services/core/src/http/testing/harness.ts';
import { openFamilyDictionary, sealFamilyDictionary, systemRandom } from '../../services/masker/src/codec/gbc1.ts';
import { canonicalName } from '../../services/masker/src/tags/normalize.ts';
import { TEST_CLIENT_ID } from '../../services/core/src/repositories/testing/edgeCredentials.ts';
import { EDGE_HOST, PROJECT, SPACE, SUBJECT, edgeWorld, newMemoryId, type EdgeWorld } from './testing/world.ts';
import type { KeyHeld } from '../../packages/client/src/index.ts';
import { parseTags, tier12Tag, tier3Tag } from '../../packages/gbtag/src/index.ts';
import { APP_ID_FORMAT } from '../../packages/kernel-authorization/src/index.ts';
import { DOCUMENT_ID, MASKER_PATHS, MEMORY_ID, RESULT_TAG } from '../../packages/masker-wire/src/index.ts';
import { MINTED_SPACE_ID } from '../../packages/seal/src/formats.ts';
import { bordersOf } from '../sealed/testing/heldWorlds.ts';
import { FEE_WRITTEN, berthFeePage, berthModels, feesBeside, type WorldWorker } from '../sealed/testing/worker.ts';
import { sealedWorld } from '../sealed/testing/world.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { insertEpochWrap } from '../../services/core/src/repositories/enclaveWraps.ts';
import { searchWorld as spaceRows } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { answerWritten, callWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';

const WAITS = { timeout: 90_000 };
const PERSON_A = 'Zorabel Nuvvik';
const PERSON_B = 'Zora Nuvvik';
const NEIGHBOUR = 'Velquor Tamsin';
const ASKER_NAMED = 'Ostrava Pell';
/** PERSON_B as a question may write her: one identity, its canonical hers, its form another beyond its case. */
const PERSON_B_ASKED = 'Zóra Nuvvik';
/** A person whose canonical is other than her name beyond its case (canonicalName): its diacritics folded, its apostrophe dropped. */
const ACCENTED = 'Renée O\'Dálaigh';
/** A person's name past its family's cap (FAMILY_CAPS), which a page's writing holds as too_long. */
const PAST_CAP = `Ilvana ${'Torskeldottir'.repeat(5)}`;
/** ACCENTED as another page writes her: one identity, its canonical hers, its writing another. */
const ACCENTED_PLAIN = 'RENEE O\'DALAIGH';
const DOUBLE = { names: [PERSON_A, PERSON_B, NEIGHBOUR, ASKER_NAMED, PERSON_B_ASKED, ACCENTED, PAST_CAP, ACCENTED_PLAIN].map((surface) => ({ surface, category: 'person' as const })) };
/** A handle anywhere in a text, by its grammar. */
const HANDLE = new RegExp(RESULT_TAG.source.slice(1, -1), 'gu');
/** The ids a reply names, each by its grammar: a document's, a Space's, an app's, a record's. */
const IDS: readonly RegExp[] = [DOCUMENT_ID, MINTED_SPACE_ID, APP_ID_FORMAT, MEMORY_ID];
/**
 * Whether a reply shows `digits` as a number, written whole or its thousands apart by commas as a computation reads one
 * (services/masker/src/compute/amounts.ts), no digit beside it, wherever it stands but inside a whole token a grammar reads -- a tag of
 * gbtag/1, a handle, an id --, whose hex holds any digits. A JSON escape parts two tokens, as a space does.
 */
function shows(text: string, digits: string): boolean {
    const parted = text.replace(/\\+(?:u[0-9A-Fa-f]{4}|["\\/bfnrt])/gu, ' ');
    const untagged = parseTags(parted).reduceRight((rest, tag) => `${rest.slice(0, tag.start)} ${rest.slice(tag.end)}`, parted);
    const rest = untagged.replace(HANDLE, ' ').replace(/[A-Za-z0-9_]+/gu, (token) => (IDS.some((id) => id.test(token)) ? ' ' : token));
    const grouped = digits.replace(/\B(?=(?:[0-9]{3})+$)/gu, ',');
    return new RegExp(`(?<![0-9])(?:${digits}|${grouped})(?![0-9])`, 'u').test(rest);
}
const SEARCH = `/v1/projects/${PROJECT}/search`;
const CLEAR = { mode: 'clear' } as const;

type Row = { readonly text: string; readonly brief: unknown; readonly documentId: string; readonly values?: ReadonlyArray<Record<string, string>>; readonly briefValues?: unknown };
type Answer = { readonly text: string; readonly handles: readonly string[]; readonly values?: ReadonlyArray<Record<string, string>> };
type Reply = { readonly data: Row[]; readonly presentation: { readonly requested: string; readonly effective: string; readonly families: Record<string, unknown> }; readonly answer?: Answer };

/** Pages ingested at the edge, each by its writer's child. */
async function sentBy(world: EdgeWorld, pages: ReadonlyArray<readonly [bearer: string, content: string]>): Promise<void> {
    for (const [bearer, content] of pages) {
        const ingested = await world.curl('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, { bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId: newMemoryId(), content } });
        assert.equal(ingested.status, 202, ingested.text);
    }
}

/**
 * `pages` committed by `worker`, three stages a page, and its runners left at rest: the identity step a page's first stage asks served and
 * published, so that no generation of the registry moves between what the lesson reads next.
 */
async function committed(worker: Pick<WorldWorker, 'endings' | 'ended' | 'atRest'>, pages: number): Promise<void> {
    await worker.ended(3 * pages);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    await worker.atRest();
}

/** Pages ingested at the edge, each by its writer's child, then committed by one worker. */
async function ingestBy(t: TestContext, world: EdgeWorld, pages: ReadonlyArray<readonly [bearer: string, content: string]>): Promise<void> {
    await sentBy(world, pages);
    await committed(await world.worker(t), pages.length);
}

/** Pages ingested at the edge by `bearer`'s child, then committed by one worker. */
const ingest = (t: TestContext, world: EdgeWorld, bearer: string, ...contents: string[]) => ingestBy(t, world, contents.map((content) => [bearer, content] as const));

/** A search at the edge in clear, its reply; an answer or its reason where `want` asks one. */
async function clearSearch(world: EdgeWorld, bearer: string, question: string, want: 'rows' | 'answer' | 'reason' = 'rows'): Promise<{ readonly status: number; readonly body: Reply; readonly text: string }> {
    const reply = await world.request('POST', SEARCH, { bearer, body: { question, spaces: [SPACE], want, consent: CLEAR }, operationId: 'edgeSearch' });
    return { status: reply.status, body: reply.body as Reply, text: reply.text };
}

/** The number a prompt gives the row holding `words`: `[n] document ..., passage ...: <text>`. */
const rowNumber = (prompt: string, words: string): number => Number(new RegExp(`\\[(\\d+)\\] document [^\\n]*${words}`, 'u').exec(prompt)?.[1] ?? 0);

/** The audit lines of requests served in clear, oldest first: who, which, and the counts known before a value was opened. */
const servedLines = async (world: EdgeWorld) => [...await world.h.scratch.sql<Array<{ actor_id: string; target_doc_path: string; after_state: string }>>`
    SELECT actor_id, target_doc_path, after_state FROM core.audit_logs WHERE action = 'served_in_clear' ORDER BY occurred_at, id`];

const MCP_VERSION = '2026-07-28';
/** A tools/call of the hosted MCP's search, its arguments the search's. */
function mcpSearch(world: EdgeWorld, bearer: string, args: Record<string, unknown>) {
    return world.request('POST', '/mcp', {
        bearer, headers: { 'mcp-protocol-version': MCP_VERSION, 'mcp-method': 'tools/call', 'mcp-name': 'genesysbrain_search' },
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
            _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} },
            name: 'genesysbrain_search', arguments: { projectId: PROJECT, spaces: [SPACE], ...args },
        } },
    });
}

/** The tag a page's passage gives the first person of `pattern`'s kind it names, read from the stored text of the page holding `words`. */
async function tagIn(world: Pick<EdgeWorld, 'h'>, words: string, pattern: RegExp): Promise<string> {
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE text LIKE ${`%${words}%`}`;
    const found = pattern.exec(passage?.text ?? '');
    assert.ok(found !== null, `a tag in the page of "${words}": ${passage?.text}`);
    return found[0];
}

/** The two ways a reader asks for the clear: at the edge, rendered by the masker in its TLS; sealed, the masker's rendering for its reply key. */
const TRANSPORTS = ['edge', 'sealed'] as const;
type Transport = (typeof TRANSPORTS)[number];
type Reader = { readonly bearer: string; readonly key?: KeyHeld };
type Found = { readonly status: number; readonly data: Row[]; readonly answer?: Answer; readonly text: string };

/**
 * A world of `via` for the lessons of where a value comes from, which hold either way: its harness and model, a reader -- a subject made
 * a member of the Space --, pages written and committed, a question asked in clear, its rows and its answer each with the values beside
 * their tags as both carry them; `text` all of it the reader received, in clear.
 */
async function clearWorld(t: TestContext, via: Transport) {
    if (via === 'edge') {
        const world = await edgeWorld(t, { double: DOUBLE });
        return {
            h: world.h, model: world.model, holding: (needle: string) => world.holding(needle),
            reader: async (subject = SUBJECT): Promise<Reader> => {
                if (subject !== SUBJECT) await searchWorld(world.h).member(PROJECT, SPACE, subject);
                return { bearer: (await world.child(subject)).bearer };
            },
            write: (test: TestContext, pages: ReadonlyArray<readonly [Reader, string]>) => ingestBy(test, world, pages.map(([reader, content]) => [reader.bearer, content] as const)),
            ask: async (reader: Reader, question: string, want: 'rows' | 'answer' = 'rows'): Promise<Found> => {
                const found = await clearSearch(world, reader.bearer, question, want);
                return { status: found.status, data: found.body.data, ...(found.body.answer === undefined ? {} : { answer: found.body.answer }), text: found.text };
            },
        };
    }
    const world = await sealedWorld(t, { double: DOUBLE });
    const held = (reader: Reader) => ({ bearer: reader.bearer, key: reader.key as KeyHeld });
    return {
        h: world.h, model: world.model, holding: (needle: string) => world.holding(needle),
        reader: async (subject = SUBJECT): Promise<Reader> => {
            if (subject !== SUBJECT) await searchWorld(world.h).member(PROJECT, SPACE, subject);
            return world.signIn(subject);
        },
        write: async (test: TestContext, pages: ReadonlyArray<readonly [Reader, string]>) => {
            for (const [reader, content] of pages) assert.equal((await world.ingest(held(reader), content)).status, 202);
            const worker = await world.worker(test);
            await worker.ended(3 * pages.length);
            assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
        },
        ask: async (reader: Reader, question: string, want: 'rows' | 'answer' = 'rows'): Promise<Found> => {
            const { result } = await world.searched(held(reader), { question, spaces: [SPACE], ...(want === 'rows' ? {} : { want }) });
            const read = result as { readonly data: Row[]; readonly answer?: Answer };
            return { status: 200, data: read.data, ...(read.answer === undefined ? {} : { answer: read.answer }), text: JSON.stringify(result) };
        },
    };
}

// @lesson -- red with a number told by the one character beside it (shows): a letter of hex beside its digits taken for a tag's or an
// id's, so that fee9999 USD and page4242 show no number, nor 9,999 USD.
test('@lesson a reply shows a number wherever it stands, a letter beside it or not, written whole or its thousands apart by commas, and nowhere inside a whole tag, handle or id its grammar reads: fee9999 USD, page4242, 9,999 USD and amount=4242 show theirs; the same digits in the hex of a tag, a handle, a document\'s, a Space\'s, an app\'s or a record\'s id show none', () => {
    const shown = [['fee9999 USD', '9999'], ['page4242', '4242'], ['9,999 USD', '9999'], ['amount=4242', '4242'],
        // A token no grammar reads whole is text: an id too short, a tag's form with no id.
        ['doc_ab4242cd', '4242'], ['[AMOUNT_4242]', '4242'],
        // A reply's JSON, and the MCP's text that carries it.
        [JSON.stringify({ text: 'Unit | Count\nCrates | 4242\n' }), '4242'], [JSON.stringify(JSON.stringify({ value: 'USD 9,999.00' })), '9999']] as const;
    for (const [text, digits] of shown) assert.equal(shows(text, digits), true, text);
    const hex = 'ab4242cd'.repeat(4);
    const none = [[tier3Tag('AMOUNT', `9999${hex.slice(0, 12)}`, 1), '9999'], [tier12Tag('PERSON', hex.slice(0, 16)), '4242'], [`[RESULT_${hex.slice(0, 16)}_1]`, '4242'],
        [`doc_${hex}`, '4242'], [`space_${hex.slice(0, 24)}`, '4242'], [`app_${hex.slice(0, 24)}`, '4242'], [hex, '4242'],
        // An id after a JSON escape, whole still; and a number of more digits, another.
        [JSON.stringify(`Unit\ndoc_${hex}`), '4242'], ['19999 USD', '9999'], ['99990 USD', '9999'], ['19,999 USD', '9999']] as const;
    for (const [text, digits] of none) assert.equal(shows(text, digits), false, text);
});

// @lesson -- red with a row rendered by another writing than its own (services/masker/src/edge/render.ts, valuesOf): the second page's
// person shown by the first page's form, the link of the coreference followed; with a card shown by more than its last four digits; or with
// a brief's amount, which its page wrote, left a tag.
test('@lesson each row by its own writing: two persons the coreference links each shown by its own page\'s form, never the other\'s; an amount as its page wrote it, in its text and in its brief; a card by its last four digits alone; the card switched off a tag beside its reason', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`, `${PERSON_B} paid the rent of the Kelmarsh depot with the card 4111 1111 1111 1111.`);
    const a = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const b = await tagIn(world, 'paid the rent', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const card = await tagIn(world, 'paid the rent', /\[CARD_\*1111\]/u);
    assert.notEqual(a, b, 'two identities');
    // The coreference links them: a question of the one finds the other's page too.
    await world.h.database.db.transaction((tx) => publishGeneration(tx, PROJECT, [{ id: b.slice(8, -1), root: a.slice(8, -1) }]));
    const found = await clearSearch(world, bearer, `What did ${PERSON_A} do at the Kelmarsh depot?`);
    assert.equal(found.status, 200, found.text);
    const lease = found.body.data.find((row) => row.text.includes('signed the lease'));
    const rent = found.body.data.find((row) => row.text.includes('paid the rent'));
    assert.ok(lease !== undefined && rent !== undefined, found.text);
    assert.deepEqual(lease.values, [{ tag: a, value: PERSON_A }, { tag: amount, value: 'USD 1,250.75' }]);
    assert.deepEqual(rent.values, [{ tag: b, value: PERSON_B }, { tag: card, value: '**** 1111' }]);
    assert.ok(!found.text.includes('4111 1111') && !found.text.includes('41111111'), 'no more of the card than its last four digits');
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'CARD', 'forbidden')`;
    const shut = await clearSearch(world, bearer, `What did ${PERSON_A} do at the Kelmarsh depot?`);
    assert.deepEqual(shut.body.data.find((row) => row.text.includes('paid the rent'))?.values, [{ tag: b, value: PERSON_B }, { tag: card, reason: 'not_output' }]);
    assert.deepEqual(shut.body.presentation.families.CARD, { exit: 'forbidden', by: ['project'] });
    // The lease's brief copies its page's amount: the amount by the page's write, the row's own as its brief's write is.
    await world.h.scratch.sql`UPDATE core.documents SET brief = pg_catalog.jsonb_set(brief, '{summary}', pg_catalog.to_jsonb(${`The lease is for ${amount}.`}::text))
        WHERE project_id = ${PROJECT} AND document_id = ${lease.documentId}`;
    const briefed = (await clearSearch(world, bearer, `What did ${PERSON_A} do at the Kelmarsh depot?`)).body.data.find((row) => row.text.includes('signed the lease'));
    assert.deepEqual((briefed?.briefValues as ReadonlyArray<{ readonly tag: string }> | undefined)?.find((v) => v.tag === amount), { tag: amount, value: 'USD 1,250.75' }, JSON.stringify(briefed));
    for (const name of [PERSON_A, PERSON_B]) assert.deepEqual(await world.holding(name), [], `${name} nowhere in the core`);
});

// @lesson -- red with the read rule left out of the search's statement, from its channels' scans of the partition's copy of the document's
// facts and from its rows' join to the document alike (services/core/src/repositories/passageSearch.ts, branchOf and fusedOf): a page another
// member keeps for herself rendered to the reader; either alone holds her page out. And red with a Tier 3 tag rendered by the row's own
// writing whatever namespace it names (services/masker/src/edge/render.ts, valuesOf): her amount, copied into the reader's row, shown.
for (const via of TRANSPORTS) {
    test(`@lesson a row another member keeps private is never shown (${via}): her page found by her own search in clear, rendered; by the reader's, neither the row nor its person; her amount copied into the reader's row stays a tag there, the row's own amount beside it rendered`, WAITS, async (t) => {
        const world = await clearWorld(t, via);
        const own = await world.reader('neighbour');
        const reader = await world.reader();
        await world.write(t, [[own, `${NEIGHBOUR} signed the deed of the Kelmarsh depot for USD 9,999.00.`], [reader, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`]]);
        const hers = await world.ask(own, 'Who signed the deed of the Kelmarsh depot?');
        assert.equal(hers.status, 200, hers.text);
        assert.ok(hers.data.some((row) => row.values?.some((value) => value.value === NEIGHBOUR)), `the control, her own: ${hers.text}`);
        const theirs = await world.ask(reader, 'Who signed the deed?');
        assert.equal(theirs.status, 200, theirs.text);
        assert.deepEqual([theirs.data.some((r) => r.text.includes('signed the deed')), theirs.text.includes(NEIGHBOUR)], [false, false], theirs.text);
        // Her amount's tag copied into a page the reader reads: no row the reader may read names her write as its own.
        const hersAmount = await tagIn(world, 'signed the deed', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
        const ownAmount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
        await world.h.scratch.sql`UPDATE core.passages SET text = text || ${` Against ${hersAmount}.`} WHERE text LIKE '%signed the lease%'`;
        const copied = await world.ask(reader, `What did ${PERSON_A} sign?`);
        const row = copied.data.find((r) => r.text.includes('signed the lease'));
        assert.deepEqual(row?.values?.filter((v) => v.tag.startsWith('[AMOUNT_')), [{ tag: ownAmount, value: 'USD 1,250.75' }, { tag: hersAmount, reason: 'not_held' }], copied.text);
        assert.ok(!copied.text.includes('9,999.00'), 'her amount never in the reader\'s reply');
        assert.deepEqual(await world.holding(NEIGHBOUR), [], 'her person nowhere in the core');
    });
}

type Uncompared = Row & { readonly not_compared?: ReadonlyArray<{ readonly value: string }>; readonly besideValues?: ReadonlyArray<Record<string, string>> };

// @lesson -- red with what stands beside a row rendered at the edge by no write of its own record (services/core/src/repositories/
// storeReads.ts, displacementsOf's `writing` and `pageWriting`; passageSearch.ts, the statement in clear's `named`; clearRendering.ts,
// renderingOf's `beside`; services/masker/src/edge/render.ts, renderRows' besideValues): another writer's fee reached the reader as its tag.
test('@lesson at the edge, asked in clear: another writer\'s fee beside a row, by its record\'s writes -- an amount its page writes, its record\'s own masked by its own write --, beside its tag; masked, none', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await searchWorld(world.h).member(PROJECT, SPACE, 'neighbour');
    const other = await world.child('neighbour');
    for (const [by, content] of [[bearer, berthFeePage('USD 120.00', '2026-03-02')], [other.bearer, berthFeePage(null, '2026-03-05')]] as const) {
        const sent = await world.curl('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, { bearer: by, headers: { 'idempotency-key': randomUUID() },
            body: { memoryId: newMemoryId(), content, publishToSpace: true } });
        assert.equal(sent.status, 202, sent.text);
    }
    await committed(await world.worker(t, { models: berthModels() }), 2);
    const question = 'What is the fee of berth one?';
    const masked = await world.request('POST', SEARCH, { bearer, body: { question, spaces: [SPACE] }, operationId: 'edgeSearch' });
    assert.equal(masked.status, 200, masked.text);
    const tags = feesBeside((masked.body as { readonly data: Uncompared[] }).data);
    // Beside the amount's row the rate's fee, its record's own write's; beside the rate's row the amount, its page's.
    const [rateFee, amountFee] = [tags.amount?.beside[0], tags.rate?.beside[0]];
    assert.deepEqual([tags.amount?.values, tags.rate?.values, rateFee?.startsWith('[AMOUNT_'), amountFee?.startsWith('[AMOUNT_')], [undefined, undefined, true, true],
        'the control, masked: each row its rival\'s fee as stored, no value beside it');
    const clear = await clearSearch(world, bearer, question);
    assert.equal(clear.status, 200, clear.text);
    assert.deepEqual(feesBeside(clear.body.data as Uncompared[]), { amount: { beside: [rateFee], values: [{ tag: rateFee, value: FEE_WRITTEN }] },
        rate: { beside: [amountFee], values: [{ tag: amountFee, value: 'USD 120.00' }] } }, 'in clear, each by its record\'s writes');
    for (const value of ['120.00', '145.00']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with the levels the core reads again left out of the rendering (services/masker/src/edge/work.ts, narrowedPolicy): a family
// switched off between the edge's two calls rendered all the same; and with them read as the only levels, a family switched on between
// the two calls rendered where the admission let it not out.
test('@lesson the levels changed between the edge\'s two calls narrow the rendering, never widen it: a family switched off after the admission stays a tag, its reason beside it and the project named; one switched on after it stays one too', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    world.hooks.afterAdmitSearch = async (answer) => {
        await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'PERSON', 'forbidden')`;
        return answer;
    };
    const narrowed = await clearSearch(world, bearer, `What did ${PERSON_A} sign?`);
    assert.equal(narrowed.status, 200, narrowed.text);
    assert.deepEqual(narrowed.body.data[0]?.values, [{ tag: person, reason: 'not_output' }, { tag: amount, value: 'USD 1,250.75' }]);
    assert.deepEqual([narrowed.body.presentation.effective, narrowed.body.presentation.families.PERSON], ['tls_clear', { exit: 'forbidden', by: ['project'] }]);
    assert.ok(!narrowed.text.includes(PERSON_A), 'the person never in the reply');
    // Switched off at the admission, on again before the search: the admission's exits stand.
    world.hooks.afterAdmitSearch = async (answer) => {
        await world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`;
        return answer;
    };
    const kept = await clearSearch(world, bearer, `What did ${PERSON_A} sign?`);
    assert.deepEqual(kept.body.data[0]?.values, [{ tag: person, reason: 'not_output' }, { tag: amount, value: 'USD 1,250.75' }]);
    assert.ok(!kept.text.includes(PERSON_A), 'never widened');
    world.hooks.afterAdmitSearch = undefined;
    const open = await clearSearch(world, bearer, `What did ${PERSON_A} sign?`);
    assert.deepEqual(open.body.data[0]?.values, [{ tag: person, value: PERSON_A }, { tag: amount, value: 'USD 1,250.75' }], 'the control: both read on');
    // Every family switched off between the two calls: the reply masked, and no line says it was served in clear, as the control's does.
    const served = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT pg_catalog.count(*)::pg_catalog.int4 AS n FROM core.audit_logs WHERE action = 'served_in_clear'`)[0]!.n;
    const before = await served();
    world.hooks.afterAdmitSearch = async (answer) => {
        await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy)
            SELECT ${PROJECT}, f, 'forbidden' FROM pg_catalog.unnest(${['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN', 'AMOUNT', 'ADDRESS', 'DOB', 'CARD']}::pg_catalog.text[]) AS f`;
        return answer;
    };
    const shut = await clearSearch(world, bearer, `What did ${PERSON_A} sign?`);
    world.hooks.afterAdmitSearch = undefined;
    assert.deepEqual([shut.status, shut.body.presentation.effective, Object.hasOwn(shut.body.data[0] ?? {}, 'values')], [200, 'masked', false], shut.text);
    assert.deepEqual([before > 0, await served()], [true, before], 'no line for a request the levels read again left masked');
});

// @lesson -- red with the masker taking a material of a Space the request did not admit, or a writing of another Space than its row's
// (services/masker/src/edge/render.ts, materialOf): a value rendered off a core's defect.
test('@lesson the masker holds every material to the request\'s scope: a writing of a Space the request did not admit, a row\'s writing named in another Space than the row\'s, or one that does not open under its own associated data, is the core\'s defect, 500, no value rendered; the honest material the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot.`);
    const elsewhere = `${SPACE.slice(0, -4)}zzzz`;
    const changes: Array<(rendering: Record<string, unknown>) => Record<string, unknown>> = [
        (r) => ({ ...r, writings: (r.writings as Array<Record<string, unknown>>).map((w) => ({ ...w, space: elsewhere })) }),
        (r) => ({ ...r, rows: (r.rows as Array<Record<string, unknown>>).map((row) => ({ ...row, space: elsewhere })) }),
        (r) => ({ ...r, writings: (r.writings as Array<Record<string, unknown>>).map((w) => ({ ...w, family: 'f'.repeat(32) })) }),
        (r) => ({ ...r, writings: [...(r.writings as Array<Record<string, unknown>>), { ...(r.writings as Array<Record<string, unknown>>)[0], namespace: 'f'.repeat(16), space: elsewhere }] }),
    ];
    for (const [at, change] of changes.entries()) {
        world.hooks.afterSearch = (answer) => (answer.ok && answer.value.rendering !== undefined
            ? { ok: true, value: { ...answer.value, rendering: change(answer.value.rendering as unknown as Record<string, unknown>) as never } } : answer);
        const reply = await clearSearch(world, bearer, `What did ${PERSON_A} sign?`);
        assert.deepEqual([reply.status, reply.text.includes(PERSON_A)], [500, false], `change ${at}: ${reply.text}`);
    }
    world.hooks.afterSearch = undefined;
    const honest = await clearSearch(world, bearer, `What did ${PERSON_A} sign?`);
    assert.equal(honest.status, 200, honest.text);
    assert.ok(honest.text.includes(PERSON_A), 'the control');
});

// @lesson -- red with anything rendered reaching the core: what it receives would follow the values. Red too with a page's commit read off its
// stages' endings alone (committed): the identity step's slice, its answer held as a machine late with it holds it, published between the asks.
test('@lesson what the core receives is the same in two worlds with the same tags and other values: the page\'s dictionary sealed again with another person\'s form, the same calls to the core, byte for byte, the masker\'s answer to the identity step held across the page\'s commit and the first ask; the replies each by their own value', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, relays: true });
    const { bearer } = await world.child();
    await sentBy(world, [[bearer, `${PERSON_A} signed the lease of the Kelmarsh depot.`]]);
    // The masker's answer to the step's slice held until the commit and the first ask are past, or until the commit has waited for the runners
    // (bordersOf), then let go and what it led to ended: the registry's generation moves before both asks, or between them.
    let [open, slices] = [() => {}, 0];
    const opened = new Promise<void>((resolve) => { open = resolve; });
    world.relays!.masker.answered = async ({ target }) => { if (target === MASKER_PATHS.identityStep) { slices += 1; await opened; } };
    const worker = await world.worker(t);
    const { watched, crossed } = bordersOf(world, worker);
    const asked = async () => {
        world.calls.length = 0;
        const reply = await clearSearch(world, bearer, 'Who signed the lease of the Kelmarsh depot?');
        assert.equal(reply.status, 200, reply.text);
        return { reply, calls: world.calls.map((call) => ({ path: call.path, body: call.body.toString('utf8'), headers: call.headers })) };
    };
    const first = await crossed(async () => { await committed(watched, 1); return asked(); }, async () => { open(); await worker.atRest(); });
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    // The other world: the page's write sealed again, its person given another form, under the Space's epoch key, its tags and its shape
    // the same: its pieces as long as the stored ones.
    const [writing] = await world.h.scratch.sql<Array<{ ns: string; memory_id: string }>>`SELECT DISTINCT p.tier3_ns AS ns, d.memory_id FROM core.passages p
        JOIN core.family_tier3_dictionaries d ON d.project_id = p.project_id AND d.ns = p.tier3_ns WHERE p.text LIKE '%signed the lease%'`;
    const pieces = await world.h.scratch.sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${writing!.ns} ORDER BY piece`;
    const wrap = world.epochWrap();
    const key = world.masker.custody.openEpochKey(PROJECT, SPACE, wrap, 'encrypt');
    const context = { workspace: PROJECT, space: SPACE, family: writing!.memory_id, namespace: writing!.ns };
    const dictionary = openFamilyDictionary(key, context, pieces.map((p) => new Uint8Array(p.ciphertext)));
    const other = { ...dictionary, forms: dictionary.forms.map((f) => (`[PERSON_${f.id}]` === person ? { ...f, form: 'Ostrava Pell' } : f)) };
    const sealed = sealFamilyDictionary(key, wrap.counter, context, other, dictionary.shape, systemRandom);
    key.fill(0);
    assert.deepEqual(sealed.map((blob) => blob.length), pieces.map((p) => p.ciphertext.length), 'the write stored at the lengths it had');
    await world.h.scratch.sql.begin(async (q) => {
        await q`DELETE FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${writing!.ns}`;
        for (const [at, blob] of sealed.entries()) {
            await q`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
                VALUES (${PROJECT}, ${writing!.ns}, ${at + 1}, ${sealed.length}, ${SPACE}, ${writing!.memory_id}, ${Buffer.from(blob)})`;
        }
    });
    const second = await asked();
    assert.ok(slices > 0, 'the control: the masker\'s answer to the step\'s slice held');
    assert.deepEqual(second.calls, first.calls, 'what the core receives: the same calls, the same bytes');
    assert.deepEqual([first.reply.body.data[0]?.values, second.reply.body.data[0]?.values], [[{ tag: person, value: PERSON_A }], [{ tag: person, value: 'Ostrava Pell' }]]);
    for (const name of [PERSON_A, 'Ostrava Pell']) assert.deepEqual(await world.holding(name), [], `${name} nowhere in the core`);
});

// @lesson -- red with the edge credential, or its subject's Spaces, left out of the levels read again (services/core/src/repositories/
// clearMaterial.ts, levelsRead; edgeCredential.ts, edgeCredentialHolds): a credential revoked, ended or read through a mother closed, a
// member taken out of the Space, or an MCP host's family closed while the model runs, has the clear rendered and its audit line written.
test('@lesson at the edge a credential withdrawn while a request in clear runs gets nothing in clear: the credential revoked, ended, its mother session closed, its subject taken out of the Space, an MCP host\'s family closed, each while the model runs -- refused with its code, no audit line, no value in the core; the next request refused as today; the control rendered', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`);
    const person = await tagIn(world, 'signed the lease', PERSON_TAG);
    const amount = await tagIn(world, 'signed the lease', AMOUNT_TAG);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(`${person} paid ${amount} for the lease.`, [1])) } : undefined);
    const question = `How much did ${PERSON_A} pay for the lease?`;
    const control = await clearSearch(world, bearer, question, 'answer');
    assert.deepEqual(control.body.answer?.values?.map((v) => ('value' in v ? v.value : v.reason)), [PERSON_A, 'USD 1,250.75'], control.text);
    const appId = await world.hostApp(TEST_CLIENT_ID, null);
    await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'approved' WHERE app_id = ${appId}`;
    const hashOf = (secret: string) => createHash('sha256').update(secret).digest('hex');
    const member = async (out: boolean) => {
        await world.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = ${out ? new Date(world.h.clock.now()) : null}, deleted_by = ${out ? 'owner' : null}
            WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} AND subject = ${SUBJECT}`;
    };
    const viaCurl = async (asker: string) => { const reply = await clearSearch(world, asker, question, 'answer'); return { status: reply.status, text: reply.text }; };
    const viaMcp = async (asker: string) => { const reply = await mcpSearch(world, asker, { question, want: 'answer', consent: CLEAR }); return { status: reply.status, text: reply.text }; };
    type Withdrawn = { readonly bearer: string; readonly withdraw: () => Promise<unknown> };
    const cases: ReadonlyArray<readonly [string, () => Promise<Withdrawn>, (asker: string) => Promise<{ status: number; text: string }>, number, string]> = [
        ['the credential revoked', async () => {
            const { bearer: child } = await world.child();
            return { bearer: child, withdraw: () => world.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = pg_catalog.now() WHERE token_hash = ${hashOf(child)}` };
        }, viaCurl, 401, 'unauthorized'],
        ['the credential ended', async () => {
            const { bearer: child } = await world.child(SUBJECT, { expiresAt: new Date(world.h.clock.now() + 1_000) });
            return { bearer: child, withdraw: async () => { world.h.clock.advance(2_000); } };
        }, viaCurl, 401, 'unauthorized'],
        ['its mother session closed', async () => {
            const { bearer: child, motherId } = await world.child();
            return { bearer: child, withdraw: () => world.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = pg_catalog.now() WHERE session_id = ${motherId}` };
        }, viaCurl, 401, 'unauthorized'],
        ['its subject taken out of the Space', async () => ({ bearer: (await world.child()).bearer, withdraw: () => member(true) }), viaCurl, 403, 'not_a_member'],
        ['an MCP host\'s family closed', async () => {
            const { bearer: host, family } = await world.mcpToken();
            return { bearer: host, withdraw: () => world.h.scratch.sql`UPDATE core.oauth_refresh_families SET closed_at = created_at, closed_reason = 'revoked' WHERE refresh_family_id = ${family}` };
        }, viaMcp, 401, 'unauthorized'],
    ];
    for (const [what, credential, ask, status, code] of cases) {
        await member(false);
        const { bearer: asker, withdraw } = await credential();
        const lines = (await servedLines(world)).length;
        world.model.during = async () => { world.model.during = null; await withdraw(); };
        const reply = await ask(asker);
        assert.ok(reply.status === status && reply.text.includes(code), `${what}: ${reply.status} ${reply.text}`);
        assert.ok(![PERSON_A, '1,250.75'].some((value) => reply.text.includes(value)), `${what}: nothing in clear`);
        assert.equal((await servedLines(world)).length, lines, `${what}: no audit line`);
        const next = await ask(asker);
        assert.equal(next.status, status, `${what}: the next request refused as today: ${next.text}`);
    }
    for (const value of [PERSON_A, '1,250.75', '1250.75']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with an answer in clear left masked (services/masker/src/edge/work.ts), its statement after the model left out
// (services/core/src/answer/serve.ts, served), its audit line taken out, or the registry's values read in it, which no rendering opens
// (services/core/src/repositories/storeReads.ts, readAnswerMaterial).
test('@lesson who asks reads: a question with a name and an amount answered in clear through curl and the hosted MCP, the rows and the answer each masked as stored and their values beside their tags; the answer one statement past the same answer masked, in the same two calls, the registry\'s values read by none; one audit line a request, its counts; neither the person nor the amount anywhere in the core', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const text = `${person} paid ${amount} for the lease.`;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(text, [1])) } : undefined);
    const question = `How much did ${PERSON_A} pay for the lease?`;
    const body = (consent: 'masked' | 'clear') => ({ question, spaces: [SPACE], want: 'answer', consent: { mode: consent } });
    assert.equal((await world.curl('POST', SEARCH, { bearer, body: body('masked') })).status, 200, 'the view\'s summary kept');
    world.h.log.clear();
    assert.equal((await world.curl('POST', SEARCH, { bearer, body: body('masked') })).status, 200);
    const masked = world.statements().length;
    world.h.log.clear();
    world.calls.length = 0;
    const found = await world.curl('POST', SEARCH, { bearer, body: body('clear') });
    assert.equal(found.status, 200, found.text);
    const reply = JSON.parse(found.text) as Reply;
    const expected = [{ tag: person, value: PERSON_A }, { tag: amount, value: 'USD 1,250.75' }];
    assert.deepEqual([reply.answer?.text, reply.answer?.values, reply.data[0]?.values, reply.presentation.effective], [text, expected, expected, 'tls_clear'], found.text);
    assert.deepEqual([world.calls.map((call) => call.path), world.statements().length], [['/v1/edge/search-admission', '/v1/edge/search'], masked + 1], 'one statement more, after the model');
    assert.match(world.statements().at(-1)!, /"answer_passages"[\s\S]*INSERT INTO core\.audit_logs/, 'the rows\' material, the levels and the audit line, after the model');
    assert.doesNotMatch(world.statements().at(-1)!, /core\.entity_values/u, 'no registry value read: a name renders by its pages\' writings alone');
    // The hosted MCP, its host approved: the same answer, rendered in the result and in the text a model reads.
    const { bearer: host } = await world.mcpToken();
    const appId = await world.hostApp(TEST_CLIENT_ID, null);
    await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'approved' WHERE app_id = ${appId}`;
    const called = await mcpSearch(world, host, { question, want: 'answer', consent: CLEAR });
    const result = (called.body as { result: { structuredContent: Reply; content: Array<{ text: string }> } }).result;
    assert.deepEqual([result.structuredContent.answer?.values, (JSON.parse(result.content[0]!.text) as Reply).answer?.values], [expected, expected], called.text);
    const lines = await servedLines(world);
    assert.deepEqual(lines.map((l) => [l.actor_id, l.target_doc_path, l.after_state]), [
        [SUBJECT, 'edge-rest:answer', `rows 1 writings ${reply.data[0]?.brief === null ? 1 : 2} results 0`],
        [SUBJECT, 'edge-mcp:answer', `rows 1 writings ${reply.data[0]?.brief === null ? 1 : 2} results 0`],
    ], 'one line a request served in clear, none for the masked ones');
    // The host's approval taken back between the two calls: the answer masked, HOST_UNVERIFIED, and no line more.
    world.hooks.afterAdmitSearch = async (admitted) => {
        await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'unverified' WHERE app_id = ${appId}`;
        return admitted;
    };
    const unverified = await mcpSearch(world, host, { question, want: 'answer', consent: CLEAR });
    world.hooks.afterAdmitSearch = undefined;
    const told = (unverified.body as { result: { structuredContent: Reply } }).result.structuredContent;
    assert.deepEqual([told.presentation.effective, (told.presentation as { degradedReason?: string }).degradedReason, told.answer?.values], ['masked', 'HOST_UNVERIFIED', undefined], unverified.text);
    assert.equal((await servedLines(world)).length, lines.length, 'no line for a request the host\'s levels read again left masked');
    for (const value of [PERSON_A, '1,250.75']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with a name taken from a row the answer does not rest on, a page's form before the question's, the question's form
// before the rows', or the registry's canonical before any (services/masker/src/edge/render.ts, renderAnswer); and with the question's
// values read anywhere but the continuation the masker sealed.
test('@lesson an answer\'s tags each by its own source: a name by the first row it rests on that holds it, else the question\'s form, else the form a page the reader reads wrote; the question\'s amount by the question; a row\'s amount by its writing; a name the question writes as the question wrote it, never as a page wrote it', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`, `${PERSON_B} paid the rent of the Kelmarsh depot.`);
    const a = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const b = await tagIn(world, 'paid the rent', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    let asked = '';
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        const question = /The question: (.*)/u.exec(attempt.prompt)?.[1] ?? '';
        const [named, theirs] = [/\[PERSON_[0-9a-f]{16}\]/u.exec(question)?.[0], /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(question)?.[0]];
        asked = `${named} ${theirs}`;
        return { text: JSON.stringify(directWritten(`${named} paid ${theirs}; ${a} signed for ${amount}; ${b} paid the rent.`, [rowNumber(attempt.prompt, 'signed the lease')])) };
    };
    const found = await clearSearch(world, bearer, `Did ${ASKER_NAMED} pay USD 980.00 at the Kelmarsh depot?`, 'answer');
    assert.equal(found.status, 200, found.text);
    const [named, theirs] = asked.split(' ');
    assert.deepEqual(found.body.answer?.values, [
        { tag: named, value: ASKER_NAMED }, { tag: theirs, value: 'USD 980.00' }, { tag: a, value: PERSON_A }, { tag: amount, value: 'USD 1,250.75' }, { tag: b, value: PERSON_B },
    ], found.text);
    // A name a page the reader reads holds, written otherwise by the question and held by no row the answer rests on: as the question wrote it.
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        const written = /\[PERSON_[0-9a-f]{16}\]/u.exec(/The question: (.*)/u.exec(attempt.prompt)?.[1] ?? '')?.[0];
        return { text: JSON.stringify(directWritten(`${written} is named.`, [rowNumber(attempt.prompt, 'signed the lease')])) };
    };
    const asking = await clearSearch(world, bearer, `Did ${PERSON_B_ASKED} pay the rent?`, 'answer');
    assert.equal(asking.status, 200, asking.text);
    assert.deepEqual(asking.body.answer?.values, [{ tag: b, value: PERSON_B_ASKED }], asking.text);
});

// @lesson -- red with an answer's Tier 3 tag read by its namespace alone (services/core/src/repositories/storeReads.ts, readAnswerMaterial):
// a value copied into a row the reader reads, from a page another member keeps, rendered off her writing.
for (const via of TRANSPORTS) {
    test(`@lesson an answer's Tier 3 value copied into a row the reader reads, from a page the reader does not read, stays a tag beside the row's own value rendered (${via}); her amount nowhere in the reply`, WAITS, async (t) => {
        const world = await clearWorld(t, via);
        const own = await world.reader('neighbour');
        const reader = await world.reader();
        await world.write(t, [[own, `${NEIGHBOUR} signed the deed of the Kelmarsh depot for USD 9,999.00.`], [reader, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`]]);
        const hers = await tagIn(world, 'signed the deed', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
        const mine = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
        // Her amount's tag copied into the reader's row, and no clear word: the answer's completion takes the row as its source, which the
        // masker refuses where it shows a word the row's entries do not vouch for (services/masker/src/calls/derivedMask.ts, authenticated).
        await world.h.scratch.sql`UPDATE core.passages SET text = text || ${` ${hers}`} WHERE text LIKE '%signed the lease%'`;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(`The lease was ${mine} against ${hers}.`, [rowNumber(attempt.prompt, 'signed the lease')])) } : undefined);
        const found = await world.ask(reader, `What did ${PERSON_A} sign?`, 'answer');
        assert.equal(found.status, 200, found.text);
        assert.deepEqual(found.answer?.values, [{ tag: mine, value: 'USD 1,250.75' }, { tag: hers, reason: 'not_held' }], found.text);
        assert.ok(!found.text.includes('9,999.00'), 'her amount nowhere in the reply');
    });
}

// @lesson -- red with a handle rendered whatever the families its plan read (services/masker/src/edge/render.ts, renderAnswer), or with
// the families of the results it reads left out of its own (services/masker/src/calls/compute.ts): a maximum over an amounts' filter shown
// with the amounts' exit off.
test('@lesson a handle renders whole where every family its plan read may leave, those of the results it reads among them: a maximum over the rows of an amounts\' filter, and the filter\'s rows, shown; with the amounts\' exit off both stay handles, their reason beside them', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75 and paid the deposit of USD 300.00.`);
    const lease = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const deposit = lease.replace(/_1\]$/u, '_2]');
    const handles = (prompt: string) => [...new Set([...prompt.matchAll(/\[RESULT_[0-9a-f]{16}_[1-9]\]/gu)].map((m) => m[0]))];
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        const seen = handles(attempt.prompt);
        if (seen.length === 0) {
            return { text: JSON.stringify(callWritten('private', { op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: lease }, { id: 'deposit', label: 'the deposit', value: deposit }], cmp: 'gt', threshold: '100' })) };
        }
        if (seen.length === 1) return { text: JSON.stringify(callWritten('private', { op: 'max', rows: seen[0] })) };
        return { text: JSON.stringify(answerWritten(`The most paid is ${seen[1]}, of ${seen[0]}, the lease ${lease}.`, [1])) };
    };
    const asked = () => clearSearch(world, bearer, `What did ${PERSON_A} pay?`, 'reason');
    const open = await asked();
    assert.equal(open.status, 200, open.text);
    const [most, filtered] = open.body.answer!.handles;
    assert.deepEqual(open.body.answer?.values, [{ tag: most, value: '1250.75 USD' }, { tag: filtered, value: '1250.75 USD; 300 USD (2 of 2 rows)' }, { tag: lease, value: 'USD 1,250.75' }], open.text);
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'AMOUNT', 'forbidden')`;
    const shut = await asked();
    assert.equal(shut.status, 200, shut.text);
    const [mostShut, filteredShut] = shut.body.answer!.handles;
    assert.deepEqual(shut.body.answer?.values, [{ tag: mostShut, reason: 'not_output' }, { tag: filteredShut, reason: 'not_output' }, { tag: lease, reason: 'not_output' }], shut.text);
    assert.ok(!shut.text.includes('1250.75') && !shut.text.includes('1,250.75'), 'no amount in the reply');
});

// @lesson -- red with a handle shown by its value alone (packages/seal/src/frame.ts, handleShown): a total of one operand read in
// two shown as the total; or with a handle not defined handed on by its reason alone (services/masker/src/edge/render.ts,
// shownAtTheEdge): the reader at the edge told less of it than the sealed rendering tells its reader.
test('@lesson a handle says what it did not read and what is not defined, through curl and the hosted MCP: a sum of an amount read and one no write holds shows the read one and how many were read, and a sum over that sum says it too; a ratio by zero, a comparison of the amount no write holds and a choice whose yes is that ratio stay handles, undefined beside each with what it read and its branch as the sealed rendering gives them, in the edge\'s two calls to the core; with the amounts\' exit off, each a handle beside not_output alone', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`);
    const lease = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const none = lease.replace(/_1\]$/u, '_9]');
    const handles = (prompt: string) => [...new Set([...prompt.matchAll(/\[RESULT_[0-9a-f]{16}_[1-9]\]/gu)].map((m) => m[0]))];
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        const seen = handles(attempt.prompt);
        if (seen.length === 0) return { text: JSON.stringify(callWritten('private', { op: 'sum', values: [lease, none] })) };
        if (seen.length === 1) return { text: JSON.stringify(callWritten('private', { op: 'ratio', values: [lease, '0'] })) };
        if (seen.length === 2) return { text: JSON.stringify(callWritten('private', { op: 'sum', values: [seen[0], '0'] })) };
        if (seen.length === 3) return { text: JSON.stringify(callWritten('private', { op: 'compare', a: none, cmp: 'gt', b: '1000' })) };
        if (seen.length === 4) return { text: JSON.stringify(callWritten('private', { op: 'compare', a: lease, cmp: 'gt', b: '1000' })) };
        if (seen.length === 5) return { text: JSON.stringify(callWritten('private', { op: 'choose', condition: seen[4], when_true: seen[1], when_false: seen[0] })) };
        return { text: JSON.stringify(answerWritten(`The sum is ${seen[0]}, the ratio ${seen[1]}, the sum again ${seen[2]}, the test ${seen[3]}, the lease's ${seen[4]} and the choice ${seen[5]}.`, [1])) };
    };
    const question = `What did ${PERSON_A} pay?`;
    for (const door of ['curl', 'mcp'] as const) {
        world.calls.length = 0;
        const reply = await asked(world, door, door === 'curl' ? bearer : host, question, 'reason');
        const [sum, ratio, again, undecided, over, chosen] = reply.body.answer!.handles;
        assert.deepEqual([reply.isError, reply.body.answer?.values], [false, [
            { tag: sum, value: '1250.75 USD (1 of 2 read)' },
            { tag: ratio, reason: 'undefined', result: { kind: 'number', unread: 0, all: 2, branch: null } },
            { tag: again, value: '1250.75 USD (1 of 2 read)' },
            { tag: undecided, reason: 'undefined', result: { kind: 'boolean', unread: 1, all: 2, branch: null } },
            { tag: over, value: 'yes' },
            { tag: chosen, reason: 'undefined', result: { kind: 'number', unread: 0, all: 4, branch: 'yes' } },
        ]], `${door}: ${reply.text}`);
        assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search'], `${door}: no call more`);
    }
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'AMOUNT', 'forbidden')`;
    const shut = await asked(world, 'curl', bearer, question, 'reason');
    assert.deepEqual(shut.body.answer?.values, shut.body.answer?.handles.map((tag) => ({ tag, reason: 'not_output' })), shut.text);
});

const PERSON_TAG = /\[PERSON_[0-9a-f]{16}\]/u;
const AMOUNT_TAG = /\[AMOUNT_[0-9a-f]{16}_1\]/u;

/** The document holding `words` published to the Space or kept to its writer, its row and its partition's copy of its facts as one write leaves them. */
async function published(world: Pick<EdgeWorld, 'h'>, words: string, publish: boolean): Promise<void> {
    const [row] = await world.h.scratch.sql<Array<{ document_id: string; owner_kind: 'subject'; owner_id: string }>>`SELECT d.document_id, d.owner_kind, d.owner_id
        FROM core.documents d JOIN core.passages p ON p.project_id = d.project_id AND p.document_id = d.document_id WHERE p.text LIKE ${`%${words}%`}`;
    assert.ok(row !== undefined, words);
    const publication = publish ? world.h.scratch.sql.json(publicationAsked({ projectId: PROJECT, clusterId: SPACE }, { kind: row.owner_kind, id: row.owner_id }, row.document_id)) : null;
    await world.h.scratch.sql.begin(async (q) => {
        await q`UPDATE core.documents SET space_publication = ${publication} WHERE project_id = ${PROJECT} AND document_id = ${row.document_id}`;
        await q`UPDATE core.passage_lexicon SET space_publication = ${publication} WHERE project_id = ${PROJECT} AND document_id = ${row.document_id}`;
    });
}

/** The document holding `words` taken out of the reader's reach as its owner does: kept to its writer again, or removed with its rows. */
async function withdrawn(world: EdgeWorld, words: string, how: 'kept' | 'removed'): Promise<void> {
    if (how === 'kept') return published(world, words, false);
    await world.h.scratch.sql`DELETE FROM core.documents d USING core.passages p WHERE p.project_id = d.project_id AND p.document_id = d.document_id
        AND d.project_id = ${PROJECT} AND p.text LIKE ${`%${words}%`}`;
}

/** An MCP host's credential, its host approved: what the hosted MCP's search in clear asks with. */
async function approvedHost(world: EdgeWorld): Promise<string> {
    const { bearer } = await world.mcpToken();
    const appId = await world.hostApp(TEST_CLIENT_ID, null);
    await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'approved' WHERE app_id = ${appId}`;
    return bearer;
}

/** A search in clear through curl or the hosted MCP, its reply's members as either door answers them. */
async function asked(world: EdgeWorld, door: 'curl' | 'mcp', bearer: string, question: string, want: 'rows' | 'answer' | 'reason'): Promise<{ readonly text: string; readonly body: Reply; readonly isError: boolean }> {
    if (door === 'curl') {
        const reply = await world.curl('POST', SEARCH, { bearer, body: { question, spaces: [SPACE], want, consent: CLEAR } });
        assert.equal(reply.status, 200, reply.text);
        return { text: reply.text, body: JSON.parse(reply.text) as Reply, isError: false };
    }
    const reply = await mcpSearch(world, bearer, { question, want, consent: CLEAR });
    const result = (reply.body as { result: { structuredContent: Reply; isError?: boolean } }).result;
    return { text: reply.text, body: result.structuredContent, isError: result.isError === true };
}

// @lesson -- red with an answer in clear handing on a row its statement after the model does not read (services/core/src/http/edgeSearchRoutes.ts,
// stillRead; services/core/src/repositories/storeReads.ts, readAnswerMaterial, its rows' count and its cards): a row its owner took out of the
// reader's reach while the model ran, shown with its card's last digits, its card rendered beside its tag, and counted in the audit line.
test('@lesson a row its owner takes out of the reader\'s reach, or removes, while the model runs is handed on not at all, through curl and the hosted MCP: neither its text nor its brief, so no card\'s digits; its person, its amount and its card in the answer each a tag, not_held; the reader\'s own row and values rendered; the audit line counting the rows still read; the control, the row read again, all of it rendered', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    await searchWorld(world.h).member(PROJECT, SPACE, 'neighbour');
    const { bearer: hers } = await world.child('neighbour');
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    const cases = [['the control', 'curl', null], ['kept to its writer', 'curl', 'kept'], ['removed', 'curl', 'removed'], ['kept to its writer', 'mcp', 'kept'], ['removed', 'mcp', 'removed']] as const;
    const wordsOf = (at: number) => `paid the deposit number ${at + 1}`;
    await ingestBy(t, world, [[bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`],
        ...cases.map((_, at) => [hers, `${NEIGHBOUR} ${wordsOf(at)} of the Kelmarsh depot for USD 9,999.00 with the card 4111 1111 1111 1111.`] as const)]);
    const own = await tagIn(world, 'signed the lease', PERSON_TAG);
    const ownAmount = await tagIn(world, 'signed the lease', AMOUNT_TAG);
    for (const [at, [what, door, how]] of cases.entries()) {
        const words = wordsOf(at);
        await published(world, words, true);
        const [person, amount, card] = await Promise.all([tagIn(world, words, PERSON_TAG), tagIn(world, words, AMOUNT_TAG), tagIn(world, words, /\[CARD_\*1111\]/u)]);
        const text = `${person} paid ${amount} with ${card}; ${own} signed for ${ownAmount}.`;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(text, [rowNumber(attempt.prompt, words), rowNumber(attempt.prompt, 'signed the lease')])) } : undefined);
        world.model.during = how === null ? null : async () => { await withdrawn(world, words, how); };
        const before = (await servedLines(world)).length;
        const reply = await asked(world, door, door === 'curl' ? bearer : host, `Who paid the deposit number ${at + 1} of the Kelmarsh depot?`, 'answer');
        world.model.during = null;
        const lines = await servedLines(world);
        const shown = reply.body.data.map((row) => row.text.includes(words));
        if (how === null) {
            assert.deepEqual([shown.includes(true), reply.body.answer?.values], [true, [{ tag: person, value: NEIGHBOUR }, { tag: amount, value: 'USD 9,999.00' }, { tag: card, value: '**** 1111' },
                { tag: own, value: PERSON_A }, { tag: ownAmount, value: 'USD 1,250.75' }]], `${what}: ${reply.text}`);
            assert.match(lines.at(-1)!.after_state, /^rows 2 /u, what);
        } else {
            assert.deepEqual([shown.includes(true), reply.body.answer?.values], [false, [{ tag: person, reason: 'not_held' }, { tag: amount, reason: 'not_held' }, { tag: card, reason: 'not_held' },
                { tag: own, value: PERSON_A }, { tag: ownAmount, value: 'USD 1,250.75' }]], `${what}, ${door}: ${reply.text}`);
            assert.ok(!reply.text.includes('9,999.00') && !reply.text.includes(NEIGHBOUR) && !reply.text.includes('**** 1111') && !reply.text.includes(words), `${what}, ${door}: nothing of her row`);
            assert.match(lines.at(-1)!.after_state, /^rows 1 /u, `${what}, ${door}: the rows still read`);
        }
        assert.equal(lines.length, before + 1, `${what}, ${door}: one line`);
        // Each case's page alone the reader's while it runs: her person, one identity in each, held by no other page the reader reads.
        if (how !== 'removed') await published(world, words, false);
    }
    assert.deepEqual(await world.holding(NEIGHBOUR), [], 'her person nowhere in the core');
});

// @lesson -- red with an answer's second read holding no row to the version its reads saw (services/core/src/repositories/storeReads.ts,
// readAnswerMaterial; services/core/src/answer/serve.ts, SeenVersions): a page replaced while the model ran handed on, its new version's
// row taken for the one read.
test('@lesson a page its writer replaces by a new version while the model runs hands on nothing of the version read, through curl and the hosted MCP: neither its row nor its values, its person and its amount in the answer each a tag, not_held; the other page\'s row and values rendered; the control, the page left as it was, all of it rendered', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    const worker = await world.worker(t);
    let endings = 0;
    const written = async (content: string, memoryId = newMemoryId()) => {
        const reply = await world.curl('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, { bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId, content } });
        assert.equal(reply.status, 202, reply.text);
        endings += 3;
        await worker.ended(endings);
        return memoryId;
    };
    await written(`${PERSON_B} paid the rent of the Kelmarsh depot.`);
    const cases = [['the control', 'curl', false], ['replaced', 'curl', true], ['replaced', 'mcp', true]] as const;
    for (const [at, [what, door, replaced]] of cases.entries()) {
        const words = `signed the lease number ${at + 1}`;
        const page = await written(`${PERSON_A} ${words} of the Kelmarsh depot for USD 1,250.75.`);
        const [person, amount] = await Promise.all([tagIn(world, words, PERSON_TAG), tagIn(world, words, AMOUNT_TAG)]);
        const text = `${person} paid ${amount} for the lease number ${at + 1}.`;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(text, [rowNumber(attempt.prompt, words), rowNumber(attempt.prompt, 'paid the rent')])) } : undefined);
        world.model.during = replaced ? async () => { world.model.during = null; await written(`TEST: the lease number ${at + 1} of the Kelmarsh depot was withdrawn.`, page); } : null;
        const reply = await asked(world, door, door === 'curl' ? bearer : host, `What was paid for the lease number ${at + 1} of the Kelmarsh depot?`, 'answer');
        world.model.during = null;
        const rent = reply.body.data.find((row) => row.text.includes('paid the rent'));
        assert.ok(rent?.values?.some((v) => v.value === PERSON_B), `${what}, ${door}: the other page's row rendered: ${reply.text}`);
        assert.deepEqual([reply.body.data.some((row) => row.text.includes(words)), reply.body.answer?.values],
            [!replaced, replaced ? [{ tag: person, reason: 'not_held' }, { tag: amount, reason: 'not_held' }] : [{ tag: person, value: PERSON_A }, { tag: amount, value: 'USD 1,250.75' }]],
            `${what}, ${door}: ${reply.text}`);
        if (replaced) assert.ok(!reply.text.includes('1,250.75') && !reply.text.includes(PERSON_A), `${what}, ${door}: nothing of the version read`);
        // Each case's page the one the reader reads naming her person, whose form renders wherever a page read holds it.
        else await written(`TEST: the lease number ${at + 1} of the Kelmarsh depot was withdrawn.`, page);
    }
});

// @lesson -- red with a handle handed on whatever its computation read (services/core/src/repositories/storeReads.ts, readAnswerMaterial, handed;
// services/core/src/answer/private.ts, the ledger's writes): a sum over an amount of a row its owner took out of the reader's reach, shown.
test('@lesson a handle whose computation read a row its owner takes out of the reader\'s reach while the model runs stays a tag, not_held, its value never shown, and a chained one with it; one of the reader\'s own amounts alone renders; through curl and the hosted MCP', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    await searchWorld(world.h).member(PROJECT, SPACE, 'neighbour');
    const { bearer: hers } = await world.child('neighbour');
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    await ingestBy(t, world, [[hers, `${NEIGHBOUR} paid the deposit of the Kelmarsh depot for USD 9,999.00.`], [bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`]]);
    await published(world, 'paid the deposit', true);
    const theirs = await tagIn(world, 'paid the deposit', AMOUNT_TAG);
    const mine = await tagIn(world, 'signed the lease', AMOUNT_TAG);
    const handles = (prompt: string) => [...new Set([...prompt.matchAll(/\[RESULT_[0-9a-f]{16}_[1-9]\]/gu)].map((m) => m[0]))];
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        const seen = handles(attempt.prompt);
        if (seen.length === 0) return { text: JSON.stringify(callWritten('private', { op: 'sum', values: [theirs, mine] })) };
        if (seen.length === 1) return { text: JSON.stringify(callWritten('private', { op: 'sum', values: [seen[0], '0'] })) };
        if (seen.length === 2) return { text: JSON.stringify(callWritten('private', { op: 'sum', values: [mine, '0'] })) };
        return { text: JSON.stringify(answerWritten(`Both paid ${seen[0]}, again ${seen[1]}; he paid ${seen[2]}.`, [1])) };
    };
    for (const door of ['curl', 'mcp'] as const) {
        const calls = world.model.attempts.length;
        world.model.during = async () => {
            if (world.model.attempts.length === calls + 3) await withdrawn(world, 'paid the deposit', 'kept');
        };
        const reply = await asked(world, door, door === 'curl' ? bearer : host, 'What was paid at the Kelmarsh depot?', 'reason');
        world.model.during = null;
        const [both, again, his] = reply.body.answer!.handles;
        assert.deepEqual(reply.body.answer?.values, [{ tag: both, reason: 'not_held' }, { tag: again, reason: 'not_held' }, { tag: his, value: '1250.75 USD' }], `${door}: ${reply.text}`);
        assert.ok(!shows(reply.text, '9999') && !shows(reply.text, '11249'), `${door}: neither her amount nor its total with his`);
        await published(world, 'paid the deposit', true);
    }
});

// @lesson -- red with a handle handed on whatever document its table lines are of (services/core/src/answer/private.ts, the ledger's
// documents; services/core/src/repositories/storeReads.ts, readAnswerMaterial), or the answer's rows and units stated twice handed on as
// the model left them (services/core/src/answer/serve.ts, stillReadMember): her table's line rendered in a handle, her document named.
test('@lesson a handle computed over the table lines of a page its owner takes out of the reader\'s reach, or removes, while the model runs stays a tag, not_held, and a chained one with it; the answer names neither her row nor her line stated twice, and the audit line counts the results still read; through curl and the hosted MCP; the control, her page read again, all of it rendered', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    await searchWorld(world.h).member(PROJECT, SPACE, 'neighbour');
    const { bearer: hers } = await world.child('neighbour');
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    const cases = [['the control', 'curl', null], ['kept to its writer', 'curl', 'kept'], ['removed', 'curl', 'removed'], ['kept to its writer', 'mcp', 'kept'], ['removed', 'mcp', 'removed']] as const;
    const wordsOf = (at: number) => `counted the crates number ${at + 1}`;
    // Her pages and the reader's: a unit both state otherwise is stated twice, none of its lines taken; the reader's unit alone is taken.
    await ingestBy(t, world, [...cases.map((_, at) => [hers, `${NEIGHBOUR} ${wordsOf(at)} of the Kelmarsh depot.\n\nUnit | Count\nCrates | 4242\n`] as const),
        [bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.\n\nUnit | Count\nCrates | 17\nBales | 9\n`]]);
    const mine = await tagIn(world, 'signed the lease', AMOUNT_TAG);
    const handles = (prompt: string) => [...new Set([...prompt.matchAll(/\[RESULT_[0-9a-f]{16}_[1-9]\]/gu)].map((m) => m[0]))];
    for (const [at, [what, door, how]] of cases.entries()) {
        const words = wordsOf(at);
        await published(world, words, true);
        const [theirs] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.passages WHERE text LIKE ${`%${words}%`}`;
        world.model.script = (attempt) => {
            if (attempt.purpose !== 'reason') return undefined;
            const seen = handles(attempt.prompt);
            if (seen.length === 0) return { text: JSON.stringify(callWritten('private', { op: 'filter', rows: { value: 'Count', distinct: 'Unit' }, cmp: 'lt', threshold: mine })) };
            if (seen.length === 1) return { text: JSON.stringify(callWritten('private', { op: 'filter', rows: { value: 'Count' }, cmp: 'lt', threshold: mine })) };
            if (seen.length === 2) return { text: JSON.stringify(callWritten('private', { op: 'max', rows: seen[1] })) };
            return { text: JSON.stringify(answerWritten(`Counted ${seen[0]}; all ${seen[1]}; the most ${seen[2]}; the lease ${mine}.`, [rowNumber(attempt.prompt, words), rowNumber(attempt.prompt, 'signed the lease')])) };
        };
        const calls = world.model.attempts.length;
        world.model.during = how === null ? null : async () => { if (world.model.attempts.length === calls + 3) await withdrawn(world, words, how); };
        const reply = await asked(world, door, door === 'curl' ? bearer : host, 'How many crates are at the Kelmarsh depot?', 'reason');
        world.model.during = null;
        const answer = reply.body.answer as Answer & { readonly restsOn: ReadonlyArray<{ readonly documentId?: string }>; readonly unitsStatedTwice?: unknown[] };
        const [distinct, all, most] = answer.handles;
        const [line] = await servedLines(world).then((lines) => lines.slice(-1));
        const named = answer.restsOn.some((row) => row.documentId === theirs!.document_id) || JSON.stringify(answer.unitsStatedTwice ?? []).includes(theirs!.document_id);
        if (how === null) {
            assert.deepEqual(answer.values?.map((v) => [v.tag, 'value' in v]), [[distinct, true], [all, true], [most, true], [mine, true]], `${what}: ${reply.text}`);
            assert.ok(named && shows(reply.text, '4242'), `${what}: her row and her line named`);
            assert.match(line!.after_state, / results 3$/u, what);
        } else {
            assert.deepEqual(answer.values, [{ tag: distinct, value: '9 (1 of 1 rows)' }, { tag: all, reason: 'not_held' }, { tag: most, reason: 'not_held' },
                { tag: mine, value: 'USD 1,250.75' }], `${what}, ${door}: ${reply.text}`);
            assert.ok(!named && !shows(reply.text, '4242') && !reply.text.includes(theirs!.document_id) && !reply.text.includes(NEIGHBOUR), `${what}, ${door}: nothing of her page`);
            assert.match(line!.after_state, / results 1$/u, `${what}, ${door}: the results still read`);
        }
        // Each case's page alone the reader's while it runs.
        if (how !== 'removed') await published(world, words, false);
    }
});

// @lesson -- red with a handle's lines held to their documents by id alone (services/core/src/answer/private.ts, the ledger's documents
// and lines by version; services/core/src/repositories/storeReads.ts, readAnswerMaterial), or a member handed on as the model left it
// (services/core/src/answer/serve.ts, stillReadMember): a line her new version changed in a handle, her unit, her partial read, a total.
test('@lesson an answer in clear holds what it hands on to the documents as its computations read them, through curl and the hosted MCP: a handle over the lines of a page its owner replaces by a new version while the model runs stays a tag, not_held; with her page withdrawn, a unit stated twice by a value of hers and the row it rests on left out, the counts past those shown dropped, a partial read naming her page dropped; the controls, all of it handed on', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    await searchWorld(world.h).member(PROJECT, SPACE, 'neighbour');
    const { bearer: hers } = await world.child('neighbour');
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    const worker = await world.worker(t);
    let endings = 0;
    const ingested = async (writer: string, content: string, memoryId = newMemoryId()) => {
        const reply = await world.curl('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, { bearer: writer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId, content } });
        assert.equal(reply.status, 202, reply.text);
        endings += 3;
        await worker.ended(endings);
        return memoryId;
    };
    // Six units two pages state otherwise, four shown, none taken: A1, hers and the reader's; B1 to B5, the reader's two pages. H1, hers
    // alone, taken. Her other page, a table past a read's page, is read in part.
    const items = Array.from({ length: 65 }, (_, i) => `Item ${i + 1} | ${i + 1}`).join('\n');
    await ingested(bearer, `${PERSON_A} counted the stock of the Kelmarsh depot.\n\nUnit | Count\nA1 | 1\nB1 | 11\nB2 | 12\nB3 | 13\nB4 | 14\nB5 | 15\n`);
    await ingested(bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.\n\nUnit | Count\nB1 | 21\nB2 | 22\nB3 | 23\nB4 | 24\nB5 | 25\n`);
    const herPage = (a1: number) => `${NEIGHBOUR} counted the crates of the Kelmarsh depot.\n\nUnit | Count\nA1 | ${a1}\nH1 | 3\n`;
    const herId = await ingested(hers, herPage(4242));
    await ingested(hers, `${NEIGHBOUR} listed the items of the Kelmarsh depot.\n\nItem | Count\n${items}\n`);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const documentOf = async (words: string) => (await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.passages WHERE text LIKE ${`%${words}%`}`)[0]!.document_id;
    const [crates, list, lease] = [await documentOf('counted the crates'), await documentOf('listed the items'), await documentOf('signed the lease')];
    for (const words of ['counted the crates', 'listed the items']) await published(world, words, true);
    const mine = await tagIn(world, 'signed the lease', AMOUNT_TAG);
    type Member = Answer & { readonly restsOn: unknown[]; readonly partialReads: unknown[]; readonly unitsStatedTwice?: Array<{ unit: string }>; readonly unitsStatedTwiceTotal?: number };
    // Her table read whole, then the units' filter, then the answer resting on her line.
    let steps = 0;
    const filtered = (attempt: { purpose: string; prompt: string }) => {
        if (attempt.purpose !== 'reason') return undefined;
        steps += 1;
        const [handle] = [...new Set([...attempt.prompt.matchAll(/\[RESULT_[0-9a-f]{16}_[1-9]\]/gu)].map((m) => m[0]))];
        return { text: JSON.stringify(steps === 1 ? callWritten('records', { type: 'table_line', where: { doc: crates } })
            : steps === 2 ? callWritten('private', { op: 'filter', rows: { value: 'Count', distinct: 'Unit' }, cmp: 'lt', threshold: mine })
                : answerWritten(`Counted ${handle}; the lease ${mine}.`, [{ document: crates, table: 1, line: 2 }])) };
    };
    const inPart = (attempt: { purpose: string }) => {
        if (attempt.purpose !== 'reason') return undefined;
        steps += 1;
        return { text: JSON.stringify(steps === 1 ? callWritten('records', { type: 'table_line', where: { doc: list } })
            : answerWritten('The first item counts 1.', [{ document: list, table: 1, line: 2 }])) };
    };
    let version = 4242;
    for (const door of ['curl', 'mcp'] as const) {
        // `during` before the model's call that answers: the third of the filter's, the second of the partial read's.
        const ask = async (script: typeof filtered | typeof inPart, during: (() => Promise<void>) | null) => {
            steps = 0;
            world.model.script = script;
            const calls = world.model.attempts.length;
            const answering = script === filtered ? 2 : 1;
            world.model.during = during === null ? null : async () => { if (world.model.attempts.length === calls + answering) await during(); };
            const reply = await asked(world, door, door === 'curl' ? bearer : host, 'How many crates are at the Kelmarsh depot?', 'reason');
            world.model.during = null;
            const [line] = (await servedLines(world)).slice(-1);
            return { reply, member: reply.body.answer as Member, results: line!.after_state.split(' ').at(-1) };
        };
        const control = await ask(filtered, null);
        const [handle] = control.member.handles;
        assert.ok(control.member.values?.some((v) => v.tag === handle && 'value' in v), `${door}, the control: ${control.reply.text}`);
        assert.deepEqual([control.member.unitsStatedTwice?.map((u) => u.unit), control.member.unitsStatedTwiceTotal, control.member.restsOn.length, control.results],
            [['A1', 'B1', 'B2', 'B3'], 6, 1, '1'], `${door}, the control`);
        const withdrawn = await ask(filtered, () => published(world, 'counted the crates', false));
        assert.deepEqual([withdrawn.member.values?.find((v) => v.tag === withdrawn.member.handles[0]), withdrawn.member.unitsStatedTwice?.map((u) => u.unit),
            withdrawn.member.unitsStatedTwiceTotal, withdrawn.member.restsOn.length, withdrawn.results],
        [{ tag: withdrawn.member.handles[0], reason: 'not_held' }, ['B1', 'B2', 'B3'], undefined, 0, '0'], `${door}, her page withdrawn: ${withdrawn.reply.text}`);
        assert.ok(!withdrawn.reply.text.includes(crates) && !shows(withdrawn.reply.text, '4242'), `${door}: nothing of her page`);
        await published(world, 'counted the crates', true);
        const read = await ask(inPart, null);
        assert.ok(JSON.stringify(read.member.partialReads).includes(list), `${door}, the control: her page read in part, named: ${read.reply.text}`);
        const unread = await ask(inPart, () => published(world, 'listed the items', false));
        assert.ok(unread.member.partialReads.length === 0 && !unread.reply.text.includes(list), `${door}, her page withdrawn: ${unread.reply.text}`);
        await published(world, 'listed the items', true);
        // Her page replaced while the model runs, published still: the lines its computation read are of a version out of the reader's reach.
        version += 1;
        const replaced = await ask(filtered, async () => {
            world.hooks.beforeEnqueue = (request) => ({ ...request, body: { ...request.body, publishToSpace: true } });
            await ingested(hers, herPage(version), herId);
            world.hooks.beforeEnqueue = undefined;
        });
        assert.deepEqual([replaced.member.values?.find((v) => v.tag === replaced.member.handles[0]), replaced.results],
            [{ tag: replaced.member.handles[0], reason: 'not_held' }, '0'], `${door}, her page replaced: ${replaced.reply.text}`);
    }
});

// @lesson -- red with an empty search's mode taken from its admission alone (services/masker/src/edge/work.ts), or its levels read again only
// beside a row found (services/core/src/repositories/passageSearch.ts, searchInClearStatement): a search that finds nothing after every
// family is switched off told tls_clear.
test('@lesson a search in clear that finds no row is told the mode the levels read again give, and its audit line by them, through curl and the hosted MCP: the levels open, tls_clear and one line, rows 0; every family switched off after the admission, masked and no line', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    const families = ['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN', 'AMOUNT', 'ADDRESS', 'DOB', 'CARD'];
    for (const door of ['curl', 'mcp'] as const) {
        const credential = door === 'curl' ? bearer : host;
        const before = (await servedLines(world)).length;
        const open = await asked(world, door, credential, 'Who signed the lease?', 'rows');
        assert.deepEqual([open.body.data.length, open.body.presentation.effective, (await servedLines(world)).length], [0, 'tls_clear', before + 1], `${door}: ${open.text}`);
        assert.match((await servedLines(world)).at(-1)!.after_state, /^rows 0 writings 0 results 0$/u, door);
        world.hooks.afterAdmitSearch = async (answer) => {
            await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) SELECT ${PROJECT}, f, 'forbidden' FROM pg_catalog.unnest(${families}::pg_catalog.text[]) AS f`;
            return answer;
        };
        const narrowed = await asked(world, door, credential, 'Who signed the lease?', 'rows');
        world.hooks.afterAdmitSearch = undefined;
        await world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`;
        assert.deepEqual([narrowed.body.data.length, narrowed.body.presentation.effective, (await servedLines(world)).length], [0, 'masked', before + 1], `${door}: ${narrowed.text}`);
    }
});

/** The audit lines released to be rendered in clear, by their ids, the newest last. */
const releasedIds = async (world: EdgeWorld) => [...await world.h.scratch.sql<Array<{ id: string }>>`SELECT id FROM core.audit_logs WHERE action = 'served_in_clear' ORDER BY occurred_at, id`].map((row) => row.id);

/** The masker's lines of `message`, read as written. */
const maskerLinesOf = (world: EdgeWorld, message: string) => world.maskerLines.flatMap((line) => line.split('\n')).filter((line) => line.includes(`"${message}"`))
    .map((line) => JSON.parse(line) as Record<string, unknown>);

// @lesson -- red with the masker's line naming no audit line where the rendering fails after the core writes one (services/masker/src/edge/work.ts,
// released; services/masker/src/edge/server.ts, respond), or with no line where its answer never reaches its client (masker_edge_undelivered).
test('@lesson a request released to be rendered in clear whose rendering fails, or whose answer never reaches its client, keeps its audit line, which the masker\'s line names by its id: through curl a 500, through the hosted MCP a tool\'s error, no value rendered; a client gone once the core answered, an answer undelivered; the honest request, a line naming none', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot.`);
    const corrupted = (answer: Parameters<NonNullable<EdgeWorld['hooks']['afterSearch']>>[0]) => (answer.ok && answer.value.rendering !== undefined
        ? { ok: true as const, value: { ...answer.value, rendering: { ...answer.value.rendering, writings: answer.value.rendering.writings.map((w) => ({ ...w, family: 'f'.repeat(32) })) } } } : answer);
    world.hooks.afterSearch = corrupted;
    const rest = await world.curl('POST', SEARCH, { bearer, body: { question: `What did ${PERSON_A} sign?`, spaces: [SPACE], want: 'rows', consent: CLEAR } });
    const afterRest = await releasedIds(world);
    const mcp = await mcpSearch(world, host, { question: `What did ${PERSON_A} sign?`, want: 'rows', consent: CLEAR });
    world.hooks.afterSearch = undefined;
    const afterMcp = await releasedIds(world);
    const failed = maskerLinesOf(world, 'masker_edge_answered').filter((line) => line.released !== undefined);
    assert.deepEqual([rest.status, rest.text.includes(PERSON_A), (mcp.body as { result: { isError?: boolean } }).result.isError, mcp.text.includes(PERSON_A)], [500, false, true, false], `${rest.text} ${mcp.text}`);
    assert.deepEqual(failed.map((line) => [line.route, line.refusal, line.released]), [['edge_search', 'material_unauthentic', afterRest.at(-1)], ['edge_mcp', 'material_unauthentic', afterMcp.at(-1)]]);
    assert.equal(afterMcp.length, 2, 'each line kept');
    // A client gone once the core answered, before its answer: the line of the answer undelivered names its audit line.
    const head = [`POST ${SEARCH} HTTP/1.1`, `Host: ${EDGE_HOST}`, `Authorization: Bearer ${bearer}`, 'Content-Type: application/json'];
    const body = Buffer.from(JSON.stringify({ question: `What did ${PERSON_A} sign?`, spaces: [SPACE], want: 'rows', consent: CLEAR }));
    const socket = connectTls({ host: '127.0.0.1', port: world.edgePort, servername: EDGE_HOST, ca: world.edgeCa });
    await new Promise<void>((resolve) => socket.once('secureConnect', () => resolve()));
    world.hooks.afterSearch = (answer) => {
        socket.destroy();
        return new Promise((resolve) => { setTimeout(() => resolve(answer), 50); });
    };
    socket.write(Buffer.concat([Buffer.from([...head, `Content-Length: ${body.length}`, '', ''].join('\r\n')), body]));
    for (let waited = 0; maskerLinesOf(world, 'masker_edge_undelivered').length === 0 && waited < 100; waited += 1) await new Promise((resolve) => { setTimeout(resolve, 50); });
    world.hooks.afterSearch = undefined;
    const ids = await releasedIds(world);
    assert.deepEqual(maskerLinesOf(world, 'masker_edge_undelivered').map((line) => [line.route, line.released]), [['edge_search', ids.at(-1)]]);
    // The control: an honest request in clear, its line naming no audit line.
    const honest = await world.curl('POST', SEARCH, { bearer, body: { question: `What did ${PERSON_A} sign?`, spaces: [SPACE], want: 'rows', consent: CLEAR } });
    assert.equal(honest.status, 200);
    assert.equal(maskerLinesOf(world, 'masker_edge_answered').at(-1)?.released, undefined, 'a request served names no line');
});

// @lesson -- red with a name rendered by other material than the writings of the rows the reader reads (services/masker/src/edge/render.ts,
// materialOf, form): a person another member's private page alone names, her tag copied into the reader's row, shown; or, once a page the
// reader reads names her, shown otherwise than as that page wrote her.
for (const via of TRANSPORTS) {
    test(`@lesson a name renders only where a page the reader reads holds it (${via}): a person only another member's private page names, her tag copied into the reader's row, stays a tag, not_held, in the row and in the answer; the same tag once a page the reader reads holds her name, as that page wrote it`, WAITS, async (t) => {
        const world = await clearWorld(t, via);
        const hers = await world.reader('neighbour');
        const reader = await world.reader();
        await world.write(t, [[hers, `${NEIGHBOUR} signed the deed of the Kelmarsh depot.`], [reader, `${PERSON_A} signed the lease of the Kelmarsh depot.`]]);
        const neighbour = await tagIn(world, 'signed the deed', PERSON_TAG);
        const own = await tagIn(world, 'signed the lease', PERSON_TAG);
        // Her tag copied into the reader's row, held by its tags as every row's identities are: no writing of the reader's holds her name.
        // No clear word beside it, which the row's entries would not vouch for: the answer's completion takes the row as its source.
        await world.h.scratch.sql`UPDATE core.passages SET text = text || ${` ${neighbour}`}, tags = pg_catalog.array_append(tags, ${neighbour}::pg_catalog.text)
            WHERE text LIKE '%signed the lease%'`;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(`${own} signed, ${neighbour} witnessed.`, [rowNumber(attempt.prompt, 'signed the lease')])) } : undefined);
        const hidden = await world.ask(reader, 'Who signed the lease of the Kelmarsh depot?', 'answer');
        const row = hidden.data.find((r) => r.text.includes('signed the lease'));
        assert.deepEqual([row?.values, hidden.answer?.values], [[{ tag: own, value: PERSON_A }, { tag: neighbour, reason: 'not_held' }],
            [{ tag: own, value: PERSON_A }, { tag: neighbour, reason: 'not_held' }]], hidden.text);
        assert.ok(!hidden.text.toLowerCase().includes(NEIGHBOUR.toLowerCase()), 'her name nowhere in the reply');
        // Her page published to the Space: a page the reader reads holds her name, and its form renders beside the copied tag.
        await published(world, 'signed the deed', true);
        const held = await world.ask(reader, 'Who signed the lease or the deed of the Kelmarsh depot?', 'answer');
        const copied = held.data.find((r) => r.text.includes('signed the lease'))?.values?.find((v) => v.tag === neighbour);
        assert.deepEqual(copied, { tag: neighbour, value: NEIGHBOUR }, held.text);
    });
}

// @lesson -- red with a name neither an answer's rows nor its question hold rendered by the registry's canonical (services/masker/src/edge/
// render.ts, renderAnswer and valuesOf): a name the model writes beyond the memory, and a tag a row's own writing does not hold, shown
// folded -- in lower case, its diacritics and its apostrophe gone; and with a form past its family's cap taken for none (materialOf,
// form): such a name not_held, or shown whole at the edge.
for (const via of TRANSPORTS) {
    test(`@lesson a name the model writes beyond the memory renders as the page the reader reads wrote it, never as the registry's canonical (${via}): its case, its diacritics and its apostrophe kept, in the answer and in a row whose own writing does not hold her; a name past its family's cap too_long`, WAITS, async (t) => {
        assert.notEqual(canonicalName(ACCENTED, 'PERSON'), ACCENTED.toLowerCase(), 'her canonical is other than her name beyond its case');
        const world = await clearWorld(t, via);
        const reader = await world.reader();
        await world.write(t, [[reader, `${ACCENTED} chaired the board of the Kelmarsh depot.`], [reader, `${PAST_CAP} audited the books of the Kelmarsh depot.`],
            [reader, 'The Kelmarsh depot renewed its lease.']]);
        const hers = await tagIn(world, 'chaired the board', PERSON_TAG);
        const long = await tagIn(world, 'audited the books', PERSON_TAG);
        // Her tag in a row whose own writing holds no form of her, held by its tags as every row's identities are, no clear word beside it.
        await world.h.scratch.sql`UPDATE core.passages SET text = text || ${` ${hers}`}, tags = pg_catalog.array_append(tags, ${hers}::pg_catalog.text)
            WHERE text LIKE '%renewed its lease%'`;
        let step = 0;
        world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'unknown')
            : [callWritten('search', { query: 'the board' }), callWritten('search', { query: 'the books' }), callWritten('search', { query: 'the lease' }),
                answerWritten(`${ACCENTED} chaired it and ${PAST_CAP} audited it, as is known.`, [], 'knowledge')][Math.min(step++, 3)]) });
        const found = await world.ask(reader, 'Who ran the Kelmarsh depot?', 'answer');
        assert.equal(found.status, 200, found.text);
        assert.deepEqual(found.answer?.values, [{ tag: hers, value: ACCENTED }, { tag: long, reason: 'too_long' }], found.text);
        assert.deepEqual(found.data.find((r) => r.text.includes('renewed its lease'))?.values, [{ tag: hers, value: ACCENTED }], found.text);
        for (const name of [ACCENTED, PAST_CAP]) assert.ok(!found.text.includes(canonicalName(name, 'PERSON')), `${name}: never its canonical`);
    });
}

// @lesson -- red with a name neither an answer's rows nor its question hold rendered by another writing than the first of the rows' its
// Space holds (services/masker/src/edge/render.ts, materialOf, form; services/core/src/repositories/clearMaterial.ts, renderingColumn):
// two pages writing her otherwise, the last of them shown, or another than the order the writings come in.
for (const via of TRANSPORTS) {
    test(`@lesson a name the rows and the question do not hold renders as the first writing that holds it, in the order the writings come, of the rows the reader reads (${via}): two pages write one person two ways, each row shows its own, the answer the first's`, WAITS, async (t) => {
        assert.equal(canonicalName(ACCENTED_PLAIN, 'PERSON'), canonicalName(ACCENTED, 'PERSON'), 'one canonical, two writings');
        const world = await clearWorld(t, via);
        const reader = await world.reader();
        await world.write(t, [[reader, `${ACCENTED} chaired the board of the Kelmarsh depot.`], [reader, `${ACCENTED_PLAIN} audited the books of the Kelmarsh depot.`]]);
        const chaired = await tagIn(world, 'chaired the board', PERSON_TAG);
        assert.equal(await tagIn(world, 'audited the books', PERSON_TAG), chaired, 'one identity on both pages');
        // The writings come in the order of their namespaces, each row's own: the first holding her is the first page's in that order.
        const pages = await world.h.scratch.sql<Array<{ text: string; ns: string }>>`SELECT text, tier3_ns AS ns FROM core.passages WHERE text LIKE '%Kelmarsh depot%' ORDER BY tier3_ns`;
        assert.equal(pages.length, 2, 'two pages, a writing each');
        const first = pages[0]!.text.includes('chaired the board') ? ACCENTED : ACCENTED_PLAIN;
        let step = 0;
        world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'unknown')
            : [callWritten('search', { query: 'the board' }), callWritten('search', { query: 'the books' }), callWritten('search', { query: 'the depot' }),
                answerWritten(`${chaired} ran the depot, as is known.`, [], 'knowledge')][Math.min(step++, 3)]) });
        const found = await world.ask(reader, 'Who ran the Kelmarsh depot?', 'answer');
        assert.equal(found.status, 200, found.text);
        assert.deepEqual([found.data.find((r) => r.text.includes('chaired the board'))?.values, found.data.find((r) => r.text.includes('audited the books'))?.values],
            [[{ tag: chaired, value: ACCENTED }], [{ tag: chaired, value: ACCENTED_PLAIN }]], `each row by its own writing: ${found.text}`);
        assert.deepEqual(found.answer?.values, [{ tag: chaired, value: first }], found.text);
    });
}

/** The relations of `names` a plan's nodes scan, each a node, as EXPLAIN gives them in JSON. */
function scanned(plan: Record<string, unknown>, names: readonly string[]): string[] {
    const found = names.includes(plan['Relation Name'] as string) ? [plan['Relation Name'] as string] : [];
    return [...found, ...((plan.Plans as Array<Record<string, unknown>> | undefined) ?? []).flatMap((kid) => scanned(kid, names))];
}

// @lesson -- red with the levels read again in each expression that takes them (services/core/src/repositories/clearMaterial.ts, levelsRead and
// stillOut): the project's switches and an MCP host's apps scanned for the rendering and again for the audit line, in one statement.
test('@lesson a statement in clear reads the levels again once, its rendering, its audit line and the mode taking them from one row: its plan, run, scans core.exit_switches once and an MCP host\'s apps once, the rows\' statement and the answer\'s after its model each', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const host = await approvedHost(world);
    await ingest(t, world, bearer, `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`);
    const person = await tagIn(world, 'signed the lease', PERSON_TAG);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(`${person} signed.`, [1])) } : undefined);
    for (const want of ['rows', 'answer'] as const) {
        world.h.log.clear();
        const reply = await mcpSearch(world, host, { question: `What did ${PERSON_A} sign?`, want, consent: CLEAR });
        assert.equal((reply.body as { result: { structuredContent: Reply } }).result.structuredContent.presentation.effective, 'tls_clear', reply.text);
        const sent = world.h.log.logged().findLast((entry) => entry.statement.includes('"served_audit"'));
        assert.ok(sent !== undefined, want);
        const values: Array<string | null> = [];
        for (const m of sent.detail.matchAll(/\$(\d+) = (NULL|'((?:[^']|'')*)')/gu)) values[Number(m[1]) - 1] = m[2] === 'NULL' ? null : m[3]!.replaceAll("''", "'");
        const rolled = new Error('rolled back');
        let visits: string[] = [];
        try {
            await world.h.scratch.sql.begin(async (q) => {
                const [report] = await q.unsafe<Array<{ 'QUERY PLAN': Array<{ Plan: Record<string, unknown> }> }>>(`EXPLAIN (ANALYZE, FORMAT JSON, TIMING OFF) ${sent.statement}`, values);
                visits = scanned(report!['QUERY PLAN'][0]!.Plan, ['apps', 'exit_switches']);
                throw rolled;
            });
        } catch (error) {
            if (error !== rolled) throw error;
        }
        assert.deepEqual(visits.sort(), ['apps', 'exit_switches'], `${want}: each read once`);
    }
});

// @lesson -- red with the question's continuation sealed at the edge at its values' length (services/masker/src/custody/gbcap.ts,
// sealContinuation and heldToCaps): the core handed a continuation whose length tells a name's.
test('@lesson at the edge the question\'s continuation the core is handed is one length whatever its values: a short name, a long one and one past its family\'s cap, under one masked question', WAITS, async (t) => {
    const named = ['Ilvana Torsk', 'Ilvana Maribeth Torskeldottir-Vanderhoeven', `Ilvana ${'Torskeldottir'.repeat(5)}`];
    const world = await edgeWorld(t, { double: { names: named.map((surface) => ({ surface, category: 'person' as const })) } });
    const { bearer } = await world.child();
    const continuations: string[] = [];
    world.hooks.beforeSearch = (request) => { if (request.body.continuation !== null) continuations.push(request.body.continuation); return request; };
    world.model.script = () => ({ text: JSON.stringify(directWritten('TEST: nothing stated.', [], 'knowledge')) });
    for (const name of named) await clearSearch(world, bearer, `What did ${name} pay at the Kelmarsh depot?`, 'answer');
    world.hooks.beforeSearch = undefined;
    assert.equal(continuations.length, named.length, 'a continuation each');
    assert.deepEqual(continuations.map((c) => c.length), continuations.map(() => continuations[0]!.length), 'one length');
});

// @lesson -- red with a value only another Space of the reader holds rendered at the edge, or left out of the values beside the answer
// (services/masker/src/edge/render.ts): the reply in clear shows another Space's value in a search of this one, or nothing of the tag.
test('@lesson at the edge, asked in clear: a name only another Space of the reader holds, which the model writes in an answer beyond the memory, stays its tag, its value not_held; the control, the request naming that Space, renders it', WAITS, async (t) => {
    const elsewhere = 'Ottoline Varga';
    const two = spaceIdOf('two');
    const world = await edgeWorld(t, { double: { names: [...DOUBLE.names, { surface: elsewhere, category: 'person' }] } });
    const { bearer } = await world.child();
    // Another Space of the reader's, its epoch's key minted by the masker, its page naming her; the reader's own page here.
    await spaceRows(world.h.scratch).space(PROJECT, two);
    await spaceRows(world.h.scratch).member(PROJECT, two, SUBJECT);
    const minted = world.masker.custody.mintSpaceEpochKey(PROJECT, two);
    await insertEpochWrap(world.h.database.db, { projectId: PROJECT, clusterId: two, epoch: minted.counter, keyId: minted.kid, ciphertext: minted.blob });
    for (const [space, content] of [[two, `${elsewhere} opened the regatta in the harbour.`], [SPACE, `${PERSON_A} signed the lease of the Kelmarsh depot.`]] as const) {
        const ingested = await world.curl('POST', `/v1/projects/${PROJECT}/spaces/${space}/memories`, { bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId: newMemoryId(), content } });
        assert.equal(ingested.status, 202, ingested.text);
    }
    const worker = await world.worker(t);
    await worker.ended(6);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const said = `${elsewhere} opened the regatta; the memory does not hold it.`;
    const asked = async (spaces: readonly string[]) => {
        let step = 0;
        world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'unknown') : [callWritten('search', { query: 'the regatta' }),
            callWritten('search', { query: 'the harbour' }), callWritten('search', { query: 'the opening' }), answerWritten(said, [], 'knowledge')][Math.min(step++, 3)]) });
        const reply = await world.request('POST', SEARCH, { bearer, body: { question: 'Who opened the regatta?', spaces, want: 'answer', consent: CLEAR }, operationId: 'edgeSearch' });
        assert.equal(reply.status, 200, reply.text);
        return (reply.body as Reply).answer!;
    };
    const here = await asked([SPACE]);
    const his = /^\[PERSON_[0-9a-f]{16}\]/u.exec(here.text)?.[0];
    assert.equal(here.text, `${his} opened the regatta; the memory does not hold it.`);
    assert.deepEqual(here.values, [{ tag: his, reason: 'not_held' }], 'her value not available in this search');
    assert.ok(!JSON.stringify(here).includes(elsewhere), 'her name nowhere in the reply');
    const both = await asked([SPACE, two]);
    assert.deepEqual(both.values, [{ tag: his, value: elsewhere }], 'the control: the request that names her Space renders her, as her page there wrote her');
});

// @lesson -- an answer taken with a tag the masker wrote may show a reader in clear the bare tag: an answer whose words two pages the
// reader reads each write for a person of their own is taken with the tag the masker writes for that shared form, which no page holds;
// the reader in clear must read the words, never the bare tag.
test('@lesson an answer that writes a form two pages the reader reads each write for a person of their own -- a titled surname --, its tag the masker\'s for the shared form: the reader in clear reads the words as the pages wrote them beside it, never the bare tag', WAITS, async (t) => {
    const [first, second, shared] = ['Wendeline Okkerby', 'Jasper Okkerby', 'Dr Okkerby'];
    const world = await edgeWorld(t, { double: { names: [first, second, shared].map((surface) => ({ surface, category: 'person' as const })) } });
    const { bearer } = await world.child();
    await ingest(t, world, bearer, `${first} signed the lease of the Kelmarsh depot. ${shared} paid the fee.`, `${second} signed the deed of the Halvern yard. ${shared} paid the rent.`);
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(directWritten(`${shared} paid the fee.`, [rowNumber(attempt.prompt, 'signed the lease')])) } : undefined);
    const found = await clearSearch(world, bearer, 'Who paid the fee of the Kelmarsh depot?', 'answer');
    assert.equal(found.status, 200, found.text);
    const rows = (found.body.data as ReadonlyArray<{ readonly text: string }>).map((row) => row.text);
    const tag = /\[PERSON_[0-9a-f]{16}\]/u.exec(found.body.answer?.text ?? '')?.[0] ?? '';
    assert.ok(tag !== '' && rows.every((text) => !text.includes(tag)), `the shared form's own tag, which no row holds: ${found.text}`);
    assert.deepEqual(found.body.answer?.values, [{ tag, value: shared }], `the words beside it: ${found.text}`);
});
