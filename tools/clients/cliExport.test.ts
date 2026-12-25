// `gb export` on the real core, the CLI's main in this process with its secrets in files, no keychain: an app's key exports what it reads,
// masked and in clear, held to the project's own rows -- each document in force whole, one of many replies and a table among them, each
// type's units with their statements, the conversation's turns --; and a key that may not read a thread refused.
// The folder over a core of the test's own, stopped and gone on with: tools/clients/exportFolder.test.ts. Invented names and numbers only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../../apps/cli/src/main.ts';
import { credentialFileText } from '../../apps/cli/src/store.ts';
import { exportClientKey, generateClientKey } from '../../packages/client/src/index.ts';
import { Secret } from '../../packages/sdk/src/index.ts';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { BERTH_FEE_TYPE, FEE_WRITTEN, berthFeePage, berthModels } from '../sealed/testing/worker.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

type Json = Record<string, unknown>;
const WAITS = { timeout: 180_000 };
const NAME = 'Zorabel Nuvvik';
const CARD = '4111 1111 1111 1111';
/** A page of many passages, each a paragraph of its own, so that no one reply holds it: her name in its first and its last. */
const LONG = Array.from({ length: 40 }, (_, n) => `Paragraph ${n + 1} of the TEST ledger${n % 39 === 0 ? `, kept by ${NAME}` : ''}: ${`the quay is swept at dawn and the lamps are lit at dusk `.repeat(7)}.`).join('\n\n');
/** A document of three pages, the third past what a read of its first says. */
const PAGES = ['The first page of the TEST log names no one.', 'The second page of the TEST log is short.', `The third page of the TEST log is ${NAME}'s.`];
const TABLE = `| Payer | Paid |\n| --- | --- |\n| ${NAME} | USD 77.20 |\n| the harbour office | USD 31.40 |`;

/** A project with a Space, an app and its key, the CLI's home with the profile, and `gb` run in this process as a system of no keychain. */
async function exporting(t: TestContext) {
    const world = await clientsWorld(t, { keychain: false, double: { names: [{ surface: NAME, category: 'person' }] } });
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const agentOf = async (operations: ReadonlyArray<'ingest' | 'search' | 'chat' | 'history'>) => {
        const app = await admin.createApp({ projectId, name: `TEST-agent-${operations.length}`, kind: 'agent' });
        if (!('appId' in app)) throw new Error('a dry run where an app was asked');
        const clientKey = await generateClientKey({ extractable: true });
        const issued = await admin.createKey({ projectId, appId: String(app.appId), spaces: [spaceId], operations: [...operations], clientKey });
        if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
        const file = join(world.home, `${String(app.appId)}.env`);
        writeFileSync(file, credentialFileText({ format: 'gb-credential/1', kind: 'apiKey', bearer: issued.apiKey.reveal(), clientKey: await exportClientKey(clientKey) }), { mode: 0o600 });
        return { file, sdk: world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey }) };
    };
    const gb = async (args: readonly string[], credentials?: string) => {
        let [stdout, stderr] = ['', ''];
        const status = await main({
            argv: args, env: world.env({ PATH: '/usr/bin:/bin', ...(credentials === undefined ? {} : { GB_CREDENTIALS: credentials }) }), cwd: world.workdir, platform: 'TEST-no-keychain',
            signal: AbortSignal.timeout(40_000), streams: { out: (text) => { stdout += text; }, err: (text) => { stderr += text; } },
            stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (file) => readFileSync(file),
        });
        return { status, stdout, stderr };
    };
    const added = await gb(world.profileArgs());
    assert.equal(added.status, 0, added.stdout + added.stderr);
    return { world, projectId, spaceId, agentOf, gb };
}

const linesOf = (folder: string, name: string): Json[] => readFileSync(join(folder, name), 'utf8').split('\n').slice(0, -1).map((line) => JSON.parse(line) as Json);
type Exported = Json & { readonly document: string; readonly version: number; readonly pages: ReadonlyArray<{ readonly passages: ReadonlyArray<{ readonly passage: number; readonly text?: string; readonly lines?: string[] }> }> };
const passagesOf = (line: Exported) => line.pages.flatMap((page) => page.passages);

