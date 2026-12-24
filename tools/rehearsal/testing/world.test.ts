// Who reads what in the installation in memory (world.ts): the product's rule, where no step of the journey meets it. A memory its writer
// did not publish is its writer's alone, at every door it could be read by, and nothing another reads names it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asJson, listOf, type Json } from '../contracts.ts';
import { at, nothingInstalled } from './state.ts';
import { World } from './world.ts';

const world = new World(nothingInstalled());
const { state } = world;
const CLIENT_KEY = { thumbprint: 'a client key' };

/** Whoever holds a bearer, asking in the project once there is one. */
type Ask = (operation: string, input?: Json) => Promise<Json>;
const holder = (bearer: string): Ask => async (operation, input = {}) => {
    const [project] = state.projects;
    return asJson(await world.ask({ bearer, ...CLIENT_KEY }, operation, { ...(project === undefined ? {} : { projectId: project.projectId }), ...input }));
};

/** A person's session, opened with no sign-in. */
function person(subject: string, use: 'data' | 'admin' = 'data'): Ask {
    const bearer = `${subject}, ${use}`;
    state.sessions[bearer] = { id: bearer, subject, use, ...CLIENT_KEY, expiresAt: at(state, 3_600_000), ended: false };
    return holder(bearer);
}

const administrator = person('owner', 'admin');
await administrator('createProject', { name: 'a project' });
const { spaceId: alpha } = await administrator('createSpace', { name: 'alpha' });
const { spaceId: beta } = await administrator('createSpace', { name: 'beta' });
await administrator('addMember', { spaceId: alpha, subject: 'member' });
const field = (name: string) => ({ name, type: 'string', description: `Its ${name}.`, required: true });
const type = await administrator('declareType', { name: 'parcel', fields: [field('parcel'), field('status')], unitKey: ['parcel'], subject: [['parcel']] });

/** An app on a key of its own, which writes alpha and reads all that is published there. */
async function app(name: string): Promise<Ask> {
    const { appId } = await administrator('createApp', { name, kind: 'agent' });
    return holder(String((await administrator('createKey', { appId, spaces: [alpha], readSpaces: [alpha], operations: ['ingest', 'search', 'chat', 'history'], clientKey: CLIENT_KEY })).apiKey));
}
const [writer, another, owner, member] = [await app('writer'), await app('another'), person('owner'), person('member')];

/** A parcel's record written in alpha and brought to rest: its document's id, and what the write answered. */
async function written(writes: Ask, parcel: string, more: Json = {}): Promise<{ readonly documentId: unknown; readonly parcel: string; readonly accepted: Json }> {
    const accepted = await writes('ingestMemory', { spaceId: alpha, type: { id: type.typeId, version: type.version }, records: [{ parcel, status: 'open' }], ...more });
    world.rested();
    return { documentId: accepted.documentId, parcel, accepted };
}
type Written = Awaited<ReturnType<typeof written>>;

const feedOf = async (reads: Ask): Promise<readonly Json[]> => listOf((await reads('readChanges', { spaces: [alpha] })).items);
const foundBy = async (reads: Ask, question: string): Promise<readonly Json[]> => listOf((await reads('search', { spaces: [alpha], question })).data);
const told = async (reads: Ask, tool: string, call: Json): Promise<Json> => asJson((await reads(tool, { spaces: [alpha], ...call })).data);
const isOf = ({ documentId }: Written) => (row: Json): boolean => [row.documentId, row.document].includes(documentId);

/** Each door a memory is read by: whether `reads` is given there the one written. */
const DOORS: Readonly<Record<string, (reads: Ask, memory: Written) => Promise<boolean>>> = {
    'the feed': async (reads, memory) => (await feedOf(reads)).some(isOf(memory)),
    'a search': async (reads, memory) => (await foundBy(reads, memory.parcel)).some(isOf(memory)),
    'a turn': async (reads, memory) => {
        const { conversationId } = await reads('createConversation', { spaceId: alpha });
        return listOf((await reads('sendMessage', { spaceId: alpha, conversationId, text: memory.parcel, want: 'rows' })).data).some(isOf(memory));
    },
    'a read': async (reads, memory) => isOf(memory)(await told(reads, 'toolRead', { doc: memory.documentId, page: 1 })),
    'the units of its type': async (reads, { parcel }) => listOf((await told(reads, 'toolRecords', { type: 'parcel' })).rows).some((row) => asJson(row.unit).parcel === parcel),
    'the records nearest a question': async (reads, memory) => listOf((await told(reads, 'toolRecordSearch', { query: memory.parcel })).records).some(isOf(memory)),
};

test('a memory not published is read by its writer alone, by every door; one published, by every reader of its Space', async () => {
    for (const [who, writes, others] of [['an app', writer, [another, owner, member]], ['a member', member, [writer, another, owner]]] as const) {
        const [kept, shared] = [await written(writes, `kept by ${who}`), await written(writes, `shared by ${who}`, { publishToSpace: true })];
        for (const [door, gives] of Object.entries(DOORS)) {
            const read: boolean[][] = [];
            for (const reads of [writes, ...others]) read.push([await gives(reads, kept), await gives(reads, shared)]);
            assert.deepEqual(read, [[true, true], ...others.map(() => [false, true])], `${who}'s, by ${door}`);
        }
    }
});

