// The routes of a project's declared types through the whole binding over a live Postgres (typeRoutes.ts): what each caller is answered and
// what is written -- a new type, a compatible version and an incompatible one, an `auto` type adopted under its id, the common order given
// once and kept, a base type and a taken name refused, the masker's verdict on the type's texts --, a version's state set, who fills a type
// chosen, kept by a next version, changed either way and never dropped in silence, and the catalog's list with each version's creator by its
// class; what each costs on the server's log and the relay. A typed write's admission of
// a closed or unknown version is the sealed ingest's (tools/sealed/typedWrites.test.ts). Needs a server: DATABASE_URL, as every route suite.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { NUMBER_LEAST, NUMBER_MOST, TYPE_READINGS_MOST, type TypeMaskRequest, type TypeReading } from '../../../../packages/masker-wire/src/index.ts';
import { TypePage, TypeVersion, wordsHeld } from '../../../../packages/surface/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { MaskerRefused } from '../masker/channel.ts';
import { declareVersion, readDeclaration, setTypeState, setTypeWriters } from '../repositories/typeDeclarations.ts';
import { erasePerson } from '../repositories/storeErasure.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { WAITS, lockWaits, reachedBy } from '../repositories/testing/stageWorld.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { REDACTED_PLACEHOLDER } from '../schema/columns.ts';
import { maskerWith, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const [S1, S2] = [spaceIdOf('types-s1'), spaceIdOf('types-s2')];
/** The masker's type calls, in their order: what each was asked. */
const masked: TypeMaskRequest[] = [];
/** A word the masker's double reads as a name kept in clear: a text that holds it comes back with a key, as a person's name would. */
const NAME = 'Odalys';
const KEY = `ek1_${'a'.repeat(64)}`;
/** A card's number, which the double masks as the masker's card reading would: a value, and none after a sign or a digit. */
const CARD = 4111111111111111;
const CARD_READ = new RegExp(`(?<![\\d+-])${CARD}`, 'gu');
/** A common word the double reads as an organization's name, as a model may: in a text, and in a field's name. */
const WORD = 'helpdesk';
/** A refusal the double answers the next type call with, once; none, it masks. */
let refusing: ConstructorParameters<typeof MaskerRefused>[0] | null = null;
/** What another administrator does while the double reads the next type, once; nothing unless a lesson says. */
let meanwhile: (() => Promise<unknown>) | null = null;

before(async () => {
    h = await startHarness({
        relay: {},
        masker: maskerWith({
            typeMask: async (asked) => {
                masked.push(asked);
                const [refusal, other] = [refusing, meanwhile];
                [refusing, meanwhile] = [null, null];
                await other?.();
                if (refusal !== null) throw new MaskerRefused(refusal);
                return {
                    derived: asked.derived.map((d) => ('text' in d
                        ? { masked: d.text.replaceAll(CARD_READ, '[CARD_*1111]').replaceAll(WORD, '[ORGANIZATION_0123456789abcdef]'), erasureKeys: d.text.includes(NAME) ? [KEY] : [], pieceKeys: [], vocabulary: { entries: [], ids: [] }, keptEntries: [] }
                        : {
                            identifiers: d.identifiers.map((name) => ({ holdsMasked: name.includes(WORD), holdsClear: name.toLowerCase().includes(NAME.toLowerCase()) })), erasureKeys: [], pieceKeys: [],
                            vocabulary: { entries: [], ids: [] }, keptEntries: [],
                        })),
                    read: asked.derived.flatMap((d, at): TypeReading[] => ('text' in d
                        ? [...d.text.matchAll(new RegExp(`${CARD_READ.source}|${WORD}`, 'gu'))].map((found) => ({ at, as: found[0] === WORD ? 'ORGANIZATION' : 'CARD', start: found.index, end: found.index + found[0].length }))
                        : d.identifiers.flatMap((name, item) => (name.includes(WORD) ? [{ at, as: 'ORGANIZATION', item }] : [])))).slice(0, TYPE_READINGS_MOST),
                };
            },
        }),
    });
    keys = apiKeyWorld(h.scratch);
});
after(async () => { await h?.close(); });

let worlds = 0;

/** A project of its own: its owner, an administrator, a member of one Space, a stranger. */
async function typesWorld() {
    const n = ++worlds;
    const w = { projectId: projectIdOf(`types-${n}`), owner: `t-owner-${n}`, admin: `t-admin-${n}`, member: `t-member-${n}`, stranger: `t-stranger-${n}` };
    await rows(h).project(w.projectId, w.owner);
    for (const space of [S1, S2]) await rows(h).space(w.projectId, space);
    await keys.admin(w.projectId, w.admin, w.owner);
    await rows(h).member(w.projectId, S1, w.member);
    await rows(h).user(w.stranger);
    return w;
}

const admin = async (subject: string) => (await h.signIn(subject, { use: 'admin' })).bearer;
const data = async (subject: string) => (await h.signIn(subject)).bearer;
const answerOf = (reply: Reply) => [reply.status, (reply.body as { code?: string } | null)?.code ?? null];
const auth = (bearer: string) => ({ authorization: `Bearer ${bearer}` });

/** A survey's item, as the handoff's administrator declares it: its berth its key, a state its succession, the common order given. */
const SURVEY = {
    name: 'survey_item',
    description: 'An item of a survey: what was surveyed, whether it is still open, and what was found.',
    fields: [
        { name: 'berth', type: 'string', description: 'The berth surveyed.', required: true },
        { name: 'status', type: 'string', description: 'open or closed.', required: true },
        { name: 'finding', type: 'string', description: 'What the survey found.', required: false },
    ],
    unitKey: ['berth'], subject: [['berth']], succession: 'state', commonOrder: true,
} as const;

const declare = (projectId: string, bearer: string, body: unknown) => h.request('POST', `/v1/projects/${projectId}/types`, { headers: auth(bearer), body });
const setState = (projectId: string, bearer: string, typeId: string, body: unknown) => h.request('POST', `/v1/projects/${projectId}/types/${typeId}/state`, { headers: auth(bearer), body });
const list = (projectId: string, bearer: string, query = '') => h.request('GET', `/v1/projects/${projectId}/types${query}`, { headers: auth(bearer) });

/** The project's versions of a type, each as its row holds it, and the audit lines of its catalog. */
async function catalog(projectId: string, name: string) {
    const versions = await h.scratch.sql<Array<{ type_id: string; version: number; origin: string; state: string; common_order: boolean; fields: unknown }>>`
        SELECT type_id, version, origin, state, common_order, fields FROM core.record_types WHERE project_id = ${projectId} AND type_name = ${name} ORDER BY version`;
    const audit = await h.scratch.sql<Array<{ action: string; target_doc_path: string }>>`SELECT action, target_doc_path FROM core.audit_logs
        WHERE project_id = ${projectId} AND target_collection = 'record_types' ORDER BY occurred_at, action`;
    return { versions, audit: audit.map((a) => `${a.action} ${a.target_doc_path}`) };
}

test('a type declared: 201 and its version, open, of origin declared, its common order given; asked again the same, 200 and nothing written', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const first = await declare(w.projectId, bearer, SURVEY);
    assert.deepEqual(answerOf(first), [201, null]);
    const version = TypeVersion.parse(first.body);
    assert.deepEqual([version.name, version.version, version.origin, version.state, version.creator, version.commonOrder], ['survey_item', 1, 'declared', 'open', 'administrator', true]);
    const again = await declare(w.projectId, bearer, SURVEY);
    assert.deepEqual(answerOf(again), [200, null], 'the newest version is this declaration already');
    assert.equal((again.body as { typeId: string }).typeId, version.typeId);
    const held = await catalog(w.projectId, 'survey_item');
    assert.deepEqual(held.versions.map((v) => [v.version, v.origin, v.state, v.common_order]), [[1, 'declared', 'open', true]]);
    assert.deepEqual(held.audit, [`type_declared record_types:${version.typeId}:1`], 'one audit line, the write\'s');
});

// @lesson -- red with a declaration's masking under no profile, or another than its project's (typeDeclarations.ts, readDeclaration;
// typeRoutes.ts): a type's texts masked under every category whatever its administrators switched off.
test('@lesson a type\'s texts are masked under the project\'s masking profile its declaration read', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    await h.scratch.sql`UPDATE core.projects SET masking_off = ARRAY['amount']::text[], masking_version = 3 WHERE project_id = ${w.projectId}`;
    const before = masked.length;
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, SURVEY)), [201, null]);
    assert.deepEqual(masked.slice(before).map((asked) => asked.profile), [{ version: 3, off: ['amount'] }]);
});

