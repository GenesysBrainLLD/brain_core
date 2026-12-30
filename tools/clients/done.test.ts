// What a command says it did (apps/cli/src/done.ts), on its stderr: every command by the declaration whose answer is empty, against a core that
// answers it 204 and nothing, and every list by its pages, whose cursor NDJSON leaves out, the CLI in this process with its sessions in a
// stand-in of Linux's keychain (testing/secretTool.ts); and on the real core and the real masker the writes whose Space the working folder's
// manifest chose among several, the local MCP server's among them.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kebab } from '../../apps/cli/src/args.ts';
import { PATTERNS, deletedOf, ofTheSpaceSaid, type Pattern } from '../../apps/cli/src/context.ts';
import { handlerOf, main, ownFlags } from '../../apps/cli/src/main.ts';
import { sessionAccount } from '../../apps/cli/src/store.ts';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { MCP_PROTOCOL_VERSION, OPERATIONS, answersPage, exportClientKey, generateClientKey, type ClientOperation, type OperationId } from '../../packages/sdk/src/index.ts';
import { problemOf } from '../../packages/surface/src/problems.ts';
import { maskerGoneAt } from './testing/documents.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { secretTool } from './testing/secretTool.ts';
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

/** The CLI in this process before a core that answers every request `answer`, and the lines its stderr said past the one that takes the kept session up. */
async function beforeCore(t: TestContext) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-done-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const answer = { status: 204, body: '' };
    const asked: string[] = [];
    const core = createServer((request, response) => {
        asked.push(String(request.url));
        request.resume();
        request.on('end', () => response.writeHead(answer.status, { 'content-type': answer.status === 200 ? 'application/json' : 'application/problem+json' }).end(answer.body));
    });
    await new Promise<void>((resolve) => { core.listen(0, '127.0.0.1', resolve); });
    t.after(() => { core.closeAllConnections(); core.close(); });
    const tool = secretTool(t);
    const path = process.env.PATH;
    process.env.PATH = tool.env.PATH;
    t.after(() => { process.env.PATH = path; });
    const work = join(dir, 'work');
    mkdirSync(work);
    const anchor = join(dir, 'anchor.json');
    writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
    const clientKey = await exportClientKey(await generateClientKey({ extractable: true }));
    const gb = async (argv: readonly string[], env: Readonly<Record<string, string>> = {}) => {
        const said = { out: '', err: '' };
        const status = await main({
            argv, env: { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), TZ: 'UTC', ...env }, cwd: work, platform: 'linux', signal: new AbortController().signal,
            streams: { out: (text) => { said.out += text; }, err: (text) => { said.err += text; } },
            stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (file) => readFileSync(file),
        });
        return { status, out: said.out, lines: said.err.split('\n').filter((line) => line !== '' && !line.endsWith(` is taken up, until ${UNTIL}`)) };
    };
    const connect = `http://127.0.0.1:${(core.address() as AddressInfo).port}`;
    const added = await gb(['profile', 'add', 'TEST', '--endpoint', 'https://test.example', '--connect', connect, '--environment', 'dev', '--issuer', 'https://idp.test.example', '--client-id', 'TEST', '--anchor', anchor]);
    assert.equal(added.status, 0, added.out + added.lines.join('\n'));
    const item = (bearer: string, more: object) => Buffer.from(JSON.stringify({ format: 'gb-credential/1', kind: 'session', bearer, clientKey, expiresAt: UNTIL, ...more }), 'utf8').toString('base64url');
    return {
        gb, answer, asked, key: { GB_API_KEY: `gbk_${'K'.repeat(43)}`, GB_CLIENT_KEY: clientKey },
        /** The two sessions the keychain keeps, put back as a sign-in leaves them. */
        kept: () => {
            tool.put('genesysbrain', sessionAccount('TEST'), item(`gbs_${'D'.repeat(43)}`, { use: 'data' }));
            const bearer = `gbs_${'A'.repeat(43)}`;
            tool.put('genesysbrain/TEST/admin-session', createHash('sha256').update(`gb-admin-session/1\0${bearer}`).digest('hex').slice(0, 32), item(bearer, { use: 'admin', endpoint: 'https://test.example' }));
        },
    };
}

/** An end no clock of a suite reaches. */
const UNTIL = '2099-01-01T00:00:00.000Z';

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
        'gb auth logout': ['gb: the session is ended, and the keychain keeps it no more', 'gb: the administrator\'s session the keychain kept is ended'],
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

// @lesson -- red with a write made in the first of the manifest's Spaces in silence (apps/cli/src/done.ts, chosenFor): what was meant for
// another Space is read by the first one's people, and nothing says where it went. Red too with a command that writes in a Space and is
// neither told here nor refused where its line names none (context.ts, spaceNamed).
test('@lesson each command that writes in a Space, where its line names none and the folder\'s manifest names several, says which it wrote in, the first, and so does the local MCP server\'s ingest in its result; none where the line names it or the manifest names one alone', async (t) => {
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
    const chosen = (run: { readonly stderr: string }) => run.stderr.split('\n').filter((line) => line.includes('written in'));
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
    const line = `gb: written in ${first}, the first of the 2 Spaces this folder's manifest names, since the line names none: --space <spaceId> writes in another`;
    await manifestOf(first, second);
    assert.deepEqual(await wrote(), [[line], [line], [line], [line]], 'the first of two');
    assert.deepEqual(await served({}), [`Written in ${first}, the first of the 2 Spaces the working folder's manifest names, since the call names none: give spaceId to write in another.`]);
    assert.deepEqual([await stopped(2), await stopped(1)], [[line], []], 'stopped at its second page, its first one written; at its first, none');
    assert.deepEqual(await spaceOfAll(), [first], 'the control: where they are');
    assert.deepEqual([await wrote('--space', second), await served({ spaceId: second })], [[[], [], [], []], []], 'the line names it');
    await manifestOf(first);
    assert.deepEqual([await wrote(), await served({})], [[[], [], [], []], []], 'the manifest names one alone');
});
