// `gb chat new` and `gb chat send`: a conversation made through the CLI in the manifest's Space with an agent's key, and its turns sealed
// by the SDK under the call's reply key, as an agent's script runs them -- the turn read from a file or the stdin alone, never from the
// arguments `ps` shows; the reply printed as the SDK opened it and held it to its schema, as `gb search` prints its own, asked in clear
// each value beside its tag; a turn named by its key the same turn in a run again. Names are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { familyExits } from '../../packages/masker-wire/src/index.ts';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { OPERATIONS, Secret } from '../../packages/sdk/src/index.ts';
import { FORGET_LEFT_OUT_STEP } from '../../packages/surface/src/index.ts';
import { parseFlags } from '../../apps/cli/src/args.ts';
import { send as chatSend } from '../../apps/cli/src/commands/chat.ts';
import { describeCommand } from '../../apps/cli/src/commands/describe.ts';
import { PATTERNS, flagsOf } from '../../apps/cli/src/context.ts';
import { ownFlags } from '../../apps/cli/src/main.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { NAMES, ORG, PAGE, PERSON_NAME, TURNS, heldClear, heldGone, heldMasked, heldShut, historyRelease, historyScript, type Message } from './testing/historyTurns.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { PERSON, clientsWorld } from './testing/world.ts';

/** A reply rendered and sealed for its reader: a turn asked in clear where no level forbids a family. */
const CLEAR_RENDERED = Object.freeze({
    requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: familyExits({ forbidden: [], key: null, app: null, host: null }),
});

type Turn = {
    readonly conversationId: string; readonly message: string; readonly data: ReadonlyArray<Record<string, unknown>>; readonly partial: boolean;
    readonly presentation: Record<string, unknown>; readonly answer?: Record<string, unknown>;
};

const pattern = (command: string) => PATTERNS.find((p) => p.view.command === command)!;

/** How the CLI reads `args` as the flags of `gb chat send`: what it gave, or the refusal's detail. */
function read(args: readonly string[]): Map<string, unknown> | string {
    try {
        return parseFlags(args, flagsOf(OPERATIONS.sendMessage, ownFlags(pattern('gb chat send')))).flags;
    } catch (error) {
        return String((error as { detail?: unknown }).detail);
    }
}

// @lesson -- red with `gb chat send` reading its turn as its operation's input (apps/cli/src/context.ts, flagsOf; commands/chat.ts): the
// turn stands in the process's arguments, which `ps` shows every user of the machine, and a name marked with a comma reaches the masker as two.
test('@lesson `gb chat send` takes no turn from its arguments: `--text` is no flag of the command, refused as its line is read; --file reads the turn, and --clear marks a name a flag at a time, its commas kept', () => {
    assert.equal(read(['--text', 'Did Merovia Vensel sign?']), 'the argument at place 0, from 0, is no flag of this command');
    assert.equal(read(['--file', '-', '--text', 'Did Merovia Vensel sign?']), 'the argument at place 2, from 0, is no flag of this command');
    const flags = read(['--file', '-', '--want', 'answer', '--clear', 'Merovia Vensel', '--clear', 'Halden, Inc.']);
    assert.ok(typeof flags !== 'string', String(flags));
    assert.deepEqual([flags.get('file'), flags.get('want'), flags.get('clear')], ['-', 'answer', ['Merovia Vensel', 'Halden, Inc.']]);
});