test('a version compatible: the newest fields as they are and an optional field with its default, 201 under the same id; anything else 409 incompatible_version', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.owner);
    const { typeId } = TypeVersion.parse((await declare(w.projectId, bearer, SURVEY)).body);
    const { name: _name, ...contract } = SURVEY;
    const added = { name: 'surveyor', type: 'string', description: 'Who surveyed it.', required: false, default: 'unassigned' };
    const second = await declare(w.projectId, bearer, { ...contract, typeId, fields: [...SURVEY.fields, added] });
    assert.deepEqual(answerOf(second), [201, null]);
    assert.deepEqual([(second.body as { typeId: string }).typeId, (second.body as { version: number }).version], [typeId, 2]);
    const refusals = {
        'a required field added': { ...contract, typeId, fields: [...SURVEY.fields, added, { ...added, name: 'depth', required: true, default: undefined }] },
        'a required field added with a default': { ...contract, typeId, fields: [...SURVEY.fields, added, { ...added, name: 'depth', required: true, default: 'shallow' }] },
        'an optional field with no default': { ...contract, typeId, fields: [...SURVEY.fields, added, { name: 'depth', type: 'number', description: 'Its depth.', required: false }] },
        'a field dropped': { ...contract, typeId, fields: [SURVEY.fields[0], SURVEY.fields[1], added] },
        'a field changed': { ...contract, typeId, fields: [SURVEY.fields[0], { ...SURVEY.fields[1], required: false }, SURVEY.fields[2], added] },
        'its key changed': { ...contract, typeId, fields: [...SURVEY.fields, added], unitKey: ['berth', 'status'], subject: [['berth', 'status']] },
        'its description changed': { ...contract, typeId, fields: [...SURVEY.fields, added], description: 'Another item.' },
        'its succession changed': { ...contract, typeId, fields: [...SURVEY.fields, added], succession: 'each', unitKey: [], subject: [] },
        'its common order taken back': { ...contract, typeId, fields: [...SURVEY.fields, added], commonOrder: false },
    };
    for (const [what, body] of Object.entries(refusals)) {
        assert.deepEqual(answerOf(await declare(w.projectId, bearer, JSON.parse(JSON.stringify(body)))), [409, 'incompatible_version'], what);
    }
    assert.deepEqual((await catalog(w.projectId, 'survey_item')).versions.map((v) => v.version), [1, 2], 'nothing written by a refusal');
});

test("a type a write created, adopted by its next version under its id: declared, its common order the adoption's; a base type takes no version", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const [{ id }] = await h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession,
        subject, created_by_kind, created_by, created_by_document, created_by_class)
        VALUES (${w.projectId}, ${'berth_quote'}, 1, 'auto', 'A quote for a berth.', ${h.scratch.sql.json([{ name: 'berth', type: 'string', description: 'The berth.', required: true }])},
            '["berth"]', 'state', '[["berth"]]', 'app', ${'app_' + 'b'.repeat(24)}, ${'doc_' + 'c'.repeat(32)}, ${'app_' + 'b'.repeat(24)}) RETURNING type_id AS id`;
    const adopted = await declare(w.projectId, bearer, {
        typeId: id, description: 'A quote for a berth.', fields: [{ name: 'berth', type: 'string', description: 'The berth.', required: true }],
        unitKey: ['berth'], subject: [['berth']], succession: 'state', commonOrder: true,
    });
    assert.deepEqual(answerOf(adopted), [201, null]);
    assert.deepEqual([(adopted.body as { typeId: string }).typeId, (adopted.body as { version: number }).version, (adopted.body as { origin: string }).origin,
        (adopted.body as { commonOrder: boolean }).commonOrder], [id, 2, 'declared', true]);
    // A new type under the adopted name: the catalog holds it.
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, name: 'berth_quote' })), [409, 'type_name_taken']);
    await h.scratch.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
        VALUES (${w.projectId}, 'event', 1, 'standard', 'An event.', ${h.scratch.sql.json([{ name: 'name', type: 'string', description: 'Its name.', required: true }])}, '[]', 'each', '[]')`;
    const [{ base }] = await h.scratch.sql<Array<{ base: string }>>`SELECT type_id AS base FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'event'`;
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, {
        typeId: base, description: 'An event.', fields: [{ name: 'name', type: 'string', description: 'Its name.', required: true }], unitKey: [], subject: [], succession: 'each',
    })), [409, 'type_not_declarable']);
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, name: 'event' })), [409, 'type_name_taken'], "a base type's name");
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, name: undefined, typeId: `typ_${'0'.repeat(24)}` })), [404, 'type_not_found']);
});

// @lesson -- red with a base type's name refused off what the catalog stores so far (typeRoutes.ts, BASE_NAMES): both forms refused whatever the
// catalog holds -- a declaration under one of its names before a project's first third stage writes the base vocabulary, 201 in the base type's
// place, and a version of a type stored under one.
test("@lesson a base type's name is refused whenever it is declared, before any document's third stage too: by its name 409 type_name_taken, a version of a type stored under one 409 type_not_declarable; nothing written", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const stored = async () => (await h.scratch.sql<Array<{ name: string; version: number }>>`SELECT type_name AS name, version FROM core.record_types
        WHERE project_id = ${w.projectId} ORDER BY type_name, version`).map((t) => `${t.name} ${t.version}`);
    assert.deepEqual(await stored(), [], 'the control: no third stage has written the base vocabulary');
    assert.equal(BASE_VOCABULARY.length, 10, 'the control: the base vocabulary\'s ten types');
    for (const { typeName } of BASE_VOCABULARY) assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, name: typeName })), [409, 'type_name_taken'], typeName);
    // A type a catalog stores as declared under a base type's name stays as it is stored: no version more of it.
    const fields = [{ name: 'item', type: 'string', description: 'What was found.', required: true }];
    const [{ id }] = await h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
        VALUES (${w.projectId}, 'finding', 1, 'declared', 'What a survey found.', ${h.scratch.sql.json(fields)}, '["item"]', 'state', '[["item"]]') RETURNING type_id AS id`;
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, {
        typeId: id, description: 'What a survey found.', fields: [...fields, { name: 'note', type: 'string', description: 'A note.', required: false, default: 'none' }],
        unitKey: ['item'], subject: [['item']], succession: 'state',
    })), [409, 'type_not_declarable']);
    assert.deepEqual(await stored(), ['finding 1'], 'nothing written');
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY })), [201, null], 'the control: another name declared');
});

// @lesson -- red with a type of the base vocabulary refused by its name alone (typeRoutes.ts, declareType's newest origin): a person's erasure
// rewrites its name to one no base type holds, and a version declared under its id is written, 201.
test("@lesson a type of the base vocabulary whose name a person's erasure rewrote takes no version by its id: 409 type_not_declarable, nothing written", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const base = BASE_VOCABULARY.find((t) => t.typeName === 'finding')!;
    const json = (value: unknown) => h.scratch.sql.json(value as never);
    await h.scratch.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, standard, description, fields, unit_key, personal_values, period, succession,
        subject, reference) VALUES (${w.projectId}, ${base.typeName}, 1, 'standard', ${base.standard ?? null}, ${base.description}, ${json(base.fields)}, ${json(base.unitKey)},
        ${json(base.personalValues)}, ${base.period === null ? null : json(base.period)}, ${base.succession}, ${json(base.subject)}, ${base.reference ?? null})`;
    await erasePerson(h.scratch.db, { projectId: w.projectId, tags: [], erasureKeys: [KEY], pieceKeys: [] },
        async (texts) => texts.map(({ text }) => ({ text: text === base.typeName ? '[REDACTED]' : text, entries: [], pieceKeys: [] })));
    type Field = { readonly name: string; readonly type: string; readonly description: string; readonly required: boolean };
    const versions = async () => [...await h.scratch.sql<Array<{ id: string; name: string; version: number; origin: string; fields: Field[] }>>`SELECT type_id AS id,
        type_name AS name, version, origin, fields FROM core.record_types WHERE project_id = ${w.projectId} ORDER BY version`];
    const [renamed] = await versions();
    assert.deepEqual([renamed?.name === base.typeName, renamed?.origin, BASE_VOCABULARY.some((t) => t.typeName === renamed?.name)], [false, 'standard', false],
        'the control: its name rewritten to one no base type holds, its origin the base vocabulary\'s');
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, {
        typeId: renamed!.id, description: base.description, ...(base.standard === null ? {} : { standard: base.standard }),
        fields: [...renamed!.fields, { name: 'room', type: 'string', description: 'The room.', required: false, default: 'unknown' }],
        unitKey: base.unitKey, subject: base.subject, succession: base.succession,
    })), [409, 'type_not_declarable']);
    assert.deepEqual((await versions()).map((v) => [v.version, v.origin]), [[1, 'standard']], 'nothing written');
});

