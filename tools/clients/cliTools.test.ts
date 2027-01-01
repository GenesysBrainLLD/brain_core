// `gb tools <tool>`: an opened tool through the CLI, as an agent's script runs it -- the agent's key, the manifest's project and
// Space, the call read from a file or the stdin alone as one JSON object, never from the arguments `ps` shows, no member of it a flag --,
// sealed by the SDK under the call's reply key, the reply printed as the SDK opened it in each format. Names are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OPENED_TOOL_NAMES, OPENED_TOOLS, toolOperationId } from '../../packages/masker-wire/src/tools.ts';
import { OPERATIONS, type ClientOperation, type OperationId } from '../../packages/sdk/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { parseFlags } from '../../apps/cli/src/args.ts';
import { describeCommand } from '../../apps/cli/src/commands/describe.ts';
import { TOOL_HANDLERS } from '../../apps/cli/src/commands/tools.ts';
import { PATTERNS, flagsOf } from '../../apps/cli/src/context.ts';
import { TOOL_REFUSALS } from '../../packages/surface/src/problems.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { clientsWorld } from './testing/world.ts';

const MASKED = Object.freeze({ requested: 'masked', effective: 'masked' });
const PROJECT = projectIdOf('TEST');
const SPACE = spaceIdOf('TEST');
const commandOf = (tool: string) => `gb tools ${tool.replaceAll('_', '-')}`;
const handlerOf = (tool: string) => TOOL_HANDLERS[`tools ${tool.replaceAll('_', '-')}`]!;

/** No file read: what a command's run reads on its stdin alone. */
const NO_FILE = (): Buffer => { throw new Error('TEST: no file is read'); };

/**
 * A tool's command as the CLI runs it once its line is read: its flags parsed, its handler prepared and run in `format`, the stdin holding `call` and its files
 * read by `read`, the SDK a double answering `answer`.
 */
async function ran(tool: string, args: readonly string[], call: string, format: 'json' | 'ndjson' | 'text' = 'json', answer: unknown = { data: { rows: [{ id: 1 }, { id: 2 }], total: 2, complete: true }, presentation: MASKED },
    read: (path: string) => Buffer = NO_FILE) {
    const operation = OPERATIONS[toolOperationId(tool as never) as OperationId] as ClientOperation;
    const pattern = PATTERNS.find((p) => p.view.command === commandOf(tool))!;
    const handler = handlerOf(tool);
    const calls: Array<[string, unknown]> = [];
    const lines: string[] = [];
    const parsed = parseFlags(args, flagsOf(operation, handler.flags));
    const ctx = {
        format, globals: new Map(), manifest: { project: PROJECT, spaces: [SPACE] },
        io: { cwd: '/', streams: { out: (text: string) => { lines.push(...text.split('\n').filter((line) => line !== '')); }, err: () => {} }, stdin: async () => call, read },
    };
    const client = { call: async (operationId: string, input: unknown) => { calls.push([operationId, input]); return answer; } };
    const prepared = await handler.prepare!(ctx as never, { pattern, operation, parsed });
    const exit = await handler.run(ctx as never, { pattern, operation, parsed, client, options: { signal: new AbortController().signal, answered: () => {} }, status: () => 200 } as never, prepared);
    return { exit, lines, calls };
}

const usageOf = (detail: RegExp) => (error: { readonly code?: string; readonly detail?: string }) => error.code === 'usage' && detail.test(error.detail ?? '');

// @lesson -- red with the tools' commands made from their operations' inputs alone (apps/cli/src/context.ts, flagsOf): it holds that no
// member of a tool's call is a flag, so that no name stands in the process's arguments, which `ps` shows every user of the machine.
test('@lesson every opened tool has its command, and no member of its call is a flag of it: `--tag`, `--where`, `--query` refused as the line is read; --file - reads the call from the stdin', async () => {
    for (const tool of OPENED_TOOL_NAMES) {
        assert.ok(PATTERNS.some((p) => p.view.command === commandOf(tool)), `${commandOf(tool)} is a command`);
        const flags = flagsOf(OPERATIONS[toolOperationId(tool) as OperationId] as ClientOperation, handlerOf(tool).flags);
        for (const member of Object.keys(OPENED_TOOLS[tool].members)) assert.ok(!flags.has(member.replaceAll('_', '-')), `${tool}: --${member} is no flag`);
        assert.deepEqual([flags.has('file'), flags.has('spaces')], [true, true], tool);
        const described = describeCommand(PATTERNS.find((p) => p.view.command === commandOf(tool))!, handlerOf(tool).flags) as { readonly arguments: ReadonlyArray<{ readonly name: string; readonly flag: string | null }> };
        for (const member of Object.keys(OPENED_TOOLS[tool].members)) assert.equal(described.arguments.find((a) => a.name === member)?.flag, '--file', `${tool}: ${member} given with --file`);
    }
    await assert.rejects(ran('entity', ['--tag', 'Merovia Vensel'], '{}'), usageOf(/^the argument at place 0, from 0, is no flag of this command$/));
    await assert.rejects(ran('records', ['--file', '-', '--where', '{}'], '{"type":"agreement"}'), usageOf(/^the argument at place 2, from 0, is no flag of this command$/));
    await assert.rejects(ran('record_search', ['--query', 'Merovia Vensel'], '{}'), usageOf(/^the argument at place 0, from 0, is no flag of this command$/));
    const piped = await ran('entity', ['--file', '-'], '{"tag": "Merovia Vensel", "list": "passages"}');
    assert.deepEqual([piped.exit, piped.calls], [0, [['toolEntity', { projectId: PROJECT, spaces: [SPACE], tag: 'Merovia Vensel', list: 'passages' }]]], 'the control: the stdin\'s call');
});