// @lesson -- red with `gb chat send`'s help made of its operation's inputs alone (apps/cli/src/commands/describe.ts, describeCommand): it
// names a `--text` the command does not read, and no flag gives the turn.
test('@lesson the help of `gb chat new`, `gb chat list`, `gb chat send`, `gb chat history` and `gb chat forget` is their operations\': each its summary and its arguments; the turn\'s argument given with --file, no `--text` among the flags, every argument\'s flag one of its flags; --clear among the history\'s', () => {
    for (const [command, operationId] of [['gb chat new', 'createConversation'], ['gb chat list', 'listConversations'], ['gb chat send', 'sendMessage'], ['gb chat history', 'readMaskedHistory'],
        ['gb chat history --clear', 'readHistory'], ['gb chat forget', 'forgetFacts']] as const) {
        const described = describeCommand(pattern(command), ownFlags(pattern(command))) as {
            readonly operationId: string; readonly summary: string; readonly arguments: ReadonlyArray<{ readonly name: string; readonly flag: string | null }>; readonly flags: readonly string[];
        };
        assert.deepEqual([described.operationId, described.summary], [operationId, OPERATIONS[operationId].summary], command);
        assert.ok(described.summary.length > 0, `${command}: a summary`);
        assert.deepEqual(described.arguments.filter((a) => a.flag === null || !described.flags.includes(a.flag.slice(2))), [], `${command}: each argument's flag, a flag of the command`);
    }
    const send = describeCommand(pattern('gb chat send'), ownFlags(pattern('gb chat send'))) as { readonly arguments: ReadonlyArray<{ readonly name: string; readonly flag: string | null }>; readonly flags: readonly string[] };
    assert.deepEqual([send.flags.includes('text'), send.flags.includes('file'), send.arguments.find((a) => a.name === 'text')?.flag], [false, true, '--file']);
    const history = describeCommand(pattern('gb chat history'), ownFlags(pattern('gb chat history'))) as { readonly flags: readonly string[] };
    assert.deepEqual(['clear', 'limit', 'cursor', 'all'].map((flag) => history.flags.includes(flag)), [true, true, true, true], 'the history\'s flags');
});