// @lesson -- red with an adoption taken as asked again where the write's contract is the declaration's (typeRoutes.ts, versionStanding's
// 'same' of a declared newest alone): no version is written, and typed writes to the type stay type_not_declared.
test("@lesson a type a write created, adopted with its contract as it is and no common order: a version of its own all the same, 201 and declared", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const fields = [{ name: 'berth', type: 'string', description: 'The berth.', required: true }];
    const [{ id }] = await h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession,
        subject, created_by_kind, created_by, created_by_document, created_by_class)
        VALUES (${w.projectId}, ${'berth_note'}, 1, 'auto', 'A note of a berth.', ${h.scratch.sql.json(fields)}, '["berth"]', 'state', '[["berth"]]', 'app',
            ${'app_' + 'b'.repeat(24)}, ${'doc_' + 'c'.repeat(32)}, ${'app_' + 'b'.repeat(24)}) RETURNING type_id AS id`;
    const adopted = await declare(w.projectId, bearer, { typeId: id, description: 'A note of a berth.', fields, unitKey: ['berth'], subject: [['berth']], succession: 'state' });
    const body = adopted.body as { typeId: string; version: number; origin: string; commonOrder: boolean };
    assert.deepEqual([...answerOf(adopted), body.typeId, body.version, body.origin, body.commonOrder], [201, null, id, 2, 'declared', false]);
    assert.deepEqual((await catalog(w.projectId, 'berth_note')).versions.map((v) => [v.version, v.origin]), [[1, 'auto'], [2, 'declared']]);
});

test("the type's texts masked: a name kept in clear in a description, a default or a field's name is 422 type_holds_data, its paths named and no value; nothing written", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    masked.length = 0;
    const named = await declare(w.projectId, bearer, { ...SURVEY, fields: [...SURVEY.fields, { name: 'owner', type: 'string', description: `Who owns it, ${NAME} Venn.`, required: false, default: 'x' }] });
    assert.deepEqual(answerOf(named), [422, 'type_holds_data']);
    assert.deepEqual((named.body as { issues: unknown }).issues, [{ path: '/fields/3/description', code: 'description_clear' }]);
    assert.ok(!JSON.stringify(named.body).includes(NAME), 'no value in the refusal');
    const inDefault = await declare(w.projectId, bearer, { ...SURVEY, fields: [...SURVEY.fields, { name: 'owner', type: 'string', description: 'Who owns it.', required: false, default: NAME }] });
    assert.deepEqual((inDefault.body as { issues: unknown }).issues, [{ path: '/fields/3/default', code: 'description_clear' }]);
    const inName = await declare(w.projectId, bearer, { ...SURVEY, name: `${NAME.toLowerCase()}_item` });
    assert.deepEqual((inName.body as { issues: unknown }).issues, [{ path: '/name', code: 'identifier_clear' }]);
    assert.deepEqual(masked.map((m) => m.derived.length), [7, 7, 5], "each its names' list, its description, its fields' descriptions and its defaults' texts");
    assert.deepEqual(masked[0]!.derived[0], { identifiers: ['survey_item', 'berth', 'status', 'finding', 'owner'] });
    assert.equal((await catalog(w.projectId, 'survey_item')).versions.length, 0);
});

// @lesson -- red with a number's default left out of the type's masking, or masked with its sign, which no card reading takes (typeRoutes.ts,
// declareType's defaults): a card's number declared as a number field's default stood in clear in the catalog, which every member's list reads.
test("@lesson a number field's default masked as its digits, its sign aside: a card's number is 422 type_holds_data at its path, negative too, no value in the refusal and nothing written; a plain number kept as declared", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    masked.length = 0;
    const deposit = (value: number) => ({ ...SURVEY, fields: [...SURVEY.fields, { name: 'deposit', type: 'number', description: 'The deposit paid.', required: false, default: value }] });
    for (const number of [CARD, -CARD]) {
        const card = await declare(w.projectId, bearer, deposit(number));
        assert.deepEqual([...answerOf(card), (card.body as { issues: unknown }).issues], [422, 'type_holds_data', [{ path: '/fields/3/default', code: 'holds_tag', message: "read as a card's number" }]], String(number));
        assert.ok(!JSON.stringify(card.body).includes(String(CARD)), 'no value in the refusal');
    }
    assert.deepEqual(masked[0]!.derived.at(-1), { text: String(CARD) }, 'the default read as its digits');
    assert.equal((await catalog(w.projectId, 'survey_item')).versions.length, 0);
    for (const unsafe of [1e21, 2 ** 53, 1e-7]) {
        const refused = await declare(w.projectId, bearer, deposit(unsafe));
        assert.deepEqual([...answerOf(refused), (refused.body as { issues: unknown }).issues], [400, 'invalid_request', [{ path: '/fields', code: 'contract_fault' }]],
            `a number held unsafely, ${unsafe}: refused by the contract's rule, before the masker`);
    }
    assert.equal((await declare(w.projectId, bearer, deposit(250))).status, 201);
    const [version] = (await catalog(w.projectId, 'survey_item')).versions;
    assert.deepEqual((version!.fields as Array<{ name: string; default?: unknown }>).find((f) => f.name === 'deposit')?.default, 250);
});