// @lesson -- red with a unit's sources without their document (services/core/src/search/tools.ts, saidBy), or a document read by its first reply
// alone (apps/cli/src/commands/export.ts, #document).
test('@lesson `gb export` on the real core with an app\'s key: each document in force whole, each type\'s units, the conversation, as the project holds them; in clear, the texts sent', WAITS, async (t) => {
    const { world, projectId, spaceId, agentOf, gb } = await exporting(t);
    const agent = await agentOf(['ingest', 'search', 'chat', 'history']);
    const worker = await world.worker(t, { models: berthModels() });
    const sent = [LONG, TABLE, berthFeePage('USD 120.00', '2026-03-02'), berthFeePage(null, '2026-03-05'), `${NAME} pays by the card ${CARD}.`];
    const ids: string[] = [];
    for (const content of sent) ids.push(String((await agent.sdk.ingestMemory({ projectId, spaceId, content, publishToSpace: true })).documentId));
    await agent.sdk.ingestDocument({ projectId, spaceId, pages: PAGES, publishToSpace: true } as never);
    await worker.settled();
    // Its writer is told its pages' jobs; its id is the one document of the project no memory above made.
    const [paper] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT DISTINCT document_id FROM core.passages WHERE NOT document_id = ANY(${ids})`;
    ids.push(paper!.document_id);
    const { conversationId } = await agent.sdk.createConversation({ projectId, spaceId });
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('The quay is swept at dawn.', [1])) } : undefined);
    await agent.sdk.sendMessage({ projectId, spaceId, conversationId, text: `When does ${NAME} sweep the quay?`, want: 'answer' });

    const [masked, clear] = [join(world.home, 'TEST-masked'), join(world.home, 'TEST-clear')];
    const one = await gb(['export', '--project', projectId, '--out', masked], agent.file);
    assert.equal(one.status, 0, one.stdout + one.stderr);
    // The core's clock is the suite's: a minute of it, and the key's reads are refilled (credentialLimits.ts).
    world.h.clock.advance(60_000);
    const two = await gb(['export', '--project', projectId, '--out', clear, '--consent', 'clear'], agent.file);
    assert.equal(two.status, 0, two.stdout + two.stderr);

    const documents = (folder: string) => linesOf(folder, `documents/${spaceId}.jsonl`) as unknown as readonly Exported[];
    const { sql } = world.h.scratch;
    const stored = await sql<Array<{ document_id: string; ordinal: number; text: string }>>`SELECT document_id, ordinal, text FROM core.passages ORDER BY document_id, ordinal`;
    assert.deepEqual(documents(masked).map((line) => line.document), [...ids].sort(), 'each document in force, once');
    for (const line of documents(masked)) {
        const own = stored.filter((row) => row.document_id === line.document);
        assert.deepEqual(passagesOf(line).map((row) => row.passage), own.map((row) => row.ordinal), 'every passage, in its order');
        for (const [n, row] of passagesOf(line).entries()) if (row.text !== undefined) assert.equal(row.text, own[n]!.text, 'masked as stored');
    }
    const kept = [masked, clear].map((folder) => readdirSync(folder, { recursive: true }).map(String).filter((name) => /\.json/u.test(name)).map((name) => readFileSync(join(folder, name), 'utf8')).join('\n'));
    assert.ok(![NAME, 'USD 120.00', FEE_WRITTEN, 'USD 77.20', '1111 1111'].some((value) => kept[0]!.includes(value)), 'masked: no value in any file');
    assert.ok(!/\[(?:PERSON|AMOUNT|CARD)_/u.test(kept[1]!), 'in clear, every level letting it out: no tag left in any file');

    const words = (text: string) => text.replace(/\s+/gu, ' ').trim();
    const read = new Map(documents(clear).map((line) => [line.document, words(passagesOf(line).map((row) => row.text ?? '').join(' '))]));
    assert.deepEqual([read.get(ids[0]!), read.get(ids[2]!), read.get(ids[4]!)], [words(LONG), sent[2], `${NAME} pays by the card **** 1111.`], 'the texts sent, a card by its last four digits');
    const paged = documents(clear).find((line) => line.document === ids[5])!;
    assert.deepEqual(paged.pages.map((page) => words(page.passages.map((row) => row.text ?? '').join(' '))), PAGES, 'a document of pages, each page');
    const table = JSON.stringify(documents(clear).find((line) => line.document === ids[1])!.pages);
    assert.ok([NAME, 'USD 77.20', 'the harbour office', 'USD 31.40'].every((cell) => table.includes(cell)), table);

    const records = await sql<Array<{ name: string; memory_id: string; document_id: string }>>`SELECT t.type_name AS name, m.memory_id, m.document_id FROM core.memories m JOIN core.record_types t
        ON t.project_id = m.project_id AND t.type_id = m.type_id WHERE m.project_id = ${projectId}`;
    assert.ok(records.filter((row) => row.name === BERTH_FEE_TYPE).length === 2 && records.length > 2, 'the fixture: a unit two pages state, and another type\'s');
    const sources = linesOf(masked, 'types.jsonl').flatMap(({ name }) => linesOf(masked, `records/${String(name)}.jsonl`)).flatMap((unit) => {
        const front = Object.values(unit.front as Record<string, Array<{ said_by: Json[] }>>).flat().flatMap((value) => value.said_by);
        return [...front, ...((unit.occurrence as { said_by?: Json[] } | undefined)?.said_by ?? []), ...(unit.history as Json[] | undefined ?? [])];
    });
    assert.deepEqual([...new Set(sources.map((by) => `${(by.id as string[])[1]} ${String(by.document)}`))].sort(), records.map((row) => `${row.memory_id} ${row.document_id}`).sort(),
        'every record, once in its unit or its history, beside the document it was read from');
    const [fee] = linesOf(clear, `records/${BERTH_FEE_TYPE}.jsonl`);
    assert.deepEqual((fee!.history as Array<{ statement: string }>).map((row) => row.statement).sort(), [berthFeePage('USD 120.00', '2026-03-02'), berthFeePage(null, '2026-03-05')].sort());

    const thread = (folder: string) => linesOf(folder, `conversations/${conversationId}.jsonl`).slice(1).map((line) => [line.role, line.text]);
    assert.deepEqual(thread(clear), [['turn', `When does ${NAME} sweep the quay?`], ['answer', 'The quay is swept at dawn.']]);
    assert.match(String(thread(masked)[0]![1]), /^When does \[PERSON_[0-9a-f]{16}\] sweep the quay\?$/u);

    // A key that may not read a thread is refused before anything is read; an export finished takes nothing more.
    const less = await agentOf(['ingest', 'search']);
    const refused = await gb(['export', '--project', projectId, '--out', join(world.home, 'TEST-refused')], less.file);
    assert.ok(refused.status !== 0 && refused.stdout.includes('operation_not_permitted'), refused.stdout + refused.stderr);
    assert.ok(!readdirSync(join(world.home, 'TEST-refused')).includes('manifest.json'), 'unfinished');
    const again = await gb(['export', '--project', projectId, '--out', masked], agent.file);
    assert.ok(again.status !== 0 && again.stdout.includes('finished export'), again.stdout + again.stderr);
});