// @lesson -- red with a turn's reply read as no rendering answers it (packages/client/src/rendering.ts): asked in clear, the masker's
// frame refused as not for its result; with NDJSON printing a turn's rows alone (output.ts, printResult; commands/chat.ts): no line names
// the conversation, the turn or the presentation; and with a turn named by its key minted anew each run (commands/chat.ts, turnIdFor):
// the run again refused as the key's reuse.
test('@lesson `gb chat new` and `gb chat send` on the real core with an agent\'s key: the conversation in the manifest\'s Space; the turn read from the stdin or a file, masked once, its rows masked as stored; NDJSON the rows a line each, the answer on a line of its own, then the conversation, the turn, what it remembered, partial and the presentation; asked in clear, the values beside their tags in JSON and in their places in text; the turn named by its key answered as first in a run again, its rows read again, another turn under the key refused', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { spaceId, agent } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    type Made = { conversationId: string; spaceId: string; private: boolean; offRecord: boolean };
    const made = ok<Made>(await world.gb(['chat', 'new'], agent), 'gb chat new');
    assert.match(made.conversationId, /^conv_[a-f0-9]{24}$/u);
    assert.deepEqual([made.spaceId, made.private, made.offRecord], [spaceId, false, false], 'in the manifest\'s Space, its choices the defaults');
    const chosen = ok<Made>(await world.gb(['chat', 'new', '--private', '--off-record'], agent), 'gb chat new --private --off-record');
    assert.deepEqual([chosen.private, chosen.offRecord, chosen.conversationId === made.conversationId], [true, true, false], 'another, of its choices');
    const conversation = made.conversationId;
    // The key's operations hold no history, which the list asks as a thread does.
    const unlisted = await world.gb(['chat', 'list'], agent);
    assert.ok(unlisted.status !== 0 && unlisted.stdout.includes('operation_not_permitted'), unlisted.stdout + unlisted.stderr);
    const asking = { ...agent, stdin: 'What did Orsolya Thrennick sign?' };

    const rows = ok<Turn>(await world.gb(['chat', 'send', conversation, '--file', '-', '--want', 'rows'], asking), 'gb chat send');
    assert.deepEqual([rows.conversationId, rows.partial, rows.presentation, rows.answer], [conversation, false, { requested: 'masked', effective: 'masked' }, undefined]);
    assert.match(rows.message, /^[0-7][a-f0-9]{31}$/u, 'the turn\'s own id, a client\'s memory id');
    assert.match(String(rows.data[0]?.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot\.$/u);
    assert.equal(world.calls.turn, 1, 'the turn masked by the masker, once');
    const file = join(world.home, 'turn.txt');
    writeFileSync(file, 'What did Orsolya Thrennick sign?');
    const filed = ok<Turn>(await world.gb(['chat', 'send', conversation, '--file', file, '--want', 'rows'], agent), 'gb chat send --file <path>');
    assert.deepEqual(filed.data.map((row) => row.text), rows.data.map((row) => row.text), 'the same rows, the turn read from a file');

    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${person} signed the lease.`, [1])) } : undefined);
    const lines = await world.gb(['--format', 'ndjson', 'chat', 'send', conversation, '--file', '-', '--want', 'answer'], asking);
    assert.equal(lines.status, 0, lines.stdout + lines.stderr);
    const printed = lines.stdout.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.ok(printed.length >= 3 && printed.slice(0, -2).every((row) => typeof row.text === 'string'), lines.stdout);
    assert.equal((printed.at(-2)?.answer as { text?: unknown } | undefined)?.text, `${person} signed the lease.`, 'the answer on a line of its own');
    const last = printed.at(-1) as Partial<Turn>;
    assert.deepEqual([Object.keys(last).sort(), last.conversationId, last.presentation, (last as { memory?: unknown }).memory],
        [['conversationId', 'memory', 'message', 'partial', 'presentation'], conversation, { requested: 'masked', effective: 'masked' }, { offered: true, remembered: [] }],
        'the conversation, the turn, what it remembered, partial and the presentation');

    const clear = ok<Turn>(await world.gb(['chat', 'send', conversation, '--file', '-', '--want', 'answer', '--consent', 'clear'], asking), 'gb chat send --consent clear');
    assert.deepEqual(clear.presentation, CLEAR_RENDERED);
    assert.deepEqual([clear.data[0]?.values, clear.answer?.values], [[{ tag: person, value: 'Orsolya Thrennick' }], [{ tag: person, value: 'Orsolya Thrennick' }]], 'each value beside its tag');
    const text = await world.gb(['--format', 'text', 'chat', 'send', conversation, '--file', '-', '--want', 'answer', '--consent', 'clear'], asking);
    assert.equal(text.status, 0, text.stdout + text.stderr);
    assert.equal(text.stdout.split('\n')[0], 'answer: Orsolya Thrennick signed the lease.', text.stdout);
    assert.ok(text.stdout.includes('"text":"Orsolya Thrennick signed the lease of the TEST depot."') && !text.stdout.includes('"values"'), `text: each value in its place: ${text.stdout}`);

    const key = randomUUID();
    const keyed = ['chat', 'send', conversation, '--file', '-', '--want', 'rows', '--idempotency-key', key];
    const first = ok<Turn>(await world.gb(keyed, asking), 'gb chat send --idempotency-key');
    const again = ok<Turn>(await world.gb(keyed, asking), 'gb chat send --idempotency-key, a run again');
    assert.ok(first.data.length > 0, 'the control: its rows found');
    assert.deepEqual([again.message, again.data], [first.message, first.data], 'the same turn, answered as first: its rows read again');
    const other = await world.gb(keyed, { ...agent, stdin: 'TEST: another turn under the same key.' });
    assert.ok(other.status === 6 && other.stdout.includes('idempotency_key_reused'), other.stdout + other.stderr);
    // A gesture beside the same words under the key is another turn; sealed, its fact is the core's to look up: one of no conversation of its, refused.
    const fact = `8${'e'.repeat(31)}`;
    const gestured = await world.gb([...keyed, '--publish', fact], asking);
    assert.ok(gestured.status === 6 && gestured.stdout.includes('idempotency_key_reused'), gestured.stdout + gestured.stderr);
    const named = await world.gb(['chat', 'send', conversation, '--file', '-', '--want', 'rows', '--publish', fact], asking);
    assert.ok(named.status !== 0 && named.stdout.includes('fact_not_found'), named.stdout + named.stderr);
    const [written] = await world.h.scratch.sql<Array<{ turns: number }>>`SELECT count(*)::int AS turns FROM core.conversation_messages WHERE role = 'turn'`;
    assert.equal(written!.turns, 6, 'six turns written, the run again and the turn refused none');
});

// @lesson -- red with `gb chat history` read as no command of its own (apps/cli/src/commands/chat.ts, history; packages/sdk/src/client.ts,
// the history's header): --clear read masked, its page refused or paged again from its start, or another's conversation read.
test('@lesson `gb chat history` and `gb chat history --clear` on the real core with an agent\'s key, four turns sent by `gb chat send`: its thread page by page, masked as it keeps it, --all every message once in NDJSON; --clear each value beside its tag, the computed one, both released answers opened and what each marked turn kept; the levels shut, presented masked; its page deleted, every answer resting on it retired; another app\'s conversation read as none; the app\'s own listed, page by page; a key that lost its Space reads none', async (t) => {
    const world = await clientsWorld(t, { double: NAMES, release: historyRelease() });
    const { agent, projectId, spaceId, keyId } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat', 'history'] });
    await releaseNames(world.h.scratch, projectId);
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', PAGE], agent), 'gb memories ingest');
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; text: string }>>`SELECT document_id, text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    const tags = { person: tag('PERSON'), org: tag('ORGANIZATION'), amount: tag('AMOUNT') };
    world.model.script = historyScript(tags);
    const conversation = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new').conversationId;
    for (const turn of TURNS) {
        ok(await world.gb(['chat', 'send', conversation, '--file', '-', '--want', turn.want, ...(turn.marked ? ['--clear', ORG, '--consent', 'clear'] : [])], { ...agent, stdin: turn.text }), turn.text);
    }
    type Page = { readonly data: readonly Message[]; readonly nextCursor: string | null };
    const lines = async (args: readonly string[]) => {
        const run = await world.gb(['--format', 'ndjson', 'chat', 'history', conversation, ...args, '--all'], agent);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        return run.stdout.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Message);
    };
    const first = ok<Page>(await world.gb(['chat', 'history', conversation, '--limit', '3'], agent), 'gb chat history');
    assert.deepEqual([first.data.map((m) => m.position), first.nextCursor], [[1, 2, 3], '3'], 'its first page, its cursor its last message\'s place');
    const next = ok<Page>(await world.gb(['chat', 'history', conversation, '--limit', '3', '--cursor', '3'], agent), 'gb chat history --cursor');
    assert.deepEqual([next.data.map((m) => m.position), next.nextCursor], [[4, 5, 6], '6']);
    heldMasked(await lines(['--limit', '3']), 'masked, --all');
    const clearFirst = ok<Page>(await world.gb(['chat', 'history', conversation, '--clear', '--limit', '3'], agent), 'gb chat history --clear --limit');
    assert.deepEqual([clearFirst.data.map((m) => m.position), clearFirst.nextCursor], [[1, 2, 3], '3']);
    heldClear(await lines(['--clear', '--limit', '3']), tags, 'in clear, --all');
    const clearOf = async () => ok<Page>(await world.gb(['chat', 'history', conversation, '--clear'], agent), 'gb chat history --clear').data;
    heldClear(await clearOf(), tags, 'in clear, one page');

    // The levels shut, then the page deleted under the person's administration.
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${projectId} AND family = 'ORGANIZATION'`;
    heldShut(await clearOf(), 'the levels shut');
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'on_request' WHERE project_id = ${projectId} AND family = 'ORGANIZATION'`;
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    await admin.deleteDocument({ projectId, spaceId, documentId: passage!.document_id });
    heldGone(await clearOf(), tags, 'its page deleted');

    // Another app's conversation in the same Space, made through the SDK under the person's administration: read as none.
    const app = await admin.createApp({ projectId, name: 'TEST-other-agent', kind: 'agent' });
    if (!('appId' in app)) throw new Error('a dry run where an app was asked');
    const clientKey = await generateClientKey();
    const issued = await admin.createKey({ projectId, appId: String(app.appId), spaces: [spaceId], operations: ['chat'], clientKey });
    if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    const { conversationId: theirs } = await world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey }).createConversation({ projectId, spaceId });
    for (const args of [[theirs], [theirs, '--clear']]) {
        const read = await world.gb(['chat', 'history', ...args], agent);
        assert.ok(read.status !== 0 && read.stdout.includes('conversation_not_found'), read.stdout + read.stderr);
    }
    // The app's own conversations listed, another's not: this thread with the place of its last message, then one with none; --all a line each, page by page.
    const empty = ok<{ conversationId: string }>(await world.gb(['chat', 'new', '--private'], agent), 'gb chat new --private').conversationId;
    type Listed = { readonly conversationId: string; readonly private: boolean; readonly lastPosition: number };
    const own = ok<{ readonly data: readonly Listed[]; readonly nextCursor: string | null }>(await world.gb(['chat', 'list'], agent), 'gb chat list');
    const last = (await lines([])).at(-1)!.position;
    assert.deepEqual([own.data.map((c) => [c.conversationId, c.private, c.lastPosition]), own.nextCursor],
        [[[conversation, false, last], [empty, true, 0]].sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)), null]);
    const walked = await world.gb(['--format', 'ndjson', 'chat', 'list', '--limit', '1', '--all'], agent);
    assert.deepEqual(walked.stdout.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Listed), own.data, walked.stderr);
    // A key that lost the Space reads none of it.
    await world.h.scratch.sql`UPDATE core.api_keys SET space_ids = ${['space_' + '0'.repeat(24)]}::text[] WHERE key_id = ${keyId}`;
    for (const args of [[conversation], [conversation, '--clear']]) {
        const read = await world.gb(['chat', 'history', ...args], agent);
        assert.ok(read.status !== 0 && read.stdout.includes('not_a_member') && !read.stdout.includes(PERSON_NAME), read.stdout + read.stderr);
    }
});