// @lesson -- red with the words counted in UTF-16 units, or the issues of a type refused unbounded (typeRoutes.ts, heldIssues): a program of
// another language cuts other words, and a type of seventeen held texts is answered 500, its refusal past what a problem may hold.
test('@lesson a type refused for a word read as a name says where in its text the word stands, in code points, and as what it was read, one issue for each; of a field\'s name which field; as many as a refusal names, and never the word, on the wire or in a line', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const field = (name: string, description: string, over = {}) => ({ name, type: 'string', description, required: false, default: 'x', ...over });
    const lines = h.lines.length;
    const description = `\u{1F600}\u{1D400} e\u0301: a ${WORD}'s ticket, never the ${WORD}`;
    const refused = await declare(w.projectId, bearer, { ...SURVEY, description, fields: [...SURVEY.fields, field(`${WORD}_note`, 'A note.'), field('owner', `The ${WORD}`, { default: `${WORD} \u{1F9FE}` })] });
    const issue = (path: string, from: number, to: number) => ({ path, code: 'holds_tag', position: from, message: `from code point ${from} up to ${to}, counted from 0: read as an organization's name` });
    assert.deepEqual([...answerOf(refused), (refused.body as { issues: unknown }).issues], [422, 'type_holds_data', [
        { path: '/fields/3/name', code: 'identifier_masked', message: "read as an organization's name" },
        issue('/description', 9, 17), issue('/description', 38, 46), issue('/fields/4/description', 4, 12), issue('/fields/4/default', 0, 8),
    ]]);
    // What a program cuts by it, and what the command line prints beside the place.
    for (const { path, message } of (refused.body as { issues: ReadonlyArray<{ path: string; message: string }> }).issues.slice(1)) {
        assert.equal(wordsHeld(message, path === '/description' ? description : path.endsWith('default') ? `${WORD} \u{1F9FE}` : `The ${WORD}`), WORD, message);
    }
    // A name given as it is, and a type's own under its id.
    const named = await declare(w.projectId, bearer, { ...SURVEY, name: `${WORD}_item` });
    assert.deepEqual((named.body as { issues: unknown }).issues, [{ path: '/name', code: 'identifier_masked', message: "read as an organization's name" }]);
    // A next version names its type by its id: the name read in it is the catalog's, told at the id the request gave.
    await h.scratch.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject, state, personal_values)
        SELECT ${w.projectId}, ${`${WORD}_visit`}, 1, 'declared', 'A visit.', ${h.scratch.sql.json(SURVEY.fields as never)}, ${h.scratch.sql.json(SURVEY.unitKey as never)}, 'state', ${h.scratch.sql.json(SURVEY.subject as never)}, 'open', '[]'`;
    const [{ typeId }] = await h.scratch.sql<Array<{ typeId: string }>>`SELECT type_id AS "typeId" FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = ${`${WORD}_visit`}`;
    const { name: _, ...contract } = SURVEY;
    const next = await declare(w.projectId, bearer, { ...contract, typeId });
    assert.deepEqual((next.body as { issues: unknown }).issues, [{ path: '/typeId', code: 'identifier_masked', message: "read as an organization's name" }]);
    // Forty words of twenty texts: as many issues as an answer holds, and the same refusal.
    const many = await declare(w.projectId, bearer, { ...SURVEY, fields: [...SURVEY.fields, ...Array.from({ length: 20 }, (_, i) => field(`note_${i}`, `A ${WORD} of a ${WORD}`))] });
    assert.deepEqual(answerOf(many), [422, 'type_holds_data']);
    const issues = (many.body as { issues: readonly unknown[] }).issues;
    assert.ok(issues.length > 8 && issues.length <= 16 && JSON.stringify(issues).length <= 2_048, `${issues.length} issues of ${JSON.stringify(issues).length} bytes`);
    for (const said of [refused.body, named.body, many.body, h.lines.slice(lines)]) assert.ok(!JSON.stringify(said).includes(WORD), 'the word nowhere');
    assert.equal((await catalog(w.projectId, 'survey_item')).versions.length, 0);
});

// @lesson -- red with a key of the masker's lane refused at its text whole (schemaStep.ts, keyIn): its writer is told a place for a name alone.
test('@lesson a key of the masker\'s lane in a type\'s text is refused where it stands', async () => {
    const w = await typesWorld();
    const held = await declare(w.projectId, await admin(w.admin), { ...SURVEY, description: `Its key ${KEY} as read.` });
    assert.deepEqual((held.body as { issues: unknown }).issues, [{ path: '/description', code: 'holds_key', position: 8, message: 'from code point 8 up to 76, counted from 0: read as a key' }]);
});

// @lesson -- red with a type's standard left out of its masking (typeRoutes.ts, declareType's aligned identifier): a name it held stood in the
// catalog every member's list reads, and in the declaration's answer.
test("@lesson a type's standard read in the declaration's one call as an identifier of its own: one holding a name is 422 type_holds_data at /standard, no value in the refusal and nothing written; one holding none kept as declared", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    masked.length = 0;
    const named = await declare(w.projectId, bearer, { ...SURVEY, standard: `schema.org/${NAME}Venn` });
    assert.deepEqual([...answerOf(named), (named.body as { issues: unknown }).issues], [422, 'type_holds_data', [{ path: '/standard', code: 'identifier_clear' }]]);
    assert.ok(!JSON.stringify(named.body).includes(NAME), 'no value in the refusal');
    assert.deepEqual([masked.length, masked[0]!.derived[1]], [1, { identifiers: [`schema.org/${NAME}Venn`] }], 'its standard read in the one call');
    assert.equal((await catalog(w.projectId, 'survey_item')).versions.length, 0);
    const plain = await declare(w.projectId, bearer, { ...SURVEY, standard: 'schema.org/Place' });
    assert.equal(plain.status, 201, JSON.stringify(plain.body));
    const standards = await h.scratch.sql<Array<{ standard: string | null }>>`SELECT standard FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'survey_item'`;
    assert.deepEqual(standards.map((v) => v.standard), ['schema.org/Place']);
});

// @lesson -- red with a declaration refused at a part of its contract told the part's name alone (typeRoutes.ts, declareType): a key of a
// number field, 400 /unitKey contract_fault, sent its writer to the surface, which did not say why; the words are the rule's (contractWords.ts).
test("@lesson a declaration the catalog's rule refuses at a part is told in its detail what that part requires, in the rule's words: a key of a number field names the types a key may not have", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const counted = { name: 'count', type: 'number', description: 'How many were counted.', required: false };
    const cases: ReadonlyArray<readonly [string, unknown, string, RegExp]> = [
        ['a key of a number field', { ...SURVEY, fields: [...SURVEY.fields, counted], unitKey: ['count'] }, 'unitKey',
            /^unitKey: a list; each field \(a field's name, named once, of no type amount, number or boolean, succession state: \(of no type list, not a day the period names\)\); /],
        ['a subject of a field outside the key', { ...SURVEY, unitKey: ['berth'], subject: [['status']] }, 'subject', /^subject: .*each field \(a field of the key, named once, /],
        ['an entity field given a default', { ...SURVEY, fields: [...SURVEY.fields, { name: 'holder', type: 'entity', description: 'Who holds it.', required: false, default: 'TEST' }] },
            'fields', /^fields: 1 to 64; each field \{.*; default\?: type \(.*; entity or amount: never\)\}$/],
    ];
    for (const [what, body, member, words] of cases) {
        const refused = await declare(w.projectId, bearer, body);
        assert.deepEqual([...answerOf(refused), (refused.body as { issues: unknown }).issues], [400, 'invalid_request', [{ path: `/${member}`, code: 'contract_fault' }]], what);
        assert.match(String((refused.body as { detail?: unknown }).detail), words, `${what}: what the part requires`);
    }
    assert.equal((await catalog(w.projectId, 'survey_item')).versions.length, 0, 'nothing written');
});

// @lesson -- red with a refused default told what the rule does not hold (contractWords.ts): "a number" to a default of 1e-7, "of 1 to
// 500 characters" to 501 letters where 500 code points past the first plane pass; and with either side of a bound answered otherwise.
test("@lesson a default on either side of the rule's bounds: a number's magnitude NUMBER_LEAST and NUMBER_MOST admitted and a double past either refused, a text's 500 code points admitted and 501 refused, [REDACTED] counted as one, each refusal's detail naming the bound", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    let types = 0;
    const declared = (type: string, value: unknown) => declare(w.projectId, bearer, {
        ...SURVEY, name: `survey_bound_${++types}`, fields: [...SURVEY.fields, { name: 'held', type, description: 'What is held.', required: false, default: value }],
    });
    const refusal = (reply: Reply) => [...answerOf(reply), (reply.body as { issues?: unknown }).issues];
    const detail = (reply: Reply) => String((reply.body as { detail?: unknown }).detail);
    const ruleRefusal = [400, 'invalid_request', [{ path: '/fields', code: 'contract_fault' }]];
    for (const held of [NUMBER_LEAST, -NUMBER_LEAST, NUMBER_MOST]) assert.deepEqual(refusal(await declared('number', held)), [201, null, undefined], `${held} admitted`);
    for (const past of [9.99e-7, 1e-7, NUMBER_MOST + 1]) {
        const refused = await declared('number', past);
        assert.deepEqual(refusal(refused), ruleRefusal, `${past} refused`);
        assert.ok(detail(refused).includes(`number: 0 or of magnitude ${NUMBER_LEAST} to ${NUMBER_MOST};`), `${past}: the bounds, the constants': ${detail(refused)}`);
    }
    // A letter, and a character past the first plane, two UTF-16 code units: one code point each.
    for (const character of ['x', '\u{1D400}']) {
        assert.deepEqual(refusal(await declared('string', character.repeat(500))), [201, null, undefined], `500 of ${character} admitted`);
        const refused = await declared('string', character.repeat(501));
        assert.deepEqual(refusal(refused), ruleRefusal, `501 of ${character} refused`);
        assert.match(detail(refused), /^fields: .*1 to 500 code points, \[REDACTED\] as one;.*string or identifier: 1 to 500 code points;/u, `501 of ${character}: the bound`);
    }
    // 500 placeholders pass the rule, and the type's reading refuses what it holds; 501 the rule refuses.
    assert.deepEqual(refusal(await declared('string', REDACTED_PLACEHOLDER.repeat(500))), [422, 'type_holds_data', [{ path: '/fields/3/default', code: 'holds_tag' }]]);
    assert.deepEqual(refusal(await declared('string', REDACTED_PLACEHOLDER.repeat(501))), ruleRefusal);
    assert.equal((await catalog(w.projectId, 'survey_bound_2')).versions.length, 1, 'the control: an admitted default written');
});

// @lesson -- red with a declaration whose texts the masker refuses past its bound answered as another failure (typeRoutes.ts,
// maskerFailed): an internal 500 where the problem table holds 413 content_too_long.
test('@lesson a declaration the masker refuses past its bound is 413 content_too_long, nothing written', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    refusing = 'content_too_long';
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, SURVEY)), [413, 'content_too_long']);
    assert.equal((await catalog(w.projectId, 'survey_item')).versions.length, 0, 'nothing written');
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, SURVEY)), [201, null], 'the control: the next call masked');
});

test("a contract the catalog's rule refuses is 400 before any statement or masker call; a caller who does not administer 403, a key's bearer 401", async () => {
    const w = await typesWorld();
    masked.length = 0;
    const bearer = await admin(w.admin);
    const unkeyed = await declare(w.projectId, bearer, { ...SURVEY, unitKey: ['berth'], subject: [['status']] });
    assert.deepEqual(answerOf(unkeyed), [400, 'invalid_request']);
    assert.deepEqual((unkeyed.body as { issues: unknown }).issues, [{ path: '/subject', code: 'contract_fault' }]);
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, typeId: `typ_${'1'.repeat(24)}` })), [400, 'invalid_request'], 'a typeId and a name');
    assert.deepEqual(answerOf(await declare(w.projectId, await admin(w.member), SURVEY)), [403, 'operation_not_permitted']);
    assert.deepEqual(answerOf(await declare(w.projectId, await admin(w.stranger), SURVEY)), [403, 'not_a_member']);
    assert.deepEqual(answerOf(await declare(w.projectId, await data(w.admin), SURVEY)), [403, 'admin_session_required']);
    assert.equal(masked.length, 0, 'no masker call for a refusal before it');
});

