// The agent's tools opened to outside agents (services/core/src/http/toolRoute.ts) on the real path: a call sealed by the client
// for the masker, its reply key in the envelope, posted with its proof, opened by the masker's real server on mTLS, its clear names and
// words masked as a question's, the tool run under the read the gate admitted, the reply encrypted for the reply key (gbcrep/1). Rows
// written as the stages write them name an invented person by the tag the masker mints for her name. Every name here is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { readFileSync } from 'node:fs';
import {
    COMPUTE_MOST_VALUES, DOCUMENT_ID, FIELD_NAME, OPENED_TOOLS, OPENED_TOOL_NAMES, PLAN_MOST_STEPS, TOOL_MOST_TEXTS, TYPE_NAME, toolOperationId, type OpenedToolName,
    type ToolMaskAnswer, type ToolMaskRequest, familyExits } from '../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { LINES_PAGE, PASSAGES_PAGE, RECORDS_PAGE, RECORD_SEARCH_BEST, REPLY_CHARACTERS } from '../../services/core/src/search/tools.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { catalogOf, documentOf, idIn, publishedOver } from './testing/toolRows.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { payloadIssue } from '../../packages/surface/src/payloadForms.ts';
import { TOOL_REFUSALS } from '../../packages/surface/src/problems.ts';

/** What a reply asked in clear says where no level forbids a family: each family on request, masked until the clear is rendered. */
const CLEAR_ASKED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });

const WAITS = { timeout: 120_000 };
const NAME = 'Ilvana Torsk';
const FIRM = 'Quellmoor Cartage';
const SHUT = spaceIdOf('shut');
/** A second Space of the project, the reader's too. */
const TWO = spaceIdOf('two');
/** A Space no row holds. */
const ABSENT = spaceIdOf('absent');
const DOC = `doc_${'1'.repeat(32)}`;
const SHUT_DOC = `doc_${'2'.repeat(32)}`;
const ner = () => nerDouble({ names: [{ surface: NAME, category: 'person' }, { surface: FIRM, category: 'organization' }] });

type Session = { readonly bearer: string; readonly key: KeyHeld };
type Result = { readonly data: Record<string, unknown>; readonly presentation: Record<string, unknown> };

/** A tool's call sealed for the masker with a new reply key, posted on its route with its proof: the answer, and the reply opened where it is one. */
async function called(world: SealedWorld, session: Session, tool: OpenedToolName, payload: unknown, over: { readonly consent?: { mode: 'masked' | 'clear' } } = {}) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, payload, {
        operation: tool, idempotencyKey: undefined, replyKey: replyKey.publicJwk,
        ...(over.consent === undefined ? {} : { consent: over.consent }),
    });
    const target = toolTarget(tool);
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target, idempotencyKey: null });
    if (answer.status !== 200) return { answer, result: null };
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId(tool), proof });
    assert.ok(reply.ok, JSON.stringify(reply));
    return { answer, result: JSON.parse(new TextDecoder().decode(reply.plaintext)) as Result };
}

/** A tool's reply, 200 and opened: its data. */
async function data(world: SealedWorld, session: Session, tool: OpenedToolName, payload: unknown, over: Parameters<typeof called>[4] = {}) {
    const { answer, result } = await called(world, session, tool, payload, over);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return result!.data;
}

/**
 * The world of the lessons: the catalog, and a document of the reader's Space whose first page names the person and the firm, whose
 * second is a table of them and of one line more than a page of lines, whose later pages name the person each, so that her passages are
 * one more than a page of them; its records an agreement of the two, and one record more than a page of records.
 */
async function withTheRows(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    await catalogOf(world, PROJECT);
    const session = await world.signIn();
    const person = `[PERSON_${world.identityOfName('PERSON', NAME)}]`;
    const firm = `[ORGANIZATION_${world.identityOfName('ORGANIZATION', FIRM)}]`;
    const lease = { type: 'agreement', statement: `${person} leased the depot from ${firm}.`, fields: { parties: [person, firm], object: 'the depot', terms: `${person} keeps the keys` },
        participants: [[person, 'tenant'], [firm, 'landlord']] as const, passage: 1 };
    const lots = Array.from({ length: RECORDS_PAGE }, (_, i) => ({ type: 'agreement', statement: `Lot ${i + 1} of the depot.`, fields: { object: `Lot ${i + 1}` }, participants: [], passage: 1 }));
    const pages = Array.from({ length: PASSAGES_PAGE - 1 }, (_, i) => ({ page: 3 + i, text: `${person} visited the depot on day ${i + 1}.` }));
    const ids = await documentOf(world, PROJECT, {
        id: DOC, space: SPACE, owner: 'owner', records: [lease, ...lots],
        passages: [
            { page: 1, text: `${person} signed the lease of the ${firm} depot.` },
            { page: 2, table: [['Party', 'Role'], [person, 'tenant'], [firm, 'landlord'], ...Array.from({ length: LINES_PAGE - 2 }, (_, i) => [`Bay ${i + 1}`, 'storage'])] },
            ...pages,
        ],
    });
    return { world, session, person, firm, lease: ids[0]! };
}

/** The masker's calls of tools as the core sent them and the masker answered them, from here on. */
function toolCalls(world: SealedWorld) {
    const seen: Array<{ request: ToolMaskRequest; answer: ToolMaskAnswer }> = [];
    world.hooks.onTool = (request, answer) => { seen.push({ request, answer }); };
    return seen;
}

const clearOf = (value: unknown) => [NAME, ...NAME.split(' '), FIRM].filter((word) => JSON.stringify(value).includes(word));