// @lesson -- red with a fact the chat remembered read otherwise than any memory through a client (services/core/src/http/turnRoute.ts, the
// facts as the masked ingest writes a memory): `gb search` misses it, or reads it as no speaker's or of no source; red with the SDK sending
// no zone (packages/sdk/src/client.ts, call): the fact's receipt's zone none where the CLI ran in Tokyo.
test('@lesson a fact `gb chat send` remembered, its stages run, is read through the client as any memory: `gb search` finds it, said by the agent that asked, masked as stored', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const conversation = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new').conversationId;
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten(`${person} signed the lease.`, [1], [{ fact: `${person} keeps the keys of the TEST depot.`, said: [`${person} keeps the keys of the TEST depot`] }])) } : undefined);
    const turn = ok<Turn & { memory: { remembered: Array<{ memoryId: string; text: string }> } }>(await world.gb(['chat', 'send', conversation, '--file', '-', '--want', 'answer'],
        { ...agent, env: { ...agent.env, TZ: 'Asia/Tokyo' }, stdin: 'Orsolya Thrennick keeps the keys of the TEST depot. Remember it.' }), 'gb chat send');
    assert.equal(turn.memory.remembered.length, 1, 'the control: one fact remembered');
    const [kept] = await world.h.scratch.sql<Array<{ zone: number | null }>>`SELECT r.zone FROM core.document_receipts r JOIN core.documents d USING (project_id, document_id)
        WHERE d.source_doc = ${`mem_${turn.memory.remembered[0]!.memoryId}`}`;
    assert.equal(kept?.zone, 540, 'the turn\'s zone, the machine\'s, run in Tokyo');
    await worker.ended(6);
    type Found = { data: Array<{ text: string; source: string; speaker: string; mine: boolean }> };
    const found = ok<Found>(await world.gb(['search', '--file', '-'], { ...agent, stdin: 'Who keeps the keys of the TEST depot?' }), 'gb search');
    const fact = found.data.find((row) => row.text === turn.memory.remembered[0]!.text);
    assert.ok(fact !== undefined, `the fact among the rows: ${JSON.stringify(found.data.map((r) => r.text))}`);
    assert.deepEqual([fact.source, fact.speaker, fact.mine], ['said', 'agent', true], 'said, by the agent that asked');
});