test("a version's state: closed, 200 and its row; open again; a version the catalog does not hold 404; each with its audit line", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const { typeId } = TypeVersion.parse((await declare(w.projectId, bearer, SURVEY)).body);
    const closed = await setState(w.projectId, bearer, typeId, { version: 1, state: 'closed' });
    assert.deepEqual(answerOf(closed), [200, null]);
    assert.equal((closed.body as { state: string }).state, 'closed');
    assert.deepEqual((await catalog(w.projectId, 'survey_item')).versions.map((v) => v.state), ['closed']);
    assert.deepEqual(answerOf(await setState(w.projectId, bearer, typeId, { version: 1, state: 'open' })), [200, null]);
    assert.deepEqual(answerOf(await setState(w.projectId, bearer, typeId, { version: 2, state: 'closed' })), [404, 'type_not_found']);
    assert.deepEqual(answerOf(await setState(w.projectId, await admin(w.member), typeId, { version: 1, state: 'closed' })), [403, 'operation_not_permitted']);
    assert.deepEqual((await catalog(w.projectId, 'survey_item')).audit, [`type_declared record_types:${typeId}:1`, `type_closed record_types:${typeId}:1`,
        `type_open record_types:${typeId}:1`]);
});

/** Who fills each version of a type, and the audit's lines of its choice and of its versions, in the order they were written. */
async function writersOf(projectId: string, name: string) {
    const versions = await h.scratch.sql<Array<{ version: number; only: boolean }>>`SELECT version, typed_writes_only AS only FROM core.record_types
        WHERE project_id = ${projectId} AND type_name = ${name} ORDER BY version`;
    return { only: versions.map((v) => `${v.version} ${v.only}`), audit: (await catalog(projectId, name)).audit.map((line) => line.replace(/ record_types:typ_[a-f0-9]{24}/u, '')) };
}
const onlyOf = (reply: Reply) => [...answerOf(reply), (reply.body as { version?: number }).version, (reply.body as { typedWritesOnly?: boolean }).typedWritesOnly];
const { name: _named, ...CONTRACT } = SURVEY;
const SURVEYOR = { name: 'surveyor', type: 'string', description: 'Who surveyed it.', required: false, default: 'unassigned' };

// What a program of 1.0.x reads of a version, which is no member more where nobody made the choice: a client of somebody's own may refuse one it does not know.
test('a type that texts fill is answered as it always was, member by member, whoever asks: declared, asked again, its state set, listed', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const MEMBERS = ['typeId', 'name', 'version', 'origin', 'state', 'creator', 'description', 'standard', 'fields', 'unitKey', 'subject', 'succession', 'reference', 'commonOrder', 'personalValues', 'period'];
    const declared = await declare(w.projectId, bearer, SURVEY);
    const { typeId } = TypeVersion.parse(declared.body);
    const answers = { declared, 'with texts said': await declare(w.projectId, bearer, { ...SURVEY, name: 'berth_note', typedWritesOnly: false }), again: await declare(w.projectId, bearer, SURVEY),
        closed: await setState(w.projectId, bearer, typeId, { version: 1, state: 'closed' }) };
    for (const [what, reply] of Object.entries(answers)) assert.deepEqual(Object.keys(reply.body as object), MEMBERS, what);
    const listed = ((await list(w.projectId, await data(w.member))).body as { data: object[] }).data;
    assert.deepEqual(listed.map((version) => Object.keys(version)), [MEMBERS, MEMBERS], 'listed');
});

// @lesson -- red with the choice left out of the declaration's row, its answer or its audit (typeDeclarations.ts, declareVersion; typeRoutes.ts, versionAnswer).
test('@lesson a type declared for typed writes alone says so wherever it is read, and its choice has its own line of the audit; one that says texts fill it has none', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...SURVEY, typedWritesOnly: true })), [201, null, 1, true]);
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...SURVEY, name: 'berth_note', typedWritesOnly: false })), [201, null, 1, undefined]);
    const listed = ((await list(w.projectId, await data(w.member))).body as { data: Array<{ name: string; typedWritesOnly?: boolean }> }).data;
    assert.deepEqual(listed.map((v) => [v.name, v.typedWritesOnly]).sort(), [['berth_note', undefined], ['survey_item', true]]);
    assert.deepEqual(await writersOf(w.projectId, 'survey_item'), { only: ['1 true'], audit: ['type_closed_to_texts', 'type_declared:1', 'type_declared:1'] }, 'the project\'s two types, one choice');
});

// @lesson -- red with a next version taking texts where it says nothing (declareVersion's coalesce), as one declared by a program of 1.0.x says: the choice is lost
// at it; red with the versions before it left as they were where it gives another (`alike`): the type says two things.
test('@lesson a next version that says nothing of who fills the type keeps what the type has, and one that gives a choice gives it to every version of the type, each change with its line', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const { typeId } = TypeVersion.parse((await declare(w.projectId, bearer, { ...SURVEY, typedWritesOnly: true })).body);
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...CONTRACT, typeId, fields: [...SURVEY.fields, SURVEYOR] })), [201, null, 2, true], 'a version that says nothing');
    const third = { ...CONTRACT, typeId, fields: [...SURVEY.fields, SURVEYOR, { ...SURVEYOR, name: 'tide' }] };
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...third, typedWritesOnly: false })), [201, null, 3, undefined], 'a version that gives the other');
    assert.deepEqual(await writersOf(w.projectId, 'survey_item'), { only: ['1 false', '2 false', '3 false'],
        audit: ['type_closed_to_texts', 'type_declared:1', 'type_declared:2', 'type_declared:3', 'type_open_to_texts'] });
    const fourth = { ...third, fields: [...third.fields, { ...SURVEYOR, name: 'wind' }] };
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...fourth, typedWritesOnly: false })), [201, null, 4, undefined], 'a version that gives the same');
    assert.equal((await writersOf(w.projectId, 'survey_item')).audit.length, 6, 'no change, no line of one');
});

// @lesson -- red with a declaration asked again answered before its choice is read (typeRoutes.ts, standing 'same'): 200, and the choice dropped in silence.
test('@lesson a declaration asked again that gives another choice writes it, 200 and no new version, with its line; one that gives the same or none writes nothing', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const { typeId } = TypeVersion.parse((await declare(w.projectId, bearer, SURVEY)).body);
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...SURVEY, typedWritesOnly: false })), [200, null, 1, undefined], 'what it has');
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...SURVEY, typedWritesOnly: true })), [200, null, 1, true], 'another, by its name');
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, SURVEY)), [200, null, 1, true], 'none: what it has now');
    assert.deepEqual(await writersOf(w.projectId, 'survey_item'), { only: ['1 true'], audit: ['type_declared:1', 'type_closed_to_texts'] });
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...CONTRACT, typeId, typedWritesOnly: false })), [200, null, 1, undefined], 'back, by its id');
    assert.deepEqual(await writersOf(w.projectId, 'survey_item'), { only: ['1 false'], audit: ['type_declared:1', 'type_closed_to_texts', 'type_open_to_texts'] });
    // A choice beside a contract that is refused goes with it: nothing written, and never answered as done.
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, description: 'Another item.', typedWritesOnly: true })), [409, 'type_name_taken']);
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...CONTRACT, typeId, description: 'Another item.', typedWritesOnly: true })), [409, 'incompatible_version']);
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, name: 'event', typedWritesOnly: true })), [409, 'type_name_taken'], 'a type of the base vocabulary');
    assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, typedWritesOnly: 'yes' })), [400, 'invalid_request']);
    assert.deepEqual((await writersOf(w.projectId, 'survey_item')).only, ['1 false']);
});

/** The versions of the survey's type, each where its row was last written: another place, or another transaction's, where anything wrote it again. */
const writtenAt = async (projectId: string) => (await h.scratch.sql<Array<{ at: string }>>`SELECT version || ' ' || xmin::text || ' ' || ctid::text AS at FROM core.record_types
    WHERE project_id = ${projectId} AND type_name = ${SURVEY.name} ORDER BY version`).map((row) => row.at);

// @lesson -- red with the choice held to the version read before the masker's call (typeRoutes.ts, standing 'same'): where another administrator changes it meanwhile the
// declaration is answered 200 and the choice it gives, which no longer stands. Red with the lock's own comparison out (typeDeclarations.ts, setTypeWriters, `moved` and the line's
// condition): a row, or a line of the audit, for a choice that stands already.
test('@lesson a choice that a declaration asked again gives is the one that holds, in both directions, though another administrator changes it while the masker reads: what is answered stands, each change with its line; where it stands so already nothing is written', async () => {
    const lineOf = (only: boolean) => (only ? 'type_closed_to_texts' : 'type_open_to_texts');
    for (const given of [true, false]) {
        const w = await typesWorld();
        const [one, other] = [await admin(w.admin), await admin(w.owner)];
        const { typeId } = TypeVersion.parse((await declare(w.projectId, one, SURVEY)).body);
        const change = (only: boolean) => async () => assert.equal((await setState(w.projectId, other, typeId, { typedWritesOnly: only })).status, 200);
        await change(given)();
        const before = (await writersOf(w.projectId, SURVEY.name)).audit;
        meanwhile = change(!given);
        assert.deepEqual(onlyOf(await declare(w.projectId, one, { ...SURVEY, typedWritesOnly: given })), [200, null, 1, given || undefined], `${given}, taken back meanwhile`);
        assert.deepEqual(await writersOf(w.projectId, SURVEY.name), { only: [`1 ${given}`], audit: [...before, lineOf(!given), lineOf(given)] });
        // Another that it differs from, changed to the same meanwhile; and the same, with nobody speaking: the row stays where it was written, with no line.
        meanwhile = change(given);
        const [at, lines] = [await writtenAt(w.projectId), await writersOf(w.projectId, SURVEY.name)];
        for (const body of [{ ...SURVEY, typedWritesOnly: given }, { ...CONTRACT, typeId, typedWritesOnly: given }]) assert.deepEqual(onlyOf(await declare(w.projectId, one, body)), [200, null, 1, given || undefined]);
        assert.deepEqual([await writtenAt(w.projectId), await writersOf(w.projectId, SURVEY.name)], [at, lines], `${given}, as it stood`);
    }
});