// @lesson -- red with the masker's masking skipped for a tool's text (services/masker/src/calls/toolMask.ts): it holds that a name an
// outside agent writes in clear reaches the core as its tag alone, under which the tool finds the person's places.
test('@lesson entity, an identity written as a name in clear: the masker masks it as a question, the core runs the tool on her tag and finds her places; the core holds no word of the name, one masking, one call of the masker', WAITS, async (t) => {
    const { world, session, person } = await withTheRows(t);
    const seen = toolCalls(world);
    const found = await data(world, session, 'entity', { spaces: [SPACE], tag: NAME });
    assert.equal(found.tag, person, 'the tag the masker mints for the name');
    assert.equal(found.found, true, JSON.stringify(found));
    assert.deepEqual((found.places as Array<Record<string, unknown>>).map((p) => [p.document, (p.passages as number) > 0, p.records]), [[DOC, true, 1]]);
    assert.equal(seen.length, 1, 'one call of the masker');
    assert.deepEqual(seen[0]!.answer.call, { tag: person }, 'the call the core runs: the name masked');
    assert.deepEqual(seen[0]!.answer.counts.texts, 1, 'one masking');
    assert.deepEqual(clearOf(seen[0]!.answer), [], 'no word of the name in what the core read');
    assert.equal(world.answers.at(-1)?.outcome?.maskings, 1);
    for (const word of [NAME, ...NAME.split(' ')]) assert.deepEqual(await world.holding(word), [], word);
    // A tag as a reply writes it passes as written: the same identity, no masking.
    const again = await data(world, session, 'entity', { spaces: [SPACE], tag: person });
    assert.deepEqual([again.tag, again.found, seen.at(-1)!.answer.counts.texts], [person, true, 0]);
    // A name the masker's model takes for no identity reaches the core as no text: the tool refuses it, and the core holds no word of it.
    const missed = await data(world, session, 'entity', { spaces: [SPACE], tag: 'Odile Brecknell' });
    assert.equal(typeof missed.error, 'string', JSON.stringify(missed));
    assert.deepEqual(seen.at(-1)!.answer.call, { tag: '' }, 'the call the core runs: no text');
    for (const word of ['Odile Brecknell', 'Brecknell']) assert.deepEqual(await world.holding(word), [], word);
});

test('@lesson records, its clear words masked where its call holds them -- a participant by name, a field\'s part, a cell\'s text --, each matched as the memory holds it; a call of none masks nothing', WAITS, async (t) => {
    const { world, session, person, lease } = await withTheRows(t);
    const seen = toolCalls(world);
    // Each call as the core ran it, its name masked, then its rows: the memory's own, found by the tag.
    const byName = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', where: { participant: NAME } });
    assert.deepEqual(seen.at(-1)!.answer.call.where, { participant: person });
    assert.deepEqual(byName.rows === undefined ? byName : unitRecords(byName), [[SPACE, lease]]);
    const byPart = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', where: { contains: { terms: NAME } } });
    assert.deepEqual(seen.at(-1)!.answer.call.where, { contains: { terms: person } });
    assert.deepEqual(byPart.rows === undefined ? byPart : unitRecords(byPart), [[SPACE, lease]]);
    const byCell = await data(world, session, 'records', { spaces: [SPACE], type: 'table_line', where: { cell: { Party: NAME } } });
    assert.deepEqual(seen.at(-1)!.answer.call.where, { cell: { Party: person } });
    assert.deepEqual(byCell.rows === undefined ? byCell : (byCell.rows as Array<{ cells: unknown }>).map((r) => r.cells), [[person, 'tenant']]);
    assert.deepEqual(seen.map((s) => s.answer.counts.texts), [1, 1, 2], 'one masking each, the cell\'s column\'s name and its text');
    // The control: no clear word, no masking; the call handed back as written.
    const plain = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', where: { doc: DOC } });
    assert.equal(plain.total, RECORDS_PAGE + 1);
    assert.deepEqual([seen.at(-1)!.answer.counts.texts, seen.at(-1)!.answer.call], [0, { type: 'agreement', where: { doc: DOC } }]);
    assert.deepEqual(clearOf(seen.map((s) => s.answer)), []);
});

test('@lesson record_search\'s question masked as a search\'s before its vector: the records nearest it, never a complete set', WAITS, async (t) => {
    const { world, session, person } = await withTheRows(t);
    const seen = toolCalls(world);
    const embedded = world.embedded.length;
    const nearest = await data(world, session, 'record_search', { spaces: [SPACE], query: `What did ${NAME} lease?` });
    assert.equal(nearest.complete, false);
    assert.ok((nearest.records as unknown[]).length >= 1, JSON.stringify(nearest));
    assert.deepEqual(world.embedded.slice(embedded), [`What did ${person} lease?`], 'the vector of the masked question');
    assert.deepEqual(seen.map((s) => s.answer.counts.texts), [1]);
    assert.deepEqual(clearOf([seen.map((s) => s.answer), world.embedded]), []);
});

test('@lesson read holds no clear text: the masker opens its call and masks nothing, the core reads no vocabulary for it; a page whole in its order', WAITS, async (t) => {
    const { world, session, person } = await withTheRows(t);
    const seen = toolCalls(world);
    world.h.log.clear();
    const page = await data(world, session, 'read', { spaces: [SPACE], doc: DOC, page: 2 });
    assert.equal(page.complete, true);
    const [table] = page.passages as Array<{ lines: string[] }>;
    assert.equal(table!.lines[1], `2: ${person} | tenant`);
    assert.deepEqual([seen[0]!.request.vocabulary, seen[0]!.request.knownIdentities, seen[0]!.answer.counts.texts, seen[0]!.answer.call], [null, [], 0, { doc: DOC, page: 2 }]);
    assert.ok(!world.h.log.statements().some((text) => /"vocabulary_counts"/.test(text)), 'no summary read');
});

/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