// @lesson -- red with `gb chat delete` read as no command of its own, or its --message read as no turn's (apps/cli/src/commands/chat.ts, remove;
// context.ts, inputsOf): the conversation deleted where its turn was asked, or nothing deleted.
test('@lesson `gb chat delete <conversationId> --message <messageId>` deletes the turn alone, the thread read again without it; `gb chat delete <conversationId>` the conversation, read as none after; with nothing named, a usage error and no request', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world, { operations: ['chat', 'history'] });
    const conversation = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new').conversationId;
    for (const text of ['Who signed the lease?', 'And when?']) ok(await world.gb(['chat', 'send', conversation, '--file', '-', '--want', 'rows'], { ...agent, stdin: text }), text);
    const thread = async () => ok<{ readonly data: readonly Message[] }>(await world.gb(['chat', 'history', conversation], agent), 'gb chat history').data.map((m) => m.position);
    assert.deepEqual(await thread(), [1, 2], 'the control: two turns of rows');
    const [{ family_id: first }] = await world.h.scratch.sql<Array<{ family_id: string }>>`SELECT family_id FROM core.conversation_messages
        WHERE conversation_id = ${conversation} AND position = 1`;
    const answered = world.h.answered.length;
    const none = await world.gb(['chat', 'delete'], agent);
    assert.deepEqual([none.status, (JSON.parse(none.stdout) as { code?: string }).code, world.h.answered.length - answered], [2, 'usage', 0], 'nothing named: refused before any request');
    const turn = await world.gb(['chat', 'delete', conversation, '--message', first], agent);
    assert.equal(turn.status, 0, turn.stdout + turn.stderr);
    assert.deepEqual(await thread(), [2], 'its turn deleted, the thread read again without it');
    const whole = await world.gb(['chat', 'delete', conversation], agent);
    assert.equal(whole.status, 0, whole.stdout + whole.stderr);
    const gone = await world.gb(['chat', 'history', conversation], agent);
    assert.ok(gone.status !== 0 && gone.stdout.includes('conversation_not_found'), gone.stdout + gone.stderr);
});