test('@lesson a tool\'s call is one JSON object of its members: no --file, no JSON, another value, or a member the tool does not take refused before any SDK call', async () => {
    await assert.rejects(ran('entity', [], '{"tag": "TEST"}'), usageOf(/reads its call with --file/));
    await assert.rejects(ran('entity', ['--file', '-'], 'Merovia Vensel'), usageOf(/no JSON/));
    await assert.rejects(ran('entity', ['--file', '-'], '["Merovia Vensel"]'), usageOf(/one JSON object/));
    // A member the tool does not take by its place among the call's, never as written: in each of four scripts, with a value.
    for (const name of ['self', 'velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const refused = await ran('entity', ['--file', '-'], JSON.stringify({ tag: 'TEST', [name]: `${name}-TEST-value` })).then(() => null, (error: { code?: string; detail?: string }) => error);
        assert.equal(refused?.code, 'usage', name);
        assert.match(refused?.detail ?? '', /^the call's member at place 1, from 0, is none gb tools entity takes: it takes /, name);
        assert.ok(!(refused?.detail ?? '').includes(name), `${name}: ${refused?.detail}`);
    }
});

// @lesson -- red with a command's file read keeping its byte-order mark (apps/cli/src/context.ts, fileText; apps/cli/src/text.ts, textOf): a
// call an editor saved with one refused as no JSON, JSON.parse reading none before an object.
test('@lesson a tool\'s call in a file written with a byte-order mark is read whole: it parses, and the SDK is handed its members', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-tools-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'call.json');
    writeFileSync(file, `\uFEFF${JSON.stringify({ tag: 'Merovia Vensel', list: 'passages' })}`);
    const filed = await ran('entity', ['--file', file], '', 'json', undefined, (path) => readFileSync(path));
    assert.deepEqual([filed.exit, filed.calls], [0, [['toolEntity', { projectId: PROJECT, spaces: [SPACE], tag: 'Merovia Vensel', list: 'passages' }]]]);
});

test('@lesson a tool\'s reply in each format: JSON whole; NDJSON the items of its list a line each, then its other members beside the presentation; text its members a line each', async () => {
    const json = await ran('records', ['--file', '-'], '{"type": "agreement"}');
    assert.deepEqual(json.lines.map((line) => JSON.parse(line) as unknown), [{ data: { rows: [{ id: 1 }, { id: 2 }], total: 2, complete: true }, presentation: MASKED }]);
    const ndjson = await ran('records', ['--file', '-'], '{"type": "agreement"}', 'ndjson');
    assert.deepEqual(ndjson.lines.map((line) => JSON.parse(line) as unknown), [{ id: 1 }, { id: 2 }, { total: 2, complete: true, presentation: MASKED }]);
    const passages = await ran('entity', ['--file', '-'], '{"tag": "TEST", "list": "passages"}', 'ndjson', {
        data: { tag: '[PERSON_0123456789abcdef]', list: 'passages', passages: [{ passage: 1 }], complete: true }, presentation: MASKED,
    });
    assert.deepEqual(passages.lines.map((line) => JSON.parse(line) as unknown), [{ passage: 1 }, { tag: '[PERSON_0123456789abcdef]', list: 'passages', complete: true, presentation: MASKED }]);
    const text = await ran('records', ['--file', '-'], '{"type": "agreement"}', 'text');
    assert.ok(text.lines.includes(`presentation: ${JSON.stringify(MASKED)}`), text.lines.join('\n'));
});