// @lesson -- red with a tool run, or its unknown names answered, before its Spaces are decided (services/core/src/http/toolRoute.ts): it holds,
// for every opened tool, that a Space the reader may not read -- one of the project shut to it, one no row holds -- refuses the call from
// the first statement alone, and that the refusal names its position alone; a person's name in snake case in its place, the masker refuses.
test('@lesson every opened tool: a Space past the envelope\'s own that the reader may not read refuses the call from the first statement alone, by its position and never its name, whatever else the call names; no word of it in a statement, its parameters, a line or a reply; the Spaces the reader may read served', WAITS, async (t) => {
    const { world, session } = await withTheRows(t);
    const scratch = searchWorld(world.h.scratch);
    await scratch.space(PROJECT, SHUT);
    await scratch.space(PROJECT, TWO);
    await scratch.member(PROJECT, TWO, SUBJECT);
    const [shutLease] = await documentOf(world, PROJECT, {
        id: SHUT_DOC, space: SHUT, owner: 'owner', passages: [{ page: 1, text: 'The shut ledger.' }],
        records: [{ type: 'agreement', statement: 'The shut ledger.', fields: { object: 'the ledger' }, participants: [] }],
    });
    const seen = toolCalls(world);
    const snake = 'ilvana_torsk';
    const payloads: Readonly<Record<OpenedToolName, Readonly<Record<string, unknown>>>> = {
        records: { type: 'agreement', where: { doc: [DOC, SHUT_DOC] } }, unit_history: { record: [SPACE, shutLease] }, entity: { tag: NAME }, read: { doc: SHUT_DOC, page: 1 },
        record_search: { query: NAME }, private: { steps: [{ op: 'count', rows: { doc: SHUT_DOC, contains: 'ledger' } }] },
    };
    // A first call keeps the reader's view's summary, so that a refusal counts the first statement alone.
    assert.equal((await called(world, session, 'entity', { spaces: [SPACE], tag: NAME })).answer.status, 200);
    const embedded = world.embedded.length;
    const calls: ReadonlyArray<readonly [OpenedToolName, Readonly<Record<string, unknown>>]> = [
        ...OPENED_TOOL_NAMES.map((tool) => [tool, payloads[tool]] as const), ['records', { type: 'no_type_of_the_catalog' }],
    ];
    for (const [tool, payload] of calls) {
        for (const [spaces, positions] of [[[SPACE, SHUT], [1]], [[SPACE, ABSENT], [1]], [[SPACE, TWO, ABSENT, SHUT], [2, 3]]] as const) {
            world.h.log.clear();
            const answered = world.answers.length;
            const { answer } = await called(world, session, tool, { spaces, ...payload });
            const [sent, details, said] = [statements(world), world.h.log.details(), world.answers.slice(answered)];
            const what = `${tool} naming ${JSON.stringify(spaces)}`;
            assert.deepEqual([answer.status, answer.body.code, (answer.body as Record<string, unknown>).spacePositions], [403, 'not_a_member', positions], `${what}: ${JSON.stringify(answer.body)}`);
            assert.deepEqual(seen.at(-1)!.answer.spaces, spaces, `${what}: the masker answered the Spaces its payload names`);
            assert.equal(sent.length, 1, `${what}: the first statement alone`);
            assert.ok(details.some((detail) => detail.startsWith('Parameters: ') && detail.includes(`'${PROJECT}'`)), `${what}: the control, its parameters read`);
            for (const held of [SHUT, ABSENT]) {
                assert.ok(![answer, sent, details, said].some((place) => JSON.stringify(place).includes(held)), `${what}: no word of ${held} in a statement, its parameters or the answer`);
            }
        }
        world.h.log.clear();
        const answered = world.answers.length;
        const { answer } = await called(world, session, tool, { spaces: [SPACE, snake], ...payload });
        assert.deepEqual([answer.status, answer.body.code, answer.outcome], [400, 'envelope_invalid', { refusal: 'payload_invalid', place: '/spaces/*' }], `${tool} naming ${snake}: ${JSON.stringify(answer.body)}`);
        assert.ok(![answer, statements(world), world.h.log.details(), world.answers.slice(answered)].some((place) => JSON.stringify(place).includes(snake)),
            `${tool}: no word of ${snake} in a statement, its parameters or the answer`);
    }
    assert.ok(![SHUT, ABSENT, snake].some((held) => JSON.stringify(world.h.lines).includes(held)), 'nor in the core\'s lines');
    assert.deepEqual(await world.holding(snake), [], 'no place of the core holds the name');
    assert.equal(world.embedded.length, embedded, 'no vector asked');
    assert.deepEqual([world.calls.plan, world.calls.compute], [0, 0], 'no computation asked');
    // The controls: the owner, who reads every Space the project holds, served the shut one; the member its two, and no row of the shut one.
    const owner = await world.signIn('owner');
    const shutRead = await data(world, owner, 'records', { spaces: [SPACE, SHUT], type: 'agreement', where: { doc: SHUT_DOC } });
    assert.ok(JSON.stringify(shutRead).includes(shutLease!), 'the owner reads the shut Space');
    const both = await data(world, session, 'records', { spaces: [SPACE, TWO], type: 'agreement' });
    assert.deepEqual([both.returned, both.complete, JSON.stringify(both).includes(shutLease!)], [RECORDS_PAGE, false, false]);
    const agent = await world.issueKey({ operations: ['search'], spaceIds: [SPACE, SHUT] });
    const keyed = await data(world, agent, 'records', { spaces: [SPACE, SHUT], type: 'agreement' });
    assert.deepEqual([keyed.error, (keyed.rows as unknown[]).length], [undefined, 0], 'a key\'s call held to the catalog its first statement read, its rows its own app\'s: none');
    const gone = await called(world, await world.issueKey({ operations: ['search'], spaceIds: [SPACE, spaceIdOf('gone')] }), 'records', { spaces: [SPACE, spaceIdOf('gone')], type: 'no_type_of_the_catalog' });
    assert.deepEqual([gone.answer.status, gone.answer.body.code, (gone.answer.body as Record<string, unknown>).spacePositions], [404, 'space_not_found', [1]], 'a key\'s own Space that is gone, whatever else the call names');
});

// @lesson -- red with a page of the tool read one row past its cap (services/core/src/search/tools.ts, the page's `rows`): it holds that
// an outside agent is answered the tool's page and no row past it, and that the next page starts at the row after the page's last.
test('@lesson a page is the tool\'s page and the next starts at its cursor: 25 records then 1, 60 table lines then 1, 10 passages of an identity then 1, each through the route', WAITS, async (t) => {
    const { world, session } = await withTheRows(t);
    const pageThrough = async (tool: OpenedToolName, payload: Record<string, unknown>, list: string) => {
        const first = await data(world, session, tool, { spaces: [SPACE], ...payload });
        const second = await data(world, session, tool, { spaces: [SPACE], ...payload, cursor: first.next_cursor });
        const ids = [...first[list] as unknown[], ...second[list] as unknown[]].map((row) => JSON.stringify(row));
        return { sizes: [(first[list] as unknown[]).length, first.complete, (second[list] as unknown[]).length, second.complete], distinct: new Set(ids).size, total: first.total };
    };
    assert.deepEqual(await pageThrough('records', { type: 'agreement' }, 'rows'), { sizes: [25, false, 1, true], distinct: 26, total: undefined });
    assert.deepEqual(await pageThrough('records', { type: 'table_line', where: { doc: DOC } }, 'rows'), { sizes: [60, false, 1, true], distinct: 61, total: 61 });
    assert.deepEqual(await pageThrough('entity', { tag: NAME, list: 'passages' }, 'passages'), { sizes: [10, false, 1, true], distinct: 11, total: 11 });
});