// @lesson -- red with `gb chat send` deleting what its turn's model names forgotten, or `gb chat forget` read as no command of its own (the
// surface's x-gb-cli; apps/cli/src/context.ts, inputsOf): a fact gone with no confirmation, or none deleted where its asker confirms it.
test('@lesson a fact `gb chat send` remembered, then asked forgotten: its reply proposes it and nothing is deleted; `gb chat forget <conversationId> <messageId> --ids` confirms it, the fact deleted with the answer of another thread resting on it', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat'] });
    const worker = await world.worker(t);
    const said = 'the TEST depot keys hang by the stove';
    const conversation = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new').conversationId;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [], [{ fact: 'The TEST depot keys hang by the stove.', said: [said] }])) } : undefined);
    const kept = ok<Turn & { memory: { remembered: Array<{ memoryId: string }> } }>(await world.gb(['chat', 'send', conversation, '--file', '-', '--want', 'answer'],
        { ...agent, stdin: `Remember that ${said}.` }), 'gb chat send');
    assert.equal(kept.memory.remembered.length, 1, JSON.stringify(kept.memory));
    const fact = kept.memory.remembered[0]!.memoryId;
    await worker.ended(3);
    // Another thread whose answer rests on the fact, its row.
    const other = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new').conversationId;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('By the stove.', [1])) } : undefined);
    ok(await world.gb(['chat', 'send', other, '--file', '-', '--want', 'answer'], { ...agent, stdin: 'Where do the TEST depot keys hang?' }), 'gb chat send');
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Proposed.', [], [], [fact])) } : undefined);
    const asked = ok<Turn & { message: string; memory: { forget?: Array<{ id: string; forgetBy: string }> } }>(await world.gb(['chat', 'send', conversation, '--file', '-', '--want', 'answer'],
        { ...agent, stdin: 'Forget where the TEST depot keys hang.' }), 'gb chat send');
    assert.deepEqual(asked.memory.forget?.map((p) => [p.id, p.forgetBy]), [[fact, 'you']], 'proposed, its asker\'s to forget');
    const documents = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.documents WHERE source_doc = ${`mem_${fact}`}`)[0]!.n;
    assert.equal(await documents(), 1, 'nothing deleted by the turn');
    const confirmed = ok<{ forgotten: string[]; notForgotten: unknown[] }>(await world.gb(['chat', 'forget', conversation, asked.message, '--ids', fact], agent), 'gb chat forget');
    assert.deepEqual(confirmed, { forgotten: [fact], notForgotten: [] });
    assert.equal(await documents(), 0, 'confirmed: deleted');
    const [rested] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${other} AND role = 'answer'`;
    assert.equal(rested!.text, RETIRED_NOTES.deleted, 'the other thread\'s answer resting on it retired');
});