// @lesson -- red with the version a declaration asked again is of no longer held to be the newest (typeDeclarations.ts, setTypeWriters, `newest`): 200 and the version before, with the
// choice written on the one another administrator declared meanwhile, which may have given another.
test('@lesson a declaration asked again with a choice, a newer version declared while the masker reads it, is 409 type_moved and writes nothing, whichever choice it gives; with none it is the version it read', async () => {
    for (const given of [true, false, undefined]) for (const theirs of [true, undefined]) {
        const w = await typesWorld();
        const [one, other] = [await admin(w.admin), await admin(w.owner)];
        const { typeId } = TypeVersion.parse((await declare(w.projectId, one, SURVEY)).body);
        meanwhile = async () => assert.equal((await declare(w.projectId, other, { ...CONTRACT, typeId, fields: [...SURVEY.fields, SURVEYOR], ...(theirs === undefined ? {} : { typedWritesOnly: theirs }) })).status, 201);
        const again = await declare(w.projectId, one, { ...SURVEY, ...(given === undefined ? {} : { typedWritesOnly: given }) });
        assert.deepEqual(given === undefined ? onlyOf(again) : answerOf(again), given === undefined ? [200, null, 1, undefined] : [409, 'type_moved'], `${given}, a next version that says ${theirs}`);
        assert.deepEqual(await writersOf(w.projectId, SURVEY.name), { only: [`1 ${theirs === true}`, `2 ${theirs === true}`],
            audit: theirs === true ? ['type_declared:1', 'type_closed_to_texts', 'type_declared:2'] : ['type_declared:1', 'type_declared:2'] }, `${given}, a next version that says ${theirs}`);
    }
});

// @lesson -- red with the caller read again behind the lock left unheard (typeRoutes.ts, standing 'same'): they are told that the type moved, and declare it again.
test('@lesson an administrator taken out while the masker reads their declaration asked again with a choice is refused as one who does not administer, and writes nothing', async () => {
    const w = await typesWorld();
    const one = await admin(w.admin);
    TypeVersion.parse((await declare(w.projectId, one, SURVEY)).body);
    meanwhile = () => h.scratch.sql`DELETE FROM core.project_admins WHERE project_id = ${w.projectId} AND subject = ${w.admin}`;
    assert.deepEqual(answerOf(await declare(w.projectId, one, { ...SURVEY, typedWritesOnly: true })), [403, 'not_a_member']);
    assert.deepEqual(await writersOf(w.projectId, SURVEY.name), { only: ['1 false'], audit: ['type_declared:1'] });
});

/** A type a write created, as its stage writes one, and a type of the base vocabulary as a third stage seeds it: their ids. */
async function unadopted(projectId: string) {
    const fields = h.scratch.sql.json([{ name: 'berth', type: 'string', description: 'The berth.', required: true }]);
    const [auto] = await h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession,
        subject, created_by_kind, created_by, created_by_document, created_by_class)
        VALUES (${projectId}, 'berth_quote', 1, 'auto', 'A quote for a berth.', ${fields}, '["berth"]', 'state', '[["berth"]]', 'app', ${`app_${'b'.repeat(24)}`}, ${`doc_${'c'.repeat(32)}`},
            ${`app_${'b'.repeat(24)}`}) RETURNING type_id AS id`;
    const [base] = await h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
        VALUES (${projectId}, 'event', 1, 'standard', 'An event.', ${fields}, '[]', 'each', '[]') RETURNING type_id AS id`;
    return { auto: auto!.id, base: base!.id };
}

// @lesson -- red with the version a write created left out of the choice its adoption makes (declareVersion's `alike`): a stage reading under it writes on.
test('@lesson a type that a write created takes the choice as it is adopted, the version the write created with it; before that, and of a base type, the choice is refused with what to do, nothing written', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const { auto, base } = await unadopted(w.projectId);
    for (const [what, typeId, code] of [['a type a write created', auto, 'type_not_declared'], ['a base type', base, 'type_not_declarable']] as const) {
        for (const body of [{ typedWritesOnly: true }, { typedWritesOnly: false }, { typedWritesOnly: true, version: 1, state: 'closed' }]) {
            const refused = await setState(w.projectId, bearer, typeId, body);
            assert.deepEqual(answerOf(refused), [409, code], `${what}: ${JSON.stringify(body)}`);
            assert.match((refused.body as { nextStep: string }).nextStep, code === 'type_not_declared' ? /declareType/u : /Declare a type of its own/u, what);
        }
    }
    assert.deepEqual([await writersOf(w.projectId, 'berth_quote'), (await catalog(w.projectId, 'berth_quote')).versions[0]!.state], [{ only: ['1 false'], audit: [] }, 'open'], 'nothing written, its state neither');
    const quote = { description: 'A quote for a berth.', fields: [{ name: 'berth', type: 'string', description: 'The berth.', required: true }], unitKey: ['berth'], subject: [['berth']], succession: 'state' };
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...quote, typeId: auto, typedWritesOnly: true })), [201, null, 2, true]);
    assert.deepEqual(await writersOf(w.projectId, 'berth_quote'), { only: ['1 true', '2 true'], audit: ['type_closed_to_texts', 'type_declared:2'] });
    // Adopted, it takes the choice as any other declared.
    assert.deepEqual(onlyOf(await setState(w.projectId, bearer, auto, { typedWritesOnly: false })), [200, null, 2, undefined]);
});

// @lesson -- red with the choice written to one version (setTypeWriters), or its line written where nothing changes; red with half of a version and its state answered as done, or with a
// body of neither told of one of the two alone (typeRoutes.ts, changeForm).
test('@lesson who fills a type changes either way with no new version, for every version of it, alone or beside a version\'s state, each change with its line; a version and its state go together', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const { typeId } = TypeVersion.parse((await declare(w.projectId, bearer, SURVEY)).body);
    await declare(w.projectId, bearer, { ...CONTRACT, typeId, fields: [...SURVEY.fields, SURVEYOR] });
    const change = (body: unknown) => setState(w.projectId, bearer, typeId, body);
    assert.deepEqual(onlyOf(await change({ typedWritesOnly: true })), [200, null, 2, true], 'the newest version answered');
    assert.deepEqual(onlyOf(await change({ typedWritesOnly: true })), [200, null, 2, true], 'the same again');
    assert.deepEqual((await writersOf(w.projectId, 'survey_item')), { only: ['1 true', '2 true'], audit: ['type_declared:1', 'type_declared:2', 'type_closed_to_texts'] }, 'one change, one line');
    const both = await change({ typedWritesOnly: false, version: 1, state: 'closed' });
    assert.deepEqual([...onlyOf(both), (both.body as { state: string }).state], [200, null, 1, undefined, 'closed'], 'the version named answered');
    const held = await catalog(w.projectId, 'survey_item');
    assert.deepEqual([held.versions.map((v) => `${v.version} ${v.state}`), (await writersOf(w.projectId, 'survey_item')).only, held.audit.slice(3).sort()], [['1 closed', '2 open'], ['1 false', '2 false'],
        [`type_closed record_types:${typeId}:1`, `type_open_to_texts record_types:${typeId}`]]);
    // A version's state alone leaves the choice as it is.
    await change({ typedWritesOnly: true });
    assert.deepEqual(onlyOf(await change({ version: 1, state: 'open' })), [200, null, 1, true]);
    const lines = (await catalog(w.projectId, 'survey_item')).audit.length;
    // Each that it lacks is named, a version and its state both where it gives neither nor a choice, as what asks for them says.
    const NO_VERSION = { path: '/version', code: 'invalid_type', message: 'Invalid input: expected number, received undefined' };
    const NO_STATE = { path: '/state', code: 'invalid_value', message: 'Invalid option: expected one of "open"|"closed"' };
    for (const [body, issues] of [[{ version: 1 }, [NO_STATE]], [{ state: 'closed' }, [NO_VERSION]], [{}, [NO_VERSION, NO_STATE]], [undefined, [NO_VERSION, NO_STATE]], [{ version: 1, typedWritesOnly: false }, [NO_STATE]],
        [{ state: 'closed', typedWritesOnly: false }, [NO_VERSION]]] as const) {
        const refused = await change(body);
        assert.deepEqual([...answerOf(refused), (refused.body as { issues: unknown }).issues], [400, 'invalid_request', issues], JSON.stringify(body));
    }
    // A body that is no object is refused for that: what it gives is looked for in none (typeRoutes.ts, changeForm).
    for (const [body, received] of [['closed', 'string'], [5, 'number'], [true, 'boolean'], [[1, 'closed'], 'array']] as const) {
        const refused = await change(body);
        assert.deepEqual([...answerOf(refused), (refused.body as { issues: unknown }).issues],
            [400, 'invalid_request', [{ path: '', code: 'invalid_type', message: `Invalid input: expected object, received ${received}` }]], JSON.stringify(body));
    }
    assert.deepEqual(answerOf(await change({ typedWritesOnly: false, version: 3, state: 'closed' })), [404, 'type_not_found'], 'a version the catalog does not hold');
    assert.deepEqual(answerOf(await setState(w.projectId, bearer, `typ_${'0'.repeat(24)}`, { typedWritesOnly: false })), [404, 'type_not_found']);
    assert.deepEqual([(await writersOf(w.projectId, 'survey_item')).only, (await catalog(w.projectId, 'survey_item')).audit.length], [['1 true', '2 true'], lines], 'a refusal writes nothing');
});