test('@lesson a cursor of the replies\' form no key holds is refused by the tool by name, in its reply as the agent reads it, and one of no such form by the masker; asked in clear, the reply stays masked and says each family\'s exit, by the project\'s switch and a key\'s level', WAITS, async (t) => {
    const { world, session, person } = await withTheRows(t);
    const refused = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', cursor: [SPACE] });
    assert.deepEqual(refused, { error: '"cursor" takes the value a reply gave as "next_cursor", as it gave it', code: 'invalid_request', nextStep: TOOL_REFUSALS.invalid_request });
    assert.equal(world.answers.at(-1)?.outcome?.toolRefused, true);
    // A Space's id a client writes in a cursor is compared with the read's own, and reaches no statement: a form the masker takes for a record's id among them.
    const [elsewhere, record] = ['f'.repeat(32), '1'.repeat(32)];
    await searchWorld(world.h.scratch).space(PROJECT, TWO);
    await searchWorld(world.h.scratch).member(PROJECT, TWO, SUBJECT);
    world.h.log.clear();
    assert.deepEqual(await data(world, session, 'entity', { spaces: [SPACE, TWO], tag: NAME, list: 'records', cursor: [elsewhere, record] }), refused, 'entity');
    assert.ok(!world.h.log.details().some((detail) => detail.includes(elsewhere)), 'entity: in no statement\'s parameters');
    for (const own of [SPACE, TWO]) {
        assert.ok(!('error' in await data(world, session, 'entity', { spaces: [SPACE, TWO], tag: NAME, list: 'records', cursor: [own, record] })), `entity: the control, a Space of the call's, ${own}`);
    }
    // A records cursor holds the type's id, the last unit's key's digest and the generation: each in its place, or the tool's refusal.
    const page = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement' });
    const [typeId, digest, generation] = page.next_cursor as [string, string, number];
    for (const misplaced of [[digest, typeId, generation], [elsewhere, digest, generation], [typeId, elsewhere.slice(0, 16), generation], [typeId, digest]]) {
        world.h.log.clear();
        assert.deepEqual(await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', cursor: misplaced }), refused, JSON.stringify(misplaced));
        assert.equal(statements(world).length, 1, 'refused from the first statement alone');
    }
    assert.ok(!('error' in await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', cursor: page.next_cursor })), 'records: the control, the cursor a reply gave');
    const free = await called(world, session, 'records', { spaces: [SPACE], type: 'agreement', cursor: ['nothing a reply gave'] });
    assert.deepEqual([free.answer.status, free.answer.body.code, free.answer.outcome], [400, 'envelope_invalid', { refusal: 'payload_invalid', place: '/cursor/*' }]);
    const { result } = await called(world, session, 'entity', { spaces: [SPACE], tag: NAME }, { consent: { mode: 'clear' } });
    assert.deepEqual(result?.presentation, CLEAR_ASKED);
    assert.equal(result?.data.tag, person, 'masked all the same');
    // The levels a tool's first statement reads, as the search's: the project's switch, and under a key its own level and its app's.
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'PERSON', 'forbidden')`;
    const told = (reply: { readonly result: Result | null }) => reply.result?.presentation as { readonly degradedReason: string; readonly families: Record<string, unknown> } | undefined;
    const switched = told(await called(world, session, 'entity', { spaces: [SPACE], tag: NAME }, { consent: { mode: 'clear' } }));
    assert.deepEqual([switched?.families.PERSON, switched?.families.AMOUNT], [{ exit: 'forbidden', by: ['project'] }, { exit: 'on_request' }]);
    const key = await world.issueKey({ operations: ['search'], clearPolicy: 'forbidden' });
    const keyed = told(await called(world, key, 'entity', { spaces: [SPACE], tag: NAME }, { consent: { mode: 'clear' } }));
    assert.deepEqual([keyed?.degradedReason, keyed?.families.PERSON], ['POLICY_REQUIRES_MASKED', { exit: 'forbidden', by: ['project', 'key'] }]);
    assert.deepEqual((await called(world, key, 'entity', { spaces: [SPACE], tag: NAME })).result?.presentation, { requested: 'masked', effective: 'masked' }, 'asked masked');
});

// @lesson -- red with a tool's refusal answered its words alone at the opened door, or a plan's step's code lost on its way (toolRoute.ts;
// answer/private.ts, planTool): a document that is gone, a cursor cut short and a field the type has not come back alike, a sentence.
test('@lesson an opened tool refuses a call in its reply, 200, with its words, its code and its next step: a document, a type and a record the memory does not hold each its own code, a plan\'s step\'s among them; asked in clear the same, and no name written in clear in it', WAITS, async (t) => {
    const { world, session } = await withTheRows(t);
    const [gone, unheld] = [`doc_${'e'.repeat(32)}`, 'e'.repeat(32)];
    const cases: ReadonlyArray<readonly [keyof typeof TOOL_REFUSALS, OpenedToolName, Record<string, unknown>, RegExp]> = [
        ['document_not_found', 'read', { doc: gone, page: 1 }, /^"doc" names no document/],
        ['document_not_found', 'records', { type: 'agreement', where: { doc: gone, participant: NAME } }, /^"doc" names no document/],
        ['document_not_found', 'private', { steps: [{ op: 'sum', values: ['1', '2'] }, { op: 'count', rows: { doc: gone, value: 'Role' } }] }, /^step 2: "doc" names no document/],
        ['type_not_found', 'records', { type: 'no_type_of_the_catalog' }, /^"type" names no type of the catalog: its types are /],
        ['record_not_found', 'unit_history', { record: [SPACE, unheld] }, /^"record" names no record/],
        ['invalid_request', 'records', { type: 'agreement', where: { field: { no_such_field: NAME } } }, /^"field" names a field the type/],
        ['invalid_request', 'entity', { tag: 'Odile Brecknell' }, /^"tag" takes one tag of an identity/],
        ['invalid_request', 'record_search', { query: '' }, /^record_search takes "query"/],
        ['invalid_request', 'private', { steps: [{ op: 'sum', values: ['1'] }, { op: 'sum', values: [`[AMOUNT_${'0a'.repeat(8)}_1]`] }] }, /^step 2: .* holds a tag that stands in nothing this reader may read$/],
    ];
    for (const [code, tool, call, words] of cases) {
        for (const mode of ['masked', 'clear'] as const) {
            const { answer, result } = await called(world, session, tool, { spaces: [SPACE], ...call }, { consent: { mode } });
            const at = `${tool}, ${code}, ${mode}`;
            assert.deepEqual([answer.status, (answer.outcome as { readonly toolRefused?: unknown }).toolRefused], [200, true], `${at}: ${JSON.stringify(result ?? answer.body)}`);
            assert.deepEqual(result!.data, { error: result!.data.error, code, nextStep: TOOL_REFUSALS[code] }, at);
            assert.match(String(result!.data.error), words, at);
            assert.deepEqual(clearOf(result), [], `${at}: no name`);
        }
    }
});

test('@lesson a payload a tool does not read is refused by the masker, envelope_invalid, and a call of more texts in clear than it masks 413, none masked', WAITS, async (t) => {
    const { world, session } = await withTheRows(t);
    for (const [payload, path, position] of [[{ spaces: [SPACE], type: 'agreement', self: NAME }, '', 2], [{ spaces: [SPACE], where: {} }, '/type', undefined]] as const) {
        const odd = await called(world, session, 'records', payload);
        const issue = payloadIssue('records', position === undefined ? { path, code: 'payload_invalid' } : { path, code: 'unrecognized_keys', position });
        assert.deepEqual([odd.answer.status, odd.answer.body.code, odd.answer.body.issues, odd.answer.outcome], [400, 'envelope_invalid', [issue], { refusal: 'payload_invalid', place: path }], JSON.stringify(payload));
    }
    const many = Array.from({ length: TOOL_MOST_TEXTS + 1 }, (_, i) => `word ${i}`);
    const over = await called(world, session, 'records', { spaces: [SPACE], type: 'table_line', where: { contains_any: many } });
    assert.deepEqual([over.answer.status, over.answer.body.code], [413, 'content_too_long']);
    assert.equal((await called(world, session, 'records', { spaces: [SPACE], type: 'table_line', where: { contains_any: many.slice(1) } })).answer.status, 200, 'the control: the most');
});

/** A register whose values the detectors take as amounts: a table of lots, each lot's value a cell of its column. */
const REGISTER = ['The register of lots.', 'Lot | Buyer | Value', `Lot 1 | ${FIRM} | $100.00`, `Lot 2 | ${FIRM} | $900.00`].join('\n');

// @lesson -- red with the masker's refusal of an opened tool's call answered as a search's answer is (services/core/src/http/toolRoute.ts,
// answerFailure in place of readFailure): a defect of the core's reads as a model down, 503 answer_unavailable, a code no opened tool declares.
test('@lesson an opened tool\'s call whose computation the masker refuses as a defect of the core\'s -- the plan\'s continuation changed on its way -- is the tools\' route\'s own failure: 500 internal, the refusal on its line alone, never the search\'s 503 answer_unavailable; the continuation as minted computed (the control)', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, REGISTER)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const plan = { spaces: [SPACE], steps: [{ op: 'sum', rows: { value: ['Value'] } }] };
    // Its ciphertext's first character changed, six bits of data and never a padding's: the masker opens no plan under it.
    world.hooks.beforePlan = (request) => {
        const parts = request.continuation.split('.');
        parts[2] = `${parts[2]!.startsWith('A') ? 'B' : 'A'}${parts[2]!.slice(1)}`;
        return { ...request, continuation: parts.join('.') };
    };
    const plans = world.calls.plan;
    const { answer } = await called(world, session, 'private', plan);
    world.hooks.beforePlan = undefined;
    assert.deepEqual([answer.status, answer.body.code, answer.outcome], [500, 'internal', { maskerRefusal: 'capability_unauthentic' }], JSON.stringify(answer.body));
    assert.equal(world.calls.plan - plans, 1, 'the computation asked, once');
    assert.ok(!JSON.stringify(answer.body).includes('capability'), 'the check that refused it never named on the reply');
    const computed = await data(world, session, 'private', plan);
    assert.match(String((computed.steps as Array<{ result?: unknown }>)[0]?.result), /^\[RESULT_[0-9a-f]{16}_1\]$/, JSON.stringify(computed));
});

test('@lesson each opened tool\'s cost on the socket, the reader\'s view\'s summary kept: its statements and round trips, its maskings, one call of the masker', WAITS, async (t) => {
    const { world, session, lease } = await withTheRows(t);
    const relay = world.h.relay!;
    const counted = async (tool: OpenedToolName, payload: Record<string, unknown>) => {
        const before = relay.counts();
        world.h.log.clear();
        const calls = world.calls.tool;
        const { answer } = await called(world, session, tool, { spaces: [SPACE], ...payload });
        const after = relay.counts();
        return { status: answer.status, statements: statements(world).length, roundTrips: after.roundTrips - before.roundTrips, maskerCalls: world.calls.tool - calls, maskings: answer.outcome?.maskings };
    };
    // A first call of each opens the connections the pool keeps, and keeps the reader's view's summary; the ones after are counted on them.
    for (const tool of OPENED_TOOL_NAMES) {
        await counted(tool, tool === 'read' ? { doc: DOC, page: 1 } : tool === 'records' ? { type: 'agreement' } : tool === 'record_search' ? { query: NAME }
            : tool === 'private' ? { steps: [{ op: 'sum', values: ['1', '2'] }] } : tool === 'unit_history' ? { record: [SPACE, lease] } : { tag: NAME });
    }
    const cost = {
        recordsByType: await counted('records', { type: 'agreement' }),
        recordsByName: await counted('records', { type: 'agreement', where: { participant: NAME } }),
        lines: await counted('records', { type: 'table_line', where: { cell: { Party: NAME } } }),
        unknownType: await counted('records', { type: 'ilvana_torsk' }),
        unknownField: await counted('records', { type: 'agreement', where: { field: { ilvana_torsk: NAME } } }),
        unreadableSpace: await counted('records', { spaces: [SPACE, ABSENT], type: 'agreement' }),
        entity: await counted('entity', { tag: NAME }),
        entityPassages: await counted('entity', { tag: NAME, list: 'passages' }),
        read: await counted('read', { doc: DOC, page: 1 }),
        recordSearch: await counted('record_search', { query: NAME }),
        unitHistory: await counted('unit_history', { record: [SPACE, lease] }),
    };
    t.diagnostic(JSON.stringify(cost));
    // As each operation declares them (x-gb-round-trips): the facts' statement, then the tool's own.
    assert.deepEqual(cost, {
        recordsByType: { status: 200, statements: 3, roundTrips: 6, maskerCalls: 1, maskings: 0 },
        recordsByName: { status: 200, statements: 3, roundTrips: 6, maskerCalls: 1, maskings: 1 },
        lines: { status: 200, statements: 2, roundTrips: 4, maskerCalls: 1, maskings: 2 },
        unknownType: { status: 200, statements: 1, roundTrips: 2, maskerCalls: 1, maskings: 0 },
        unknownField: { status: 200, statements: 1, roundTrips: 2, maskerCalls: 1, maskings: 0 },
        unreadableSpace: { status: 403, statements: 1, roundTrips: 2, maskerCalls: 1, maskings: undefined },
        entity: { status: 200, statements: 6, roundTrips: 12, maskerCalls: 1, maskings: 1 },
        entityPassages: { status: 200, statements: 2, roundTrips: 4, maskerCalls: 1, maskings: 1 },
        read: { status: 200, statements: 4, roundTrips: 8, maskerCalls: 1, maskings: 0 },
        recordSearch: { status: 200, statements: 2, roundTrips: 4, maskerCalls: 1, maskings: 1 },
        unitHistory: { status: 200, statements: 2, roundTrips: 4, maskerCalls: 1, maskings: 0 },
    });
    // Where no summary is kept for the view, a call that may hold words in clear reads it, a statement more; read never does; a Space past the first, none more.
    const viewless = await world.signIn('TEST-second-reader');
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, 'TEST-second-reader');
    const fresh = async (tool: OpenedToolName, payload: Record<string, unknown>) => {
        world.h.log.clear();
        assert.equal((await called(world, viewless, tool, { spaces: [SPACE], ...payload })).answer.status, 200);
        return statements(world).length;
    };
    assert.deepEqual([await fresh('read', { doc: DOC, page: 1 }), await fresh('entity', { tag: NAME, list: 'passages' })], [4, 3]);
    await searchWorld(world.h.scratch).space(PROJECT, TWO);
    await searchWorld(world.h.scratch).member(PROJECT, TWO, SUBJECT);
    // The reader's view moved with the membership: its summary read once again, then kept.
    const twoSpaces = { spaces: [SPACE, TWO], tag: NAME, list: 'passages' };
    assert.deepEqual((await counted('entity', twoSpaces)).statements, 3, 'the first statement, the summary of the view that moved and the page');
    assert.deepEqual(await counted('entity', twoSpaces), { status: 200, statements: 2, roundTrips: 4, maskerCalls: 1, maskings: 1 });
});

// @lesson -- red with a member read as written whatever it holds (services/masker/src/envelope/payload.ts): it holds, through the route,
// that a name written where a document's id or a type's name belongs never reaches the core, and that a role's name is masked.
test('@lesson a name written in a role is masked, and one where a document\'s id or a type\'s name belongs is refused by the masker before the core runs anything; an identity written as a list or an object too; the controls run', WAITS, async (t) => {
    const { world, session, person } = await withTheRows(t);
    const seen = toolCalls(world);
    const role = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', where: { role: NAME } });
    assert.deepEqual([seen.at(-1)!.answer.call.where, role.total], [{ role: person }, 0], 'a role is words: masked, and no record holds her tag as a role');
    const ran = seen.length;
    for (const [what, tool, payload, path] of [
        ['a document of the filter', 'records', { type: 'agreement', where: { doc: NAME } }, '/where/doc'], ['a type', 'records', { type: NAME }, '/type'],
        ['the document read', 'read', { doc: NAME, page: 1 }, '/doc'], ['an identity as a list', 'entity', { tag: [NAME] }, '/tag'],
        ['a participant as an object', 'records', { type: 'agreement', where: { participant: { name: NAME } } }, '/where/participant'],
    ] as const) {
        const { answer } = await called(world, session, tool, { spaces: [SPACE], ...payload });
        assert.deepEqual([answer.status, answer.body.code, answer.body.issues, answer.outcome], [400, 'envelope_invalid', [payloadIssue(tool, { path, code: 'payload_invalid' })], { refusal: 'payload_invalid', place: path }], what);
    }
    assert.equal(seen.length, ran, 'the core ran none of them');
    for (const word of [NAME, ...NAME.split(' ')]) assert.deepEqual(await world.holding(word), [], word);
    // The controls: a document's id, a type of the catalog, a role's word, each run.
    assert.equal((await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', where: { doc: DOC, role: 'tenant' } })).total, 1);
    assert.equal((await data(world, session, 'read', { spaces: [SPACE], doc: DOC, page: 1 })).document, DOC);
});

// @lesson -- red with a call the masker marked run all the same (services/core/src/http/toolRoute.ts): it holds that a name the catalog does
// not hold -- a person's, in snake case -- never reaches the core nor Postgres, at each place a call names the catalog, and that the call is
// answered the tool's refusal from the first statement alone, naming the member and the catalog, never the name.
test('@lesson records naming a type, a field or a filter the catalog does not hold: the tool\'s refusal from the first statement alone, the member named and the catalog listed; no word of the name past the masker, nor in the core\'s rows and lines', WAITS, async (t) => {
    const { world, session } = await withTheRows(t);
    await searchWorld(world.h.scratch).space(PROJECT, TWO);
    await searchWorld(world.h.scratch).member(PROJECT, TWO, SUBJECT);
    const seen = toolCalls(world);
    const snake = 'ilvana_torsk';
    await data(world, session, 'records', { spaces: [SPACE], type: 'agreement' });
    for (const [what, payload, member, said] of [
        ['a type', { type: snake, where: { participant: NAME } }, 'type', /^"type" names no type of the catalog: its types are .*"agreement".*"table_line"$/],
        ['a field of "field"', { type: 'agreement', where: { field: { [snake]: NAME } } }, 'where.field', /^"field" names a field the type "type" names does not have: its fields are .*"terms"/],
        ['a field of "contains"', { type: 'agreement', where: { contains: { [snake]: NAME } } }, 'where.contains', /^"contains" names a field the type "type" names does not have/],
        ['a filter of a type', { type: 'agreement', where: { [snake]: NAME } }, 'where', /^"where" names a filter a read of the type "type" names does not take/],
        ['a filter of the lines', { type: 'table_line', where: { [snake]: NAME } }, 'where', /^"where" names a filter a read of table lines does not take/],
        ['a type, two Spaces named', { type: snake }, 'type', /^"type" names no type of the catalog/],
    ] as const) {
        world.h.log.clear();
        const spaces = what === 'a type, two Spaces named' ? [SPACE, TWO] : [SPACE];
        const { answer, result } = await called(world, session, 'records', { spaces, ...payload });
        assert.equal(answer.status, 200, `${what}: ${JSON.stringify(answer.body)}`);
        assert.match(String(result!.data.error), said, what);
        assert.deepEqual([statements(world).length, seen.at(-1)!.answer.unknown, world.answers.at(-1)?.outcome?.toolRefused], [1, [member], true], what);
        assert.ok(!JSON.stringify([result, seen.at(-1)!.answer]).toLowerCase().includes('ilvana'), `${what}: no word of the name in the reply or the masker's answer`);
    }
    for (const word of [snake, NAME, ...NAME.split(' ')]) assert.deepEqual(await world.holding(word), [], word);
    // A day that does not exist, which the masker holds to the shape of one alone, refused by the core by its key and place, never as written.
    const day = await called(world, session, 'records', { spaces: [SPACE], type: 'agreement', where: { event_in: ['2023-12-01', '2023-11-31'] } });
    assert.deepEqual([day.answer.status, day.result!.data.error], [200, '"event_in"\'s day at place 1, from 0, is no day of the calendar']);
    // The control: the catalog's names run the tool, a field's value masked.
    const ran = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement', where: { field: { object: 'the depot' } } });
    assert.deepEqual([ran.total, seen.at(-1)!.answer.unknown], [1, []]);
});

// @lesson -- red with the catalog's names kept under the vocabulary's catalog generation (services/core/src/http/toolRoute.ts): it holds
// that a type an erasure renames is unknown at the next call, the catalog read again, though no generation of the vocabulary's moved.
test('@lesson a type renamed as an erasure renames one is unknown at the next call, marked by the masker and refused from the first statement; its new name runs', WAITS, async (t) => {
    const { world, session } = await withTheRows(t);
    const seen = toolCalls(world);
    const before = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement' });
    assert.deepEqual([before.returned, before.complete], [RECORDS_PAGE, false]);
    await world.h.scratch.sql.begin(async (q) => {
        await q`UPDATE core.record_types SET type_name = 'redacted_1' WHERE project_id = ${PROJECT} AND type_name = 'agreement'`;
        await q`UPDATE core.memories SET memory_type = 'redacted_1' WHERE project_id = ${PROJECT} AND memory_type = 'agreement'`;
    });
    world.h.log.clear();
    const gone = await data(world, session, 'records', { spaces: [SPACE], type: 'agreement' });
    assert.match(String(gone.error), /^"type" names no type of the catalog: its types are .*"redacted_1"/);
    assert.deepEqual([seen.at(-1)!.answer.unknown, statements(world).length], [['type'], 1], 'marked by the masker, answered from the first statement');
    // Under its new name the type keeps its id, and a cursor its place: the next page is the one the old name's left.
    const renamed = await data(world, session, 'records', { spaces: [SPACE], type: 'redacted_1', cursor: before.next_cursor });
    assert.deepEqual([(renamed.rows as unknown[]).length, renamed.complete], [1, true]);
});

test('the numbers the opened tools publish are the tools\' own, and the forms the masker holds a call to are the stores\' own', () => {
    const published = (tool: OpenedToolName) => `${OPENED_TOOLS[tool].summary} ${OPENED_TOOLS[tool].description}`;
    assert.ok(published('record_search').includes(`the best ${RECORD_SEARCH_BEST} only`), published('record_search'));
    assert.ok(published('records').includes(`${RECORDS_PAGE} units or ${LINES_PAGE} lines a page at most, a reply ${REPLY_CHARACTERS.toLocaleString('en')} characters`));
    assert.ok(published('entity').includes(`${RECORDS_PAGE} records, ${PASSAGES_PAGE} passages or ${RECORDS_PAGE} candidates`));
    assert.ok(published('unit_history').includes(`${RECORDS_PAGE} statements a page at most, a reply ${REPLY_CHARACTERS.toLocaleString('en')} characters`), published('unit_history'));
    assert.ok(published('private').includes(`${PLAN_MOST_STEPS} steps at most, ${COMPUTE_MOST_VALUES.toLocaleString('en')} rows or operands a step`), published('private'));
    const ddl = readFileSync(new URL('../../services/core/db/ddl.sql', import.meta.url), 'utf8');
    for (const [form, held] of [[DOCUMENT_ID, 'document_id ~'], [TYPE_NAME, 'type_name ~'], [FIELD_NAME, "(field -> 'name') #>> '{}') ~"]] as const) {
        assert.ok(ddl.includes(`${held} '${form.source}'`), `${form.source}, the stores' CHECK`);
    }
});

/** The records a reply's units name, [Space, record] each: those stating their fronts' values or their occurrences, in the rows' order. */
function unitRecords(reply: Record<string, unknown>): unknown[] {
    const rows = reply.rows as Array<{ front: Record<string, Array<{ said_by: Array<{ id: unknown }> }>>; occurrence?: { said_by: Array<{ id: unknown }> } }>;
    const ids = rows.flatMap((row) => [...Object.values(row.front).flat().flatMap((v) => v.said_by.map((x) => x.id)), ...(row.occurrence?.said_by ?? []).map((x) => x.id)]);
    return [...new Map(ids.map((id) => [JSON.stringify(id), id])).values()];
}

// @lesson -- red with a tool's class read in a statement of its own (storeReads.ts, askedClass), or the generation read again by it.
test('@lesson each opened tool that reads a tag\'s class costs on the socket what it costs at no generation: its class read in the statement it has, no statement and no round trip more', WAITS, async (t) => {
    const { world, session, person, firm } = await withTheRows(t);
    const [root, member] = [person, firm].sort((a, b) => (idIn(a) < idIn(b) ? -1 : 1));
    await publishedOver(world, PROJECT, [person, firm], [{ id: idIn(member!), root: idIn(root!) }]);
    const relay = world.h.relay!;
    const counted = async (tool: OpenedToolName, payload: Record<string, unknown>) => {
        const before = relay.counts();
        world.h.log.clear();
        const { answer } = await called(world, session, tool, { spaces: [SPACE], ...payload });
        const sent = statements(world);
        return { status: answer.status, statements: sent.length, roundTrips: relay.counts().roundTrips - before.roundTrips, classes: sent.filter((text) => /asked_class/.test(text)).length };
    };
    for (const payload of [{ type: 'agreement', where: { participant: person } }]) await counted('records', payload);
    await counted('entity', { tag: person });
    const cost = {
        recordsByName: await counted('records', { type: 'agreement', where: { participant: person } }),
        entity: await counted('entity', { tag: person }),
        entityPassages: await counted('entity', { tag: person, list: 'passages' }),
        entityRecords: await counted('entity', { tag: person, list: 'records' }),
    };
    t.diagnostic(JSON.stringify(cost));
    // The counts of the lesson above, at no generation; the class read in each statement that names the tag.
    assert.deepEqual(cost, {
        recordsByName: { status: 200, statements: 3, roundTrips: 6, classes: 1 },
        entity: { status: 200, statements: 6, roundTrips: 12, classes: 5 },
        entityPassages: { status: 200, statements: 2, roundTrips: 4, classes: 1 },
        entityRecords: { status: 200, statements: 2, roundTrips: 4, classes: 1 },
    });
});

/** A key the masker writes for a word of a name, of an invented word. */
const lookupKey = (word: string) => `ml1_${createHash('sha256').update(word).digest('hex')}`;

// @lesson -- red with what a class brings read past the statements the tag's own reads make: a person's names or forms a step on in a
// statement of their own (storeReads.ts, readNamePairs, readWrittenAsOne), or a record's participants, roles, unit or document read
// after its page (readCountedRecords, besideOf).
test('@lesson a tag with no row of its own, whose class brings a row of each kind the tools read, costs each request on the socket what it costs alone at no generation', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await catalogOf(world, PROJECT);
    const session = await world.signIn();
    const [alone, member, sharer, form] = ['a1', 'b2', 'c3', 'd4'].map((b) => `[PERSON_${b.repeat(8)}]`) as [string, string, string, string];
    // Her class's other identity brings names under a key another person's surname shares, a form and a form a step on, records of two
    // participants that state one unit in two documents, and a document whose table no record holds.
    const surname = lookupKey('invented-surname');
    const lease = { type: 'agreement', statement: `${member} leased the depot.`, fields: { parties: [member], object: 'the depot' },
        participants: [[member, 'tenant'], [sharer, 'witness']] as const, unit: { object: 'the depot' } };
    await documentOf(world, PROJECT, {
        id: DOC, space: SPACE, owner: 'owner', records: [lease], forms: [[member, 'Bk'], [member, form], [form, 'Dw']],
        passages: [{ page: 1, text: `${member} signed; ${sharer} witnessed.`, lookup: [{ key: surname, anchor: member, component: 'surname' },
            { key: surname, anchor: sharer, component: 'surname' }] }, { page: 2, table: [['Party', 'Role'], [member, 'tenant']] }],
    });
    const again = `doc_${'3'.repeat(32)}`;
    await documentOf(world, PROJECT, { id: again, space: SPACE, owner: 'owner', records: [{ ...lease, statement: `${member} leased the depot again.` }],
        passages: [{ page: 1, text: `${member} leased the depot again.` }] });
    const relay = world.h.relay!;
    const asked: ReadonlyArray<readonly [string, OpenedToolName, Record<string, unknown>]> = [
        ['entity', 'entity', { tag: alone }], ['entity, its records', 'entity', { tag: alone, list: 'records' }],
        ['entity, its passages', 'entity', { tag: alone, list: 'passages' }], ['entity, its candidates', 'entity', { tag: alone, list: 'candidates' }],
        ['records of a participant', 'records', { type: 'agreement', where: { participant: alone } }],
        ['records that name it', 'records', { type: 'agreement', where: { mentions: alone } }],
    ];
    const requests = async () => {
        const out: Record<string, { cost: Record<string, unknown>; data: Record<string, unknown> }> = {};
        for (const [what, tool, payload] of asked) {
            const before = relay.counts();
            world.h.log.clear();
            const { answer, result } = await called(world, session, tool, { spaces: [SPACE], ...payload });
            out[what] = { cost: { status: answer.status, statements: statements(world).length, roundTrips: relay.counts().roundTrips - before.roundTrips }, data: result!.data };
        }
        return out;
    };
    // A first call of each opens the connections the pool keeps and keeps the reader's view's summary; the ones after are counted on them.
    await requests();
    const none = await requests();
    await publishedOver(world, PROJECT, [alone, member], [{ id: idIn(member), root: idIn(alone) }]);
    const linked = await requests();
    t.diagnostic(JSON.stringify(Object.fromEntries(asked.map(([what]) => [what, [none[what]!.cost, linked[what]!.cost]]))));
    // The fixture: alone she has nothing; her class brings a row of each kind each request reads.
    const summary = linked.entity!.data;
    assert.deepEqual([none.entity!.data.found, summary.found, (summary.likely_same_entity as Array<{ tag: string }>).map((c) => c.tag),
        (summary.written_as_one_with as Array<{ tag?: string; word?: string }>).map((f) => f.tag ?? f.word), summary.roles], [false, true, [sharer], ['Bk', 'Dw', form],
        [{ role: 'tenant', records: 2 }]], 'her summary: her class\'s places, a candidate under its key, its forms and a form a step on, its roles');
    assert.deepEqual([(none['entity, its records']!.data.records as unknown[]).length, (linked['entity, its records']!.data.records as Array<{ roles: string[] }>).map((r) => r.roles)],
        [0, [['tenant'], ['tenant']]], 'her records, each with the role her class holds in it');
    const [lone, leased] = [none['records of a participant']!.data, linked['records of a participant']!.data] as Array<{ rows: Array<Record<string, unknown>> } & Record<string, unknown>>;
    assert.deepEqual([lone!.rows.length, leased!.rows.map((r) => unitRecords({ rows: [r] }).length),
        (leased!.table_lines_no_record_holds as Array<{ document: string }>).map((d) => d.document)], [0, [2], [DOC]],
        'her class\'s records: one unit its two records state, and the document whose table they leave');
    assert.deepEqual([linked['entity, its passages']!.data.total, (linked['entity, its candidates']!.data.candidates as Array<{ tag: string }>).map((c) => c.tag)], [3, [sharer]]);
    // Each request costs what it costs at no generation, where she has nothing to read: no statement and no round trip more.
    for (const [what] of asked) assert.deepEqual(linked[what]!.cost, none[what]!.cost, what);
    assert.deepEqual(Object.fromEntries(asked.map(([what]) => [what, none[what]!.cost])), {
        entity: { status: 200, statements: 6, roundTrips: 12 }, 'entity, its records': { status: 200, statements: 2, roundTrips: 4 },
        'entity, its passages': { status: 200, statements: 2, roundTrips: 4 }, 'entity, its candidates': { status: 200, statements: 2, roundTrips: 4 },
        'records of a participant': { status: 200, statements: 3, roundTrips: 6 }, 'records that name it': { status: 200, statements: 3, roundTrips: 6 },
    });
});

