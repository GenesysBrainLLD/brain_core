// A conversation through the TypeScript SDK on the real core (tools/clients/testing/world.ts): created, its four turns sealed for the
// masker (tools/clients/testing/historyTurns.ts), its history read again, masked and in clear, page by page, each value beside its tag as
// the masker rendered it for the call's reply key, a computed one and two released answers among them, what each marked turn kept; the
// levels shut, its page deleted; who reads it. Invented names only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { GenesysBrainError, Secret, type Credential } from '../../packages/sdk/src/index.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { NAMES, ORG, PAGE, TURNS, heldClear, heldGone, heldMasked, heldShut, historyRelease, historyScript, type Message } from './testing/historyTurns.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

/** A project, a Space, an agent's app and its key, made under an administrator's session: the key may chat and read its history. */
async function workspace(world: ClientsWorld) {
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const project = await admin.createProject({ name: 'TEST-project' });
    const space = await admin.createSpace({ projectId: project.projectId, name: 'notes' });
    const keyOf = async (name: string): Promise<Credential> => {
        const app = await admin.createApp({ projectId: project.projectId, name, kind: 'agent' });
        if (!('appId' in app)) throw new Error('a dry run where an app was asked');
        const clientKey = await generateClientKey();
        const issued = await admin.createKey({ projectId: project.projectId, appId: String(app.appId), spaces: [space.spaceId], operations: ['ingest', 'search', 'chat', 'history'], clientKey });
        if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
        return { kind: 'apiKey', bearer: issued.apiKey, clientKey };
    };
    return { admin, projectId: project.projectId, spaceId: space.spaceId, credential: await keyOf('TEST-agent'), another: await keyOf('TEST-other-agent') };
}

// @lesson -- red with a history's envelope sealed without its conversation, its Space or its page (packages/sdk/src/client.ts, the
// history's header), or its reply opened without the masker's rendering beside it (packages/client/src/rendering.ts, readHistory's
// places): the SDK refuses to seal it, pages it again from its start, or hands its caller tags without their values.
test('@lesson a conversation read again through the TypeScript SDK: created, four turns sent -- an answer, a computation, a marked turn its release answers that asks to remember, a marked turn whose agent\'s step remembers before its release --; its history masked page by page, then in clear each value beside its tag, the computed one, both released answers opened and what each kept; the levels shut, presented masked; its page deleted, every answer resting on it retired; another app reads it as none, a key that lost its Space none of it', async (t) => {
    const world = await clientsWorld(t, { double: NAMES, release: historyRelease() });
    const { admin, projectId, spaceId, credential, another } = await workspace(world);
    await releaseNames(world.h.scratch, projectId);
    const worker = await world.worker(t);
    const agent = world.sdk(credential);
    await agent.ingestMemory({ projectId, spaceId, content: PAGE });
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; text: string }>>`SELECT document_id, text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    const tags = { person: tag('PERSON'), org: tag('ORGANIZATION'), amount: tag('AMOUNT') };
    world.model.script = historyScript(tags);
    const { conversationId } = await agent.createConversation({ projectId, spaceId });
    for (const turn of TURNS) {
        await agent.sendMessage({ projectId, spaceId, conversationId, text: turn.text, want: turn.want, ...(turn.marked ? { clear: [ORG], consent: { mode: 'clear' } as const } : {}) });
    }
    const pages = async (operation: 'readMaskedHistory' | 'readHistory', clear: boolean): Promise<Message[]> => {
        const read: Message[] = [];
        for await (const message of agent.paginate(operation, { projectId, spaceId, conversationId, limit: 3, ...(clear ? { consent: { mode: 'clear' } as const } : {}) })) {
            if (read.push(message as Message) > 8) break;
        }
        return read;
    };
    heldMasked(await pages('readMaskedHistory', false), 'masked, page by page');
    const clear = { mode: 'clear' } as const;
    const page = await agent.readHistory({ projectId, spaceId, conversationId, consent: clear });
    assert.equal(page.nextCursor, null);
    heldClear(page.data as readonly Message[], tags, 'in clear, one page');
    const first = await agent.readHistory({ projectId, spaceId, conversationId, limit: 3, consent: clear });
    assert.deepEqual([first.data.length, first.nextCursor], [3, '3'], 'a page of its size, its cursor its last message\'s place');
    heldClear(await pages('readHistory', true), tags, 'in clear, page by page');

    // The levels shut: each released answer presented masked, its note alone.
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${projectId} AND family = 'ORGANIZATION'`;
    heldShut((await agent.readHistory({ projectId, spaceId, conversationId, consent: clear })).data as readonly Message[], 'the levels shut');
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'on_request' WHERE project_id = ${projectId} AND family = 'ORGANIZATION'`;

    // Its page deleted: the answer's names of no source its reader reads not held, but the one her turn said, as she wrote it.
    await admin.deleteDocument({ projectId, spaceId, documentId: passage!.document_id });
    heldGone((await agent.readHistory({ projectId, spaceId, conversationId, consent: clear })).data as readonly Message[], tags, 'its page deleted');

    // Who reads it: its author's app alone; a key that lost the Space reads none of it.
    const refusal = async (asked: Promise<unknown>) => { try { await asked; return null; } catch (error) { return error instanceof GenesysBrainError ? [error.status, error.code] : String(error); } };
    assert.deepEqual(await refusal(world.sdk(another).readHistory({ projectId, spaceId, conversationId, consent: clear })), [404, 'conversation_not_found'], 'another app');
    assert.deepEqual(await refusal(world.sdk(another).readMaskedHistory({ projectId, spaceId, conversationId })), [404, 'conversation_not_found'], 'another app, masked');
    await world.h.scratch.sql`UPDATE core.api_keys SET space_ids = ${['space_' + '0'.repeat(24)]}::text[] WHERE project_id = ${projectId} AND app_id IN (SELECT app_id FROM core.apps WHERE name = 'TEST-agent')`;
    for (const ask of [() => agent.readHistory({ projectId, spaceId, conversationId, consent: clear }), () => agent.readMaskedHistory({ projectId, spaceId, conversationId })]) {
        const lost = await refusal(ask());
        assert.ok(Array.isArray(lost) && lost[0] === 403 && !JSON.stringify(lost).includes('Okkerby'), `a key that lost the Space: ${JSON.stringify(lost)}`);
    }
});