// Beside the erasure's own lessons on the catalog's text (repositories/storeErasure.test.ts): what the administrator chose is no text of hers.
test('a person\'s erasure that rewrites the name or the texts of a type left to typed writes alone leaves the choice on every version of it, under the name it gives it; a next version keeps it, and it is changed by the type\'s id as ever', async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const declared = async (name: string) => {
        const { typeId } = TypeVersion.parse((await declare(w.projectId, bearer, { ...SURVEY, name, description: `An item of ${name}.`, typedWritesOnly: true })).body);
        await declare(w.projectId, bearer, { ...CONTRACT, description: `An item of ${name}.`, typeId, fields: [...SURVEY.fields, SURVEYOR] });
        return typeId;
    };
    const [renamed, rewritten] = [await declared('survey_item'), await declared('jetty_item')];
    await erasePerson(h.scratch.db, { projectId: w.projectId, tags: [], erasureKeys: [KEY], pieceKeys: [] },
        async (texts) => texts.map(({ text }) => ({ text: text === 'survey_item' ? '[REDACTED]' : text.replace('An item of jetty_item', '[REDACTED]'), entries: [], pieceKeys: [] })));
    const page = TypePage.parse((await list(w.projectId, await data(w.member))).body).data;
    const told = (typeId: string) => page.filter((v) => v.typeId === typeId).map((v) => [v.name, v.version, v.description, v.typedWritesOnly]);
    assert.deepEqual([told(renamed), told(rewritten)], [[1, 2].map((version) => ['redacted_1', version, 'An item of survey_item.', true]), [1, 2].map((version) => ['jetty_item', version, '[REDACTED].', true])]);
    assert.deepEqual(onlyOf(await declare(w.projectId, bearer, { ...CONTRACT, description: 'An item of survey_item.', typeId: renamed, fields: [...SURVEY.fields, SURVEYOR, { ...SURVEYOR, name: 'tide' }] })), [201, null, 3, true]);
    for (const [typeId, name, newest] of [[renamed, 'redacted_1', 3], [rewritten, 'jetty_item', 2]] as const) {
        assert.deepEqual(onlyOf(await setState(w.projectId, bearer, typeId, { typedWritesOnly: false })), [200, null, newest, undefined]);
        assert.deepEqual((await writersOf(w.projectId, name)).only, Array.from({ length: newest }, (_, i) => `${i + 1} false`));
    }
});