// @lesson -- red with a tool handed the project's newest generation in place of the one its request's first statement read (toolRoute.ts).
test('@lesson an opened tool reads the class at the generation its request\'s first statement read: a publication between that statement and its own is the next request\'s', WAITS, async (t) => {
    const { world, session, person } = await withTheRows(t);
    const other = `[PERSON_${'5e'.repeat(8)}]`;
    await documentOf(world, PROJECT, { id: `doc_${'2'.repeat(32)}`, space: SPACE, owner: 'owner', records: [], passages: [{ page: 1, text: `${other} kept the ledger of the depot.` }] });
    const [root, member] = [person, other].sort((a, b) => (idIn(a) < idIn(b) ? -1 : 1));
    await publishedOver(world, PROJECT, [person, other], [{ id: idIn(member!), root: idIn(root!) }]);
    let between: (() => Promise<unknown>) | null = () => publishedOver(world, PROJECT, [], []);
    world.hooks.onTool = async () => { const publish = between; between = null; await publish?.(); };
    const asked = { spaces: [SPACE], tag: person, list: 'passages' };
    const first = await data(world, session, 'entity', asked);
    assert.equal(between, null, 'the fixture: a publication between the first statement and the tool\'s');
    assert.equal(first.total, PASSAGES_PAGE + 2, 'the class of the generation the request read: her passages, and its other identity\'s');
    assert.equal((await data(world, session, 'entity', asked)).total, PASSAGES_PAGE + 1, 'the next request, at the newest: hers alone');
});
