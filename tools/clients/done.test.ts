// What a command says it did (apps/cli/src/done.ts), on its stderr: every command by the declaration whose answer is empty, against a core that
// answers it 204 and nothing, and every list by its pages, whose cursor NDJSON leaves out, the CLI in this process (testing/beforeCore.ts);
// and on the real core and the real masker the writes whose Space the working folder's manifest chose among several, the local MCP server's
// among them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { kebab } from '../../apps/cli/src/args.ts';
import { PATTERNS, deletedOf, ofTheSpaceSaid, type Pattern } from '../../apps/cli/src/context.ts';
import { handlerOf, ownFlags } from '../../apps/cli/src/main.ts';
import { MANIFEST } from '../../apps/cli/src/profile.ts';
import { MCP_PROTOCOL_VERSION, OPERATIONS, answersPage, type ClientOperation, type OperationId } from '../../packages/sdk/src/index.ts';
import { problemOf } from '../../packages/surface/src/problems.ts';
import { beforeCore } from './testing/beforeCore.ts';
import { maskerGoneAt } from './testing/documents.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { clientsWorld } from './testing/world.ts';

const operationOf = (pattern: Pattern) => OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
const EMPTY = PATTERNS.filter(({ view }) => view.outputs.some(({ kind }) => kind === 'empty'));

/** The id a line names an input of the path by, of the form its operation declares, each digit of it the input's own. */
const idOf = (operation: ClientOperation, name: string): string => {
    const at = operation.inputs.findIndex((input) => input.name === name);
    return String((operation.inputs[at]?.schema as { readonly pattern?: string }).pattern).replaceAll(/[\^$]/g, '').replaceAll(/\[[^\]]+\](?:\{(\d+)\})?/g, (_, count?: string) => String(at + 1).repeat(Number(count ?? 1)));
};

/** A command's line, each id its path takes given by a flag of its own. */
function lineOf(pattern: Pattern): string[] {
    const operation = operationOf(pattern);
    const embedded = pattern.embedded.map((flag) => [flag, ownFlags(pattern)[flag]?.input ?? ''] as const);
    const others = operation.inputs.filter((input) => input.in === 'path' && !embedded.some(([, name]) => name === input.name));
    return [...pattern.words, ...embedded.flatMap(([flag, name]) => [`--${flag}`, idOf(operation, name)]), ...others.flatMap(({ name }) => [`--${kebab(name)}`, idOf(operation, name)])];
}

// @lesson -- red with a command that prints nothing where its answer is empty (apps/cli/src/main.ts, runOperation; commands/chat.ts, remove;
// commands/auth.ts, logout and rotateKey): whoever typed a deletion cannot tell it from a line that did nothing. A command a later release
// answers so with is red here until it says what it did.
test('@lesson each command whose answer is empty, by the declaration, says on its stderr what it did, by the id of the thing and of its Space, or its project; nothing on its stdout, and nothing of the kind where the core refuses it', async (t) => {
    const { gb, answer, key, kept } = await beforeCore(t);
    const said: Record<string, readonly string[]> = {};
    for (const pattern of EMPTY) {
        const { command, session } = pattern.view;
        const line = [...(session === 'admin' ? ['--admin'] : []), ...lineOf(pattern)];
        Object.assign(answer, { status: 204, body: '' });
        kept();
        const run = await gb(line, session === null ? key : {});
        assert.deepEqual([run.status, run.out], [0, ''], `${command}: ${run.lines.join('\n')}${run.out}`);
        said[command] = run.lines;
        Object.assign(answer, { status: 403, body: JSON.stringify(problemOf('operation_not_permitted')) });
        kept();
        const refused = await gb(line, session === null ? key : {});
        assert.equal(refused.status, 4, command);
        assert.deepEqual(refused.lines.filter((one) => run.lines.includes(one)), [], `${command}: refused, and it says it did it`);
    }
    // Each digit of an id its place on the path: its project's 1, its Space's 2, a conversation's 3.
    const [project, space] = [`prj_${'1'.repeat(24)}`, `space_${'2'.repeat(24)}`];
    assert.deepEqual(said, {
        'gb apps delete': [`gb: the app app_${'2'.repeat(24)} of the project ${project} is deleted`],
        'gb auth logout': ['gb: the administrator\'s session is ended, and the keychain keeps it no more', 'gb: the session is ended, and the keychain keeps it no more'],
        'gb auth rotate-key': ['gb: the session\'s key is rotated: the keychain keeps the new one, and the old one proves the session no more'],
        'gb chat delete': [`gb: the conversation conv_${'3'.repeat(24)} of the Space ${space} is deleted`],
        'gb chat delete --message <messageId>': [`gb: the message ${'4'.repeat(32)} of the conversation conv_${'3'.repeat(24)} of the Space ${space} is deleted`],
        'gb closing-grants delete': [`gb: the closing grant grt_${'2'.repeat(24)} of the project ${project} is deleted`],
        'gb documents delete': [`gb: the document doc_${'3'.repeat(32)} of the Space ${space} is deleted`],
        'gb end-users delete': [`gb: the end user eu_${'2'.repeat(24)} of the project ${project} is deleted`],
        'gb keys revoke': [`gb: the key key_${'2'.repeat(24)} of the project ${project} is revoked`],
        'gb projects delete': [`gb: the project ${project} is deleted`],
        'gb spaces delete': [`gb: the Space ${space} of the project ${project} is deleted`],
    });
});