test('nothing another reads names a memory not published: not what closed an item, nor what an item closed, nor that it was deleted', async () => {
    const replacing = ({ documentId }: Written): Json => ({ replaces: { document: documentId, because: 'changed' } });
    const item = await written(writer, 'an item', { publishToSpace: true });
    const close = await written(writer, 'an item', replacing(item));
    const displaced = async (reads: Ask) => asJson((await foundBy(reads, 'an item')).find(isOf(item))?.displaced).by ?? null;
    assert.deepEqual([await displaced(writer), await displaced(another)], [close.documentId, null], 'what closed it');
    const draft = await written(writer, 'a draft');
    const [done, guessed] = [await written(writer, 'a draft', { publishToSpace: true, ...replacing(draft) }), await written(another, 'a draft', replacing(draft))];
    const replaces = async (reads: Ask) => (await feedOf(reads)).find(isOf(done))?.replaces;
    assert.deepEqual([await replaces(writer), await replaces(another), done.accepted.replacement, guessed.accepted.replacement], [draft.documentId, null, 'bound', 'unbound'], 'what it closed');
    await assert.rejects(written(another, 'a draft', { replaces: { document: draft.documentId, version: 1, because: 'changed' } }), { code: 'replaces_version_moved' });
    await administrator('deleteDocument', { spaceId: alpha, documentId: draft.documentId });
    const gone = async (reads: Ask) => (await feedOf(reads)).find(isOf(draft))?.change ?? null;
    assert.deepEqual([await gone(writer), await gone(another)], ['deleted', null], 'that it was deleted');
});

test('a Space is named by who may read or write it: a member by those she is of, a key by its own', async () => {
    for (const reads of [member, writer]) await assert.rejects(reads('search', { spaces: [alpha, beta], question: 'anything' }), { code: 'not_a_member' });
    assert.deepEqual((await owner('search', { spaces: [beta], question: 'anything' })).data, []);
});

test('who has no part in a project is refused it and told no Space of it: a person of none of its roles, and a key of another, whoever holds it', async () => {
    const { projectId } = await administrator('createProject', { name: 'another project' });
    assert.ok(listOf((await owner('listTypes', { projectId })).data).length > 0, 'its owner reads its types, as whoever made the key does');
    await assert.rejects(writer('listTypes', { projectId }), { code: 'not_a_member' });
    await administrator('addAdministrator', { subject: 'administrator' });
    const spacesOf = async (reads: Ask) => listOf((await reads('listSpaces')).data).length;
    assert.deepEqual([await spacesOf(owner), await spacesOf(person('administrator')), await spacesOf(member), await spacesOf(person('stranger'))], [2, 2, 1, 0]);
});

test("a change of a project's that names no masking leaves its profile as it was", async () => {
    const { masking } = await administrator('updateProject', { masking: { off: ['email'] } });
    assert.deepEqual([(await administrator('updateProject', { recordExtraction: true })).masking, masking], [masking, { version: 1, off: ['email'] }]);
});

test('a page, the records of a type and a unit\'s history asked in clear: masked as they are, each tag once beside its value for its writer, each held back from another\'s key; a release each; the records nearest a question stay masked', async () => {
    const memory = await written(writer, 'Meridale Foods', { publishToSpace: true });
    const { recordId } = state.projects[0]!.documents.find((d) => d.documentId === memory.documentId)!.records[0]!;
    const calls: ReadonlyArray<readonly [string, Json]> = [['toolRead', { doc: memory.documentId, page: 1 }], ['toolRecords', { type: 'parcel', where: { doc: memory.documentId } }], ['toolUnitHistory', { record: [alpha, recordId] }]];
    const inClear = async (reads: Ask, tool: string, call: Json) => asJson(await reads(tool, { spaces: [alpha], ...call, consent: { mode: 'clear' } }));
    const releases = () => state.projects[0]!.audits.filter((line) => line.action === 'served_in_clear').map((line) => String(line.target_doc_path).split(':').at(-1));
    const before = releases().length;
    for (const [tool, call] of calls) {
        const { values, ...shown } = asJson((await inClear(writer, tool, call)).data);
        assert.deepEqual(shown, await told(writer, tool, call), `${tool}: masked as it is asked masked`);
        assert.deepEqual(listOf(values).map((v) => v.value), ['Meridale Foods'], tool);
        assert.deepEqual(listOf(asJson((await inClear(another, tool, call)).data).values).map((v) => v.reason), ['not_held'], `${tool}: another's key`);
    }
    assert.deepEqual(releases().slice(before), ['read', 'read', 'records', 'records', 'unit_history', 'unit_history']);
    const nearest = await inClear(writer, 'toolRecordSearch', { query: 'Meridale Foods' });
    assert.deepEqual([asJson(nearest.presentation).degradedReason, asJson(nearest.data).values], ['MODE_UNSUPPORTED', undefined]);
});