test('only whoever administers the project chooses who fills a type: a member 403, a stranger 403, their own data session 403, a key never; nothing written', async () => {
    const w = await typesWorld();
    const { typeId } = TypeVersion.parse((await declare(w.projectId, await admin(w.admin), SURVEY)).body);
    const choice = { typedWritesOnly: true };
    const key = await keys.key({ projectId: w.projectId, appId: await keys.app(w.projectId), heldBy: w.admin, spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
    for (const [who, bearer, answer] of [['a member', await admin(w.member), [403, 'operation_not_permitted']], ['a stranger', await admin(w.stranger), [403, 'not_a_member']],
        ['the administrator\'s data session', await data(w.admin), [403, 'admin_session_required']]] as const) {
        assert.deepEqual(answerOf(await setState(w.projectId, bearer, typeId, choice)), answer, who);
        assert.deepEqual(answerOf(await declare(w.projectId, bearer, { ...SURVEY, ...choice })), answer, `${who}, by a declaration`);
    }
    const byKey = await h.request('POST', `/v1/projects/${w.projectId}/types/${typeId}/state`, { headers: auth(key.bearer), proof: { key: key.client.privateJwk }, body: choice });
    assert.equal(byKey.status, 401, JSON.stringify(byKey.body));
    assert.deepEqual(await writersOf(w.projectId, 'survey_item'), { only: ['1 false'], audit: ['type_declared:1'] });
    assert.deepEqual(onlyOf(await setState(w.projectId, await admin(w.owner), typeId, choice)), [200, null, 1, true], 'the control: its owner');
});

/** An administrator's proof, of a session of their own: one's own lock has one's own changes wait for each other, whatever the type's does, so that two at once are two of them. */
async function proofOf(subject: string) {
    const { bearer, key } = await h.signIn(subject, { use: 'admin' });
    return { tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: key.thumbprint };
}
/** `first` done in a transaction that stays open until `second`, asked meanwhile, waits for it: what `second` came to. */
async function inTurn<T>(t: TestContext, what: string, first: (tx: typeof h.scratch.db) => Promise<unknown>, second: () => Promise<T>): Promise<T> {
    let [done, commit] = [() => {}, () => {}];
    const wrote = new Promise<void>((resolve) => { done = resolve; });
    const held = h.scratch.db.transaction(async (tx) => {
        await first(tx as never);
        done();
        await new Promise<void>((resolve) => { commit = resolve; setTimeout(resolve, 20_000).unref(); });
    });
    await reachedBy(wrote, held, what);
    const waiting = second();
    await lockWaits(t, h.scratch, 1, what, waiting);
    commit();
    await held;
    return waiting;
}

// @lesson -- red with the type's lock out of either (typeDeclarations.ts, typeLock): the second reads the type as it stood before the first, and a version is left
// with another choice than the type's, which was answered as done.
test('@lesson a version declared while the choice is changed, and a choice changed while a version is declared, leave every version of the type with the choice that came last', WAITS, async (t) => {
    const w = await typesWorld();
    const [one, other] = [await proofOf(w.admin), await proofOf(w.owner)];
    const { typeId } = TypeVersion.parse((await declare(w.projectId, await admin(w.admin), SURVEY)).body);
    const version = async (n: number) => {
        const { newest } = await readDeclaration(h.scratch.db, one, w.projectId, { typeId });
        return { ...newest!, version: n, fields: [...newest!.fields, { ...SURVEYOR, name: `field_${n}` }] } as Parameters<typeof declareVersion>[3];
    };
    const NONE = { entries: [], uncounted: [] };
    const second = await version(2);
    await inTurn(t, 'a version declared while the choice is changed', (tx) => setTypeWriters(tx, one, w.projectId, typeId, true, null), () => declareVersion(h.scratch.db, other, w.projectId, second, other.at, NONE));
    assert.deepEqual((await writersOf(w.projectId, 'survey_item')).only, ['1 true', '2 true'], 'the version declared takes the choice that was being written');
    const third = await version(3);
    await inTurn(t, 'the choice changed while a version is declared', (tx) => declareVersion(tx, one, w.projectId, third, one.at, NONE), () => setTypeWriters(h.scratch.db, other, w.projectId, typeId, false, null));
    assert.deepEqual((await writersOf(w.projectId, 'survey_item')).only, ['1 false', '2 false', '3 false'], 'the version that was being declared takes the choice');
    const fourth = await version(4);
    await inTurn(t, 'a version that gives a choice declared while another is written', (tx) => setTypeWriters(tx, one, w.projectId, typeId, true, null),
        () => declareVersion(h.scratch.db, other, w.projectId, fourth, other.at, NONE, false));
    assert.deepEqual((await writersOf(w.projectId, 'survey_item')).only, ['1 false', '2 false', '3 false', '4 false'], 'the last to be written holds of them all');
});

// @lesson -- red with the state and the choice compared with the version as the statement's snapshot has it (typeDeclarations.ts, setTypeWriters, `moved`): the other administrator's is
// what stands, this one's is answered 200, and the audit says that it was set.
test('@lesson a version\'s state given beside the choice while another administrator sets it is what stands, and what is answered: closed or open, whether the choice changes or is the one it has', WAITS, async (t) => {
    for (const [mine, theirs] of [['closed', 'open'], ['open', 'closed']] as const) for (const given of [true, false]) {
        const w = await typesWorld();
        const [one, other] = [await proofOf(w.admin), await proofOf(w.owner)];
        const { typeId } = TypeVersion.parse((await declare(w.projectId, await admin(w.admin), { ...SURVEY, typedWritesOnly: true })).body);
        await setTypeState(h.scratch.db, one, w.projectId, typeId, 1, mine);
        const set = await inTurn(t, 'a state given while another is set', (tx) => setTypeState(tx, one, w.projectId, typeId, 1, theirs), () => setTypeWriters(h.scratch.db, other, w.projectId, typeId, given, { version: 1, state: mine }));
        const [row] = (await catalog(w.projectId, 'survey_item')).versions;
        assert.deepEqual([set.version?.state, row!.state, set.version?.typedWritesOnly, (await writersOf(w.projectId, 'survey_item')).only], [mine, mine, given, [`1 ${given}`]], `${mine} over ${theirs}, ${given}`);
    }
});

test("the catalog's list: a member's data session and a key read it, each version with its state and its creator's class, never a subject; a stranger 403, an administrator's session 403; paged by its cursor", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    await declare(w.projectId, bearer, SURVEY);
    await declare(w.projectId, bearer, { ...SURVEY, name: 'berth_note', commonOrder: false });
    const app = `app_${'d'.repeat(24)}`;
    await h.scratch.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject, created_by_kind,
        created_by, created_by_document, created_by_class)
        VALUES (${w.projectId}, 'a_finding', 1, 'auto', 'A finding.', ${h.scratch.sql.json([{ name: 'note', type: 'string', description: 'The note.', required: true }])},
            '[]', 'each', '[]', 'subject', ${w.member}, ${'doc_' + 'e'.repeat(32)}, 'person')`;
    // In the order of their types' ids, which are hex of one length: an order every collation reads alike.
    const ids = new Map((await h.scratch.sql<Array<{ name: string; id: string }>>`SELECT type_name AS name, type_id AS id FROM core.record_types WHERE project_id = ${w.projectId}`)
        .map((r) => [r.name, r.id] as const));
    const byId = ['a_finding', 'berth_note', 'survey_item'].sort((a, b) => (ids.get(a)! < ids.get(b)! ? -1 : 1));
    const page = TypePage.parse((await list(w.projectId, await data(w.member))).body);
    const listed = new Map<string, readonly [string, string, boolean]>([['a_finding', ['auto', 'person', false]], ['berth_note', ['declared', 'administrator', false]],
        ['survey_item', ['declared', 'administrator', true]]]);
    assert.deepEqual(page.data.map((v) => [v.name, v.typeId, v.version, v.origin, v.state, v.creator, v.commonOrder]),
        byId.map((name) => [name, ids.get(name), 1, listed.get(name)![0], 'open', listed.get(name)![1], listed.get(name)![2]]));
    assert.equal(page.nextCursor, null);
    assert.ok(!JSON.stringify(page).includes(w.member), "no subject's id");
    const key = await keys.key({ projectId: w.projectId, appId: await keys.app(w.projectId), heldBy: w.admin, spaceIds: [S2], createdAt: new Date(h.clock.now() - 1_000) });
    const byKey = await h.request('GET', `/v1/projects/${w.projectId}/types?limit=2`, { headers: auth(key.bearer), proof: { key: key.client.privateJwk } });
    assert.deepEqual(answerOf(byKey), [200, null]);
    const first = TypePage.parse(byKey.body);
    assert.deepEqual([first.data.map((v) => v.name), first.nextCursor], [byId.slice(0, 2), `${ids.get(byId[1]!)}:1`]);
    const next = TypePage.parse((await h.request('GET', `/v1/projects/${w.projectId}/types?limit=2&cursor=${first.nextCursor}`, { headers: auth(key.bearer), proof: { key: key.client.privateJwk } })).body);
    assert.deepEqual([next.data.map((v) => v.name), next.nextCursor], [byId.slice(2), null]);
    assert.deepEqual(answerOf(await list(w.projectId, await data(w.stranger))), [403, 'not_a_member']);
    assert.deepEqual(answerOf(await list(w.projectId, bearer)), [403, 'data_session_required'], "an administrator's session");
    assert.deepEqual(answerOf(await list(w.projectId, await data(w.member), '?cursor=Not-a-cursor')), [400, 'invalid_request']);
    assert.deepEqual(answerOf(await list(w.projectId, await data(w.member), '?cursor=berth_note:1')), [400, 'invalid_request'], 'a name is no cursor');
});

// @lesson -- red with the list paged by its types' names (catalogNames.ts, typePageColumn): a type renamed between two pages to a name before
// the cursor, as an erasure renames one whose name held hers, is read on no page.
test("@lesson the catalog's list pages by its types' ids and numbers: the types not yet read renamed between two pages, to names before the cursor's, are each read once, none lost", async () => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    for (const name of ['berth_note', 'harbour_log', 'pilot_note', 'survey_item']) await declare(w.projectId, bearer, { ...SURVEY, name, commonOrder: false });
    const session = await data(w.member);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page === 0 || cursor !== null; page += 1) {
        assert.ok(page < 6, 'a page more than the versions');
        const read = TypePage.parse((await list(w.projectId, session, `?limit=1${cursor === null ? '' : `&cursor=${cursor}`}`)).body);
        seen.push(...read.data.map((v: { readonly typeId: string; readonly version: number }) => `${v.typeId}:${v.version}`));
        cursor = read.nextCursor;
        if (page === 0) {
            // Renamed to names before the cursor's that sort against their ids: a list read in the names' order skips one past its cursor.
            await h.scratch.sql`UPDATE core.record_types AS t SET type_name = 'a_' || (SELECT pg_catalog.count(*) FROM core.record_types AS u WHERE u.project_id = t.project_id
                AND u.type_id > t.type_id)::pg_catalog.text || '_' || t.type_name WHERE t.project_id = ${w.projectId} AND t.type_id <> ${read.data[0]!.typeId}`;
        }
    }
    const all = (await h.scratch.sql<Array<{ v: string }>>`SELECT type_id || ':' || version AS v FROM core.record_types WHERE project_id = ${w.projectId}`).map((r) => r.v);
    assert.deepEqual([[...seen].sort(), new Set(seen).size], [all.sort(), seen.length], 'each version once');
});

/** A request's statements, as the server logged them, and its round trips on the relay, its connection warm. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>): Promise<{ readonly reply: Reply; readonly cost: string }> {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    const reply = await send();
    const roundTrips = h.relay!.counts().roundTrips - before;
    const statements = h.log.statements().map((text) => text.trim().split(/\s+/).slice(0, 2).join(' ').toLowerCase());
    t.diagnostic(`${what}: ${statements.length} statements, ${roundTrips} round trips: ${JSON.stringify(statements)}`);
    return { reply, cost: `${statements.length} and ${roundTrips}` };
}

test('the costs: listTypes 1 statement and 2 round trips, no masker; declareType 2 and 4 with one masker call, asked again 1 and 2; closeType 1 and 2, and a transaction of 2 statements where it changes who fills the type, as a declaration asked again has where it says it', async (t) => {
    const w = await typesWorld();
    const bearer = await admin(w.admin);
    const member = await data(w.member);
    await list(w.projectId, member);
    masked.length = 0;
    const listed = await counted(t, 'listTypes', () => list(w.projectId, member));
    assert.deepEqual([listed.reply.status, listed.cost, masked.length], [200, '1 and 2', 0]);
    const declared = await counted(t, 'declareType', () => declare(w.projectId, bearer, SURVEY));
    assert.deepEqual([declared.reply.status, declared.cost, masked.length], [201, '2 and 4', 1]);
    const again = await counted(t, 'declareType asked again', () => declare(w.projectId, bearer, SURVEY));
    assert.deepEqual([again.reply.status, again.cost, masked.length], [200, '1 and 2', 2]);
    const { typeId } = TypeVersion.parse(declared.reply.body);
    const state = await counted(t, 'closeType', () => setState(w.projectId, bearer, typeId, { version: 1, state: 'closed' }));
    assert.deepEqual([state.reply.status, state.cost], [200, '1 and 2']);
    const writers = await counted(t, 'closeType, who fills the type', () => setState(w.projectId, bearer, typeId, { typedWritesOnly: true }));
    assert.deepEqual([writers.reply.status, writers.cost], [200, '4 and 6'], 'its transaction\'s two statements beside its beginning and its end');
    const same = await counted(t, 'declareType asked again, with a choice', () => declare(w.projectId, bearer, { ...SURVEY, typedWritesOnly: true }));
    assert.deepEqual([same.reply.status, same.cost, masked.length], [200, '5 and 8', 3], 'its first statement, then that transaction');
});