// @lesson -- red with a page of a list in NDJSON that ends in silence (apps/cli/src/done.ts, sayNextPage): twenty-five keys a line each, and
// nothing that says there are more. Red too with a cursor that its shell parts in two words, or that another flag than its own asks for.
test('@lesson each list printed an item a line, by the declaration, says on its stderr in NDJSON that it goes on, by the flag that asks for its next page, which the core is then asked for; nothing of its last page, nor in the formats that print the cursor; a list with a last line of its own has it there', async (t) => {
    const { gb, answer, asked, key, kept } = await beforeCore(t);
    const lists = PATTERNS.filter((pattern) => answersPage(operationOf(pattern)));
    const plain = lists.filter((pattern) => handlerOf(pattern) === undefined);
    // Each of these prints its cursor among its page's other members, on its last line: their own suites read it there (cliClear.test.ts).
    assert.deepEqual(lists.filter((pattern) => !plain.includes(pattern)).map(({ view }) => view.command), ['gb chat history', 'gb chat history --clear', 'gb identities list']);
    assert.ok(plain.length >= 8, plain.map(({ view }) => view.command).join(', '));
    const cursor = 'TEST \'cursor\'';
    for (const pattern of plain) {
        const { command } = pattern.view;
        const run = (format: string, nextCursor: string | null, ...more: string[]) => {
            Object.assign(answer, { status: 200, body: JSON.stringify({ data: [], nextCursor }) });
            kept();
            return gb([...lineOf(pattern), '--format', format, ...more], pattern.view.session === null ? key : {});
        };
        const page = await run('ndjson', cursor);
        assert.deepEqual([page.status, page.out, page.lines], [0, '', [`gb: the list goes on: --cursor 'TEST '\\''cursor'\\''' asks for its next page, --all for all of it`]], command);
        const last = await run('ndjson', null, '--cursor', cursor);
        assert.deepEqual([last.status, last.out, last.lines, new URL(asked.at(-1)!, 'http://core').searchParams.get('cursor')], [0, '', [], cursor], `${command}: its next page, the last`);
        for (const format of ['json', 'text']) {
            const whole = await run(format, cursor);
            assert.deepEqual([whole.status, whole.out.includes('TEST'), whole.lines], [0, true, []], `${command}, ${format}`);
        }
    }
});

