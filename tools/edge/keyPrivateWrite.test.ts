// @lesson A memory an API key writes privately is its namespace's, its app's or the end user's the request names: a key of that app
// whose write cone names its Space reads it, as that end user where one wrote it; the session
// of the person who holds the key, at the core and at the edge, does not, and nor does a key of another app. Through the whole product: the
// TypeScript SDK's sealed ingest and search, the masker and its edge, each reader's own write read by it alone, the control that each reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { Secret, type Credential, type OperationId } from '../../packages/sdk/src/index.ts';
import { PERSON, clientsWorld, type ClientsWorld } from '../clients/testing/world.ts';
import { sendTo } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const NAME = 'Orsolya Thrennick';
const QUESTION = `What did ${NAME} sign?`;
const DOUBLE = { names: [{ surface: NAME, category: 'person' as const }] };

/** What a search's rows say past the person's tag: the thing each memory says was signed. */
const signed = (rows: ReadonlyArray<Record<string, unknown>>) => rows.map((row) => /signed the TEST (\w+)/u.exec(String(row.text))?.[1] ?? String(row.text)).sort();

test('a key\'s private write is its app\'s, or its end user\'s: read by a key of the app as that namespace, never by the session of the key\'s holder at the core or at the edge, nor by another app\'s key; each reader\'s own write the control', WAITS, async (t) => {
    const world = await clientsWorld(t, { edge: true, double: DOUBLE });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const appOf = async (name: string) => {
        const app = await admin.createApp({ projectId, name, kind: 'agent' });
        if (!('appId' in app)) throw new Error('a dry run where an app was asked');
        return String(app.appId);
    };
    const keyOf = async (appId: string) => {
        const clientKey = await generateClientKey();
        const issued = await admin.createKey({ projectId, appId, spaces: [spaceId], operations: ['ingest', 'search'], clientKey });
        if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
        return world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey } satisfies Credential);
    };
    const app = await appOf('TEST-agent');
    const [writer, reader, stranger] = [await keyOf(app), await keyOf(app), await keyOf(await appOf('TEST-other'))];
    // The end user the app's backend minted with its key, the only form GB-End-User takes.
    const { endUserId } = await writer.createEndUser({ projectId }) as { readonly endUserId: string };
    const person = await world.h.signIn(PERSON);
    const own = world.sdk({ kind: 'session', bearer: person.bearer, clientKey: person.key, use: 'data' });
    const worker = await world.worker(t);
    await writer.ingestMemory({ projectId, spaceId, content: `${NAME} signed the TEST lease.` });
    await writer.ingestMemory({ projectId, spaceId, content: `${NAME} signed the TEST invoice.`, endUser: endUserId } as never);
    await own.ingestMemory({ projectId, spaceId, content: `${NAME} signed the TEST letter.` });
    await worker.ended(9);

    const asked = async (sdk: ReturnType<typeof world.sdk>, over: Record<string, unknown> = {}) => signed((await sdk.search({ projectId, question: QUESTION, spaces: [spaceId], ...over } as never)).data);
    assert.deepEqual(await asked(reader), ['lease'], 'a key of the app, as the app: the app\'s write, never its end user\'s');
    assert.deepEqual(await asked(reader, { endUser: endUserId }), ['invoice'], 'a key of the app, as the end user: the end user\'s write');
    assert.deepEqual(await asked(writer), ['lease'], 'the key that wrote it, as the app');
    assert.deepEqual(await asked(stranger), [], 'another app\'s key: none');
    await assert.rejects(asked(stranger, { endUser: endUserId }), (error: unknown) => (error as { readonly code?: string }).code === 'end_user_not_found',
        'another app\'s key naming the end user: no row of its app holds her, refused');
    assert.deepEqual(await asked(own), ['letter'], 'the holder\'s session at the core: its own write alone, the control that it reads');

    // At the edge, on a token of the holder's session: its own write alone.
    const minted = await own.call('createEdgeToken' as OperationId, {} as never) as unknown as { readonly token: Secret };
    const edge = world.edge as NonNullable<ClientsWorld['edge']>;
    const atEdge = await sendTo(edge.port, edge.ca, 'POST', `/v1/projects/${projectId}/search`, { authorization: `Bearer ${minted.token.reveal()}`, 'content-type': 'application/json' },
        Buffer.from(JSON.stringify({ spaces: [spaceId], question: QUESTION })));
    assert.equal(atEdge.status, 200, atEdge.text);
    assert.deepEqual(signed((atEdge.body as { readonly data: ReadonlyArray<Record<string, unknown>> }).data), ['letter'], 'the holder at the edge: its own write alone');
});