/** `gb chat send` as the CLI runs it once its line is read, in `format`, the stdin holding the turn, the SDK a double answering `reply`: the stdout's lines. */
async function sentIn(format: 'json' | 'text', reply: unknown): Promise<string[]> {
    const operation = OPERATIONS.sendMessage;
    const lines: string[] = [];
    const parsed = parseFlags(['conv_TEST', '--file', '-', '--want', 'answer'], flagsOf(operation, chatSend.flags));
    const ctx = {
        format, globals: new Map(), manifest: { project: 'prj_TEST', spaces: ['space-TEST'] },
        io: { cwd: '/', streams: { out: (text: string) => { lines.push(...text.split('\n').filter((line) => line !== '')); }, err: () => {} }, stdin: async () => 'TEST Forget the huts.',
            read: () => { throw new Error('TEST: no file is read'); } },
    };
    const line = { pattern: pattern('gb chat send'), operation, parsed };
    const prepared = await chatSend.prepare!(ctx as never, line);
    await chatSend.run(ctx as never, { ...line, client: { call: async () => reply }, options: { signal: new AbortController().signal, answered: () => {} }, status: () => 200 } as never, prepared);
    return lines;
}

// @lesson -- red with `gb chat send` in text leaving what its answer left out of what it proposes forgotten inside its memory's one line
// (commands/chat.ts, send): past thousands proposed, a person reads neither how many it left out nor the next step.
test('@lesson `gb chat send` in text says on lines of their own, after the reply, how many documents its answer left out of what it proposes forgotten and the next step; JSON keeps them in its memory; none left out, nothing said', async () => {
    const memory = { offered: true, remembered: [], forget: [{ id: `doc_${'1'.repeat(32)}`, text: 'TEST west hut', forgetBy: 'you' }] };
    const leftOut = { forgetLeftOut: { count: 12, nextStep: FORGET_LEFT_OUT_STEP } };
    const reply = (over: Record<string, unknown>) => ({ conversationId: 'conv_TEST', message: `0${'a'.repeat(31)}`, data: [], partial: false, presentation: CLEAR_RENDERED,
        memory: { ...memory, ...over } });
    assert.deepEqual((await sentIn('text', reply(leftOut))).slice(-2), ['forget left out: 12', `next step: ${FORGET_LEFT_OUT_STEP}`]);
    const json = await sentIn('json', reply(leftOut));
    assert.deepEqual([json.length, (JSON.parse(json[0]!) as { readonly memory: unknown }).memory], [1, { ...memory, ...leftOut }], 'JSON: one value, its memory saying them');
    const none = await sentIn('text', reply({}));
    assert.deepEqual([none.some((l) => l.startsWith('forget left out')), none.some((l) => l.startsWith('next step')), none.some((l) => l.startsWith('memory: '))], [false, false, true],
        'none left out: nothing said past its memory');
});