test('@lesson `gb tools entity` and `gb tools read` on the real core: the identity by the name read off the stdin, masked by the masker, the page it stands on; the replies masked, no name printed', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    type Reply = { readonly data: Record<string, unknown>; readonly presentation: unknown };
    const found = ok<Reply>(await world.gb(['tools', 'entity', '--file', '-'], { ...agent, stdin: '{"tag": "Orsolya Thrennick", "list": "passages"}' }), 'gb tools entity');
    assert.match(String(found.data.tag), /^\[PERSON_[0-9a-f]{16}\]$/u);
    assert.deepEqual(found.presentation, MASKED);
    const [first] = found.data.passages as Array<{ document: string; passage: number }>;
    const run = await world.gb(['--format', 'ndjson', 'tools', 'read', '--file', '-'], { ...agent, stdin: JSON.stringify({ doc: first!.document, passage: first!.passage }) });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const lines = run.stdout.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.match(String(lines[0]?.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot\.$/u, 'NDJSON: the passage on its own line');
    assert.deepEqual([lines.at(-1)?.document, lines.at(-1)?.presentation], [first!.document, MASKED], 'NDJSON: the rest on the last line');
    assert.ok(!run.stdout.includes('Orsolya') && !JSON.stringify(found).includes('Orsolya'), 'no clear name printed');
    assert.equal(world.calls.tool, 2, 'each call opened by the masker');
});

// @lesson -- red with a tool's refusal said on the stdout alone (apps/cli/src/commands/tools.ts, printToolRefusal), or with an exit status of its
// own: a person at a terminal reads an answer like any other, or a program that took the exit for the call's stops where 1.0.x went on.
test('@lesson `gb tools` of a call the tool refuses, on the real core: exit 0 and the reply on the stdout, its code and its next step in it, and the stderr saying the refusal as any command\'s, in JSON, NDJSON and text; a reply that is no refusal says nothing there', async (t) => {
    const world = await clientsWorld(t, { double: { names: [] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const stdin = JSON.stringify({ doc: `doc_${'1'.repeat(32)}`, page: 1 });
    const words = '"doc" names no document this reader may read: give a document\'s id as a search\'s row or a tool\'s reply names it';
    for (const format of ['json', 'ndjson', 'text'] as const) {
        const run = await world.gb(['--format', format, 'tools', 'read', '--file', '-'], { ...agent, stdin });
        assert.equal(run.status, 0, `${format}: ${run.stdout}${run.stderr}`);
        if (format !== 'text') {
            const printed = JSON.parse(run.stdout) as Record<string, unknown>;
            const { presentation, ...data } = format === 'json' ? printed.data as Record<string, unknown> : printed;
            assert.deepEqual(data, { error: words, code: 'document_not_found', nextStep: TOOL_REFUSALS.document_not_found }, format);
        }
        assert.deepEqual(run.stderr.split('\n').filter((line) => line.startsWith('gb: ')), [`gb: the tool refused the call: document_not_found: ${words}`, `gb: next step: ${TOOL_REFUSALS.document_not_found}`], format);
    }
    const answered = await world.gb(['tools', 'records', '--file', '-'], { ...agent, stdin: '{"type": "table_line"}' });
    assert.deepEqual([answered.status, answered.stderr.includes('refused')], [0, false], `${answered.stdout}${answered.stderr}`);
});

// @lesson -- red with the refusal naming the Space, or no position (services/core/src/http/readGate.ts): it holds that `gb tools` prints the
// refusal of a Space its key may not read as the core declares it, by its position, with no word of the Space.
test('@lesson `gb tools` naming a Space past the first that its key may not read: refused not_a_member, exit 4, the problem naming its position among the call\'s Spaces, no word of the Space printed; a name where its id goes refused invalid_request, exit 2, no word of it printed', async (t) => {
    const world = await clientsWorld(t, { double: { names: [] } });
    const { agent, spaceId } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const stdin = JSON.stringify({ doc: `doc_${'1'.repeat(32)}`, page: 1 });
    const named = await world.gb(['tools', 'read', '--spaces', `${spaceId},merovia_vensel`, '--file', '-'], { ...agent, stdin });
    assert.deepEqual([named.status, (JSON.parse(named.stdout) as { code: string }).code], [2, 'invalid_request'], named.stdout + named.stderr);
    assert.ok(!(named.stdout + named.stderr).toLowerCase().includes('merovia'), 'no word of the name printed');
    const unread = spaceIdOf('vensel');
    const run = await world.gb(['tools', 'read', '--spaces', `${spaceId},${unread}`, '--file', '-'], { ...agent, stdin });
    assert.equal(run.status, 4, run.stdout + run.stderr);
    const problem = JSON.parse(run.stdout) as Record<string, unknown>;
    assert.deepEqual([problem.code, problem.action, problem.status, problem.spacePositions], ['not_a_member', 'ask_admin', 403, [1]], run.stdout);
    assert.ok(!(run.stdout + run.stderr).includes(unread), 'no word of the Space printed');
    assert.equal(world.calls.tool, 1, 'opened by the masker, which hands its Spaces back');
});