// @lesson -- red with a write sent to the first of the manifest's Spaces in silence (apps/cli/src/done.ts, chosenFor): what was meant for
// another Space is read by the first one's people, and nothing says where it went. Red too with a memory said written while its job waits in
// its queue; with one Space named twice taken for two; and with a command that writes in a Space and is neither told here nor refused where
// its line names none (context.ts, spaceNamed).
test('@lesson each command that writes in a Space, where its line names none and the folder\'s manifest names several, says which it went to, the first, and so does the local MCP server\'s ingest in its result, in the same words; none where the line names it or the manifest names one alone, once or twice', async (t) => {
    const writes = PATTERNS.filter((pattern) => {
        const operation = operationOf(pattern);
        return !operation.safe && operation.inputs.some((input) => input.name === 'spaceId' && input.required) && deletedOf(operation) !== 'spaceId' && !ofTheSpaceSaid(operation);
    });
    assert.deepEqual(writes.map(({ view }) => view.command), ['gb chat new', 'gb chat send', 'gb memories ingest'], 'a command that writes in a Space, none of these');
    const world = await clientsWorld(t);
    const { projectId, appId, spaceId: first, person } = await personMakesWorkspace(world);
    const second = ok<{ spaceId: string }>(await world.gb(['--admin', '--no-keep', 'spaces', 'create', 'TEST-second'], person), 'a second Space').spaceId;
    const document = join(world.home, 'document.json');
    writeFileSync(document, JSON.stringify({ pages: ['Zorabel Nuvvik signed the lease.', 'Ostrava Freight pays it.'] }));
    const manifestOf = async (...spaces: string[]) => {
        ok(await world.gb(['init', '--project', projectId, '--app', appId, ...spaces.flatMap((space) => ['--space', space]), '--force'], person), `the manifest of ${spaces.length}`);
    };
    const chosen = (run: { readonly stderr: string }) => run.stderr.split('\n').filter((line) => /went to|written in/u.test(line));
    /** What each write says, and where it stands at the core, its line with `flags`. */
    const wrote = async (...flags: string[]) => {
        const made = await world.gb(['chat', 'new', ...flags], person);
        const { conversationId } = ok<{ conversationId: string }>(made, 'gb chat new');
        const sent = await world.gb(['chat', 'send', conversationId, '--want', 'rows', '--file', '-', ...flags], { ...person, stdin: 'Who signed the lease?' });
        ok(sent, 'gb chat send');
        const said = await world.gb(['memories', 'ingest', '--content', `TEST ${flags.join(' ')} ${Math.random()}`, ...flags], person);
        ok(said, 'gb memories ingest');
        const pages = await world.gb(['memories', 'ingest', '--document', document, ...flags], person);
        ok(pages, 'gb memories ingest --document');
        return [made, sent, said, pages].map(chosen);
    };
    /** The texts of the MCP server's result of an ingest, past the answer itself. */
    const served = async (args: object) => {
        const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'genesysbrain_ingest', arguments: { content: `TEST ${Math.random()}`, ...args },
            _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} } } };
        const { child, done } = world.start(['mcp', 'serve'], person);
        const answered = new Promise((resolve) => { child.stdout!.once('data', resolve); });
        child.stdin!.write(`${JSON.stringify(call)}\n`);
        await answered;
        child.stdin!.end();
        const run = await done;
        const { result } = JSON.parse(run.stdout) as { readonly result: { readonly isError?: boolean; readonly content: ReadonlyArray<{ readonly type: string; readonly text: string }>; readonly structuredContent: unknown } };
        assert.deepEqual([result.isError, result.content[0]?.type, JSON.parse(result.content[0]?.text ?? '')], [undefined, 'text', result.structuredContent], run.stdout + run.stderr);
        return result.content.slice(1).map(({ text }) => text);
    };
    /** What a document of two pages says whose run stops at one of them, the masker away. */
    const stopped = async (page: number) => {
        const pages = join(world.home, `stopped-${page}.json`);
        writeFileSync(pages, JSON.stringify({ pages: [`TEST ${page}: Ada met Charles.`, 'TEST: in London.'] }));
        const back = maskerGoneAt(world, world.calls.mask + page);
        const run = await world.gb(['--no-retry', 'memories', 'ingest', '--document', pages], person);
        back();
        assert.equal(run.status, 7, run.stdout + run.stderr);
        return chosen(run);
    };
    const spaceOfAll = async () => [...new Set((await world.h.scratch.sql<Array<{ cluster_id: string }>>`SELECT cluster_id FROM core.ingest_jobs WHERE kind = 'page'`).map((row) => row.cluster_id))];
    const went = (another: string) => `it went to ${first}, the first of the 2 Spaces the working folder's manifest names, since no Space was named: ${another} names another`;
    const line = `gb: ${went('--space <spaceId>')}`;
    await manifestOf(first, second);
    assert.deepEqual(await wrote(), [[line], [line], [line], [line]], 'the first of two');
    assert.deepEqual(await served({}), [went('spaceId')]);
    const waiting = await world.h.scratch.sql<Array<{ state: string }>>`SELECT DISTINCT state FROM core.ingest_jobs WHERE kind = 'page'`;
    assert.ok(waiting.length > 0 && waiting.every(({ state }) => state !== 'succeeded'), 'the control: said while every memory still waits, no worker there');
    assert.deepEqual([await stopped(2), await stopped(1)], [[line], []], 'stopped at its second page, its first one written; at its first, none');
    assert.deepEqual(await spaceOfAll(), [first], 'the control: where they are');
    assert.deepEqual([await wrote('--space', second), await served({ spaceId: second })], [[[], [], [], []], []], 'the line names it');
    await manifestOf(first);
    assert.deepEqual([await wrote(), await served({})], [[[], [], [], []], []], 'the manifest names one alone');
    // One named twice, which gb init refuses, and a hand that writes the file does not.
    const file = join(world.workdir, MANIFEST);
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')) as object, spaces: [first, first] }));
    assert.deepEqual([await wrote(), await served({})], [[[], [], [], []], []], 'the manifest names one, twice');
});
