// `gb search`: the sealed search through the CLI, as an agent's script runs it -- the agent's key, the manifest's project
// and Space, the question sealed by the SDK under the call's reply key, the rows printed as the SDK opened them and held them to their
// schema, a masked answer to a clear question said so in every format; an answer or its reason (`--want`) printed in each format; the
// question read from a file or the stdin alone, never from the arguments `ps` shows, and no flag naming the asker. Names are invented.

import { NO_ANSWER_TEXTS, familyExits } from '../../packages/masker-wire/src/index.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OPERATIONS } from '../../packages/sdk/src/index.ts';
import { parseFlags } from '../../apps/cli/src/args.ts';
import { describeCommand } from '../../apps/cli/src/commands/describe.ts';
import { search } from '../../apps/cli/src/commands/search.ts';
import { PATTERNS, flagsOf } from '../../apps/cli/src/context.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { clientsWorld } from './testing/world.ts';
import { answerWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';

/** What a reply asked in clear says where no level forbids a family: each family on request, masked until the clear is rendered. */
const CLEAR_ASKED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });

type Found = { readonly data: ReadonlyArray<Record<string, unknown>>; readonly partial: boolean; readonly presentation: Record<string, unknown>; readonly answer?: Record<string, unknown> };

/** Whether `gb search` reads `args` as its flags: the refusal's detail, or 'read'. */
const flagged = (args: readonly string[]): string => {
    try {
        parseFlags(args, flagsOf(OPERATIONS.search, search.flags));
        return 'read';
    } catch (error) {
        return String((error as { detail?: unknown }).detail);
    }
};

// @lesson -- red with `self` an input of the search (packages/surface/src/schemas/content.ts): the CLI makes it a flag, `--self <name>`, a
// name the asker wrote that the masker reads as the asker's own.
test('@lesson `gb search` has no flag naming the asker: `--self` is no flag of the command, refused as the command line is read', () => {
    assert.equal(flagged(['--self', 'Merovia Vensel']), 'the argument at place 0, from 0, is no flag of this command');
    assert.equal(flagged(['--file', '-', '--limit', '3']), 'read', 'the control');
});

/** A masked answer to a clear question, as the core answers it until the rehydration is served. */
const DEGRADED = CLEAR_ASKED;
/** A reply rendered and sealed for its reader: rows asked in clear where no level forbids a family. */
const CLEAR_RENDERED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: CLEAR_ASKED.families });

/** No file read: what a command's run reads on its stdin alone. */
const NO_FILE = (): Buffer => { throw new Error('TEST: no file is read'); };

/**
 * `gb search` as the CLI runs it once its line is read: its flags parsed off `args`, its handler prepared and run in `format` on a manifest's project and
 * Space, the stdin holding a question and its files read by `read`, the SDK a double answering `answer`: the exit, the stdout's lines and the SDK's calls.
 */
async function searched(args: readonly string[], format: 'json' | 'ndjson' | 'text' = 'json', answer: unknown = { data: [{ text: 'TEST row' }], partial: false, presentation: DEGRADED },
    read: (path: string) => Buffer = NO_FILE) {
    const operation = OPERATIONS.search;
    const pattern = PATTERNS.find((p) => p.view.command === 'gb search')!;
    const calls: unknown[] = [];
    const lines: string[] = [];
    const parsed = parseFlags(args, flagsOf(operation, search.flags));
    const ctx = {
        format, globals: new Map(), manifest: { project: 'prj_TEST', spaces: ['space-TEST'] },
        io: { cwd: '/', streams: { out: (text: string) => { lines.push(...text.split('\n').filter((line) => line !== '')); }, err: () => {} }, stdin: async () => 'Did Merovia Vensel sign?', read },
    };
    const client = { call: async (_operationId: string, input: unknown) => { calls.push(input); return answer; } };
    const prepared = await search.prepare!(ctx as never, { pattern, operation, parsed });
    const exit = await search.run(ctx as never, { pattern, operation, parsed, client, options: { signal: new AbortController().signal, answered: () => {} }, status: () => 200 } as never, prepared);
    return { exit, lines, calls };
}

/** A refusal of the command line as the CLI reads it, naming `--question` by its place on the line. */
const noQuestionFlag = (place: number) => (error: { readonly code?: string; readonly detail?: string }) => error.code === 'usage' && error.detail === `the argument at place ${place}, from 0, is no flag of this command`;

// @lesson -- red with `--question` a flag of `gb search`, made from the operation's input (apps/cli/src/context.ts, flagsOf): the question
// stands in the process's arguments, which `ps` shows every user of the machine.
test('@lesson `gb search` takes no question from its arguments: `--question` is no flag of the command, refused as the command line is read and so before any SDK call; --file - reads it from the stdin', async () => {
    await assert.rejects(searched(['--question', 'Did Merovia Vensel sign?']), noQuestionFlag(0));
    await assert.rejects(searched(['--file', '-', '--question', 'Did Merovia Vensel sign?']), noQuestionFlag(2));
    const piped = await searched(['--file', '-']);
    assert.deepEqual([piped.exit, piped.calls], [0, [{ projectId: 'prj_TEST', spaces: ['space-TEST'], question: 'Did Merovia Vensel sign?' }]], 'the control: one call, the stdin\'s question');
});

// @lesson -- red with a command's file read keeping its byte-order mark (apps/cli/src/context.ts, fileText; apps/cli/src/text.ts, textOf): a
// question an editor saved with one handed to the SDK, and sealed for the masker, as U+FEFF before its words.
test('@lesson a question\'s file written with a byte-order mark is read whole, the mark read past as the stdin\'s decoder reads it past; a second mark is the question\'s own, and so is a first character whose bytes begin as the mark\'s', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-search-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'question.txt');
    const asked = async (text: string) => {
        writeFileSync(file, text);
        return (await searched(['--file', file], 'json', undefined, (path) => readFileSync(path))).calls;
    };
    assert.deepEqual(await asked('\uFEFFDid Merovia Vensel sign?'), [{ projectId: 'prj_TEST', spaces: ['space-TEST'], question: 'Did Merovia Vensel sign?' }]);
    assert.deepEqual(await asked('\uFEFF\uFEFFDid Merovia Vensel sign?'), [{ projectId: 'prj_TEST', spaces: ['space-TEST'], question: '\uFEFFDid Merovia Vensel sign?' }], 'one mark read past');
    // U+FEFB, an Arabic ligature, is EF BB BB in UTF-8: its first two bytes are the mark's.
    assert.deepEqual(await asked('\uFEFB TEST signed?'), [{ projectId: 'prj_TEST', spaces: ['space-TEST'], question: '\uFEFB TEST signed?' }], 'a character the mark\'s bytes begin');
});

test('@lesson the help of `gb search` holds what the command reads: no `--question` among its flags, the question\'s argument given with --file, every argument\'s flag one of its flags', () => {
    const pattern = PATTERNS.find((p) => p.view.command === 'gb search')!;
    const described = describeCommand(pattern, search.flags) as { readonly arguments: ReadonlyArray<{ readonly name: string; readonly flag: string | null }>; readonly flags: readonly string[] };
    assert.deepEqual([described.flags.includes('question'), described.flags.includes('file')], [false, true], JSON.stringify(described.flags));
    assert.equal(described.arguments.find((a) => a.name === 'question')?.flag, '--file');
    assert.deepEqual(described.arguments.filter((a) => a.flag === null || !described.flags.includes(a.flag.slice(2))), [], 'each argument\'s flag, a flag of the command');
});

// @lesson -- red with `--clear` a list split on its commas, as the operation's array inputs are (apps/cli/src/args.ts, parseFlags): a name
// that holds one, an organization's legal form after a comma, reaches the masker as two names.
test('@lesson `gb search --clear` marks a name a flag at a time, each whole, its commas kept; its help tells it from --consent, the reply\'s rendering', async () => {
    const marked = await searched(['--file', '-', '--want', 'answer', '--consent', 'clear', '--clear', 'Merovia Vensel', '--clear', 'Halden, Inc.']);
    assert.deepEqual(marked.calls, [{ projectId: 'prj_TEST', spaces: ['space-TEST'], question: 'Did Merovia Vensel sign?', want: 'answer', consent: { mode: 'clear' },
        clear: ['Merovia Vensel', 'Halden, Inc.'] }]);
    const pattern = PATTERNS.find((p) => p.view.command === 'gb search')!;
    const described = describeCommand(pattern, search.flags) as { readonly arguments: ReadonlyArray<{ readonly name: string; readonly flag: string | null; readonly schema: { readonly description?: string } }> };
    const clear = described.arguments.find((a) => a.name === 'clear');
    assert.equal(clear?.flag, '--clear');
    assert.match(String(clear?.schema.description), /consent is how the reply is rendered/u, 'the mark told from the consent');
    assert.equal(described.arguments.some((a) => a.name === 'pad'), false, 'the zeros the client writes beside a mark are no argument');
});

// @lesson -- red with NDJSON printing a search's rows alone (apps/cli/src/output.ts, printResult): `partial` and the presentation go to
// no line, and a masked answer to a clear question says nothing of it in that format.
test('@lesson a masked answer to a clear question says so in each of `gb search`\'s formats: JSON\'s value, NDJSON\'s last line after the rows, the text\'s presentation line', async () => {
    assert.deepEqual((JSON.parse((await searched(['--file', '-'], 'json')).lines[0]!) as Found).presentation, DEGRADED);
    const ndjson = await searched(['--file', '-'], 'ndjson');
    assert.deepEqual(ndjson.lines.map((line) => JSON.parse(line) as unknown), [{ text: 'TEST row' }, { partial: false, presentation: DEGRADED }]);
    const text = await searched(['--file', '-'], 'text');
    assert.ok(text.lines.includes(`presentation: ${JSON.stringify(DEGRADED)}`), text.lines.join('\n'));
    // No row at all: the last line says so all the same.
    const none = await searched(['--file', '-'], 'ndjson', { data: [], partial: false, presentation: DEGRADED });
    assert.deepEqual(none.lines.map((line) => JSON.parse(line) as unknown), [{ partial: false, presentation: DEGRADED }]);
});

// @lesson -- red with what stands beside a row printed in text with its tags beside a list of their values (apps/cli/src/output.ts, inPlace's
// besideValues): a person read another writer's fee as its tag.
test('@lesson `gb search --format text` writes each value beside a row rendered in clear in its tag\'s place, the list of their values dropped', async () => {
    const fee = '[AMOUNT_0123456789abcdef_1]';
    const rendered = { data: [{ text: 'TEST the fee of berth one.', not_compared: [{ field: 'fee', value: `${fee} a day`, by: `doc_${'0'.repeat(32)}`, day: '2026-03-05', writer: 'person' }],
        besideValues: [{ tag: fee, value: 'USD 145.00' }] }], partial: false, presentation: CLEAR_RENDERED };
    const text = (await searched(['--file', '-', '--consent', 'clear'], 'text', rendered)).lines.join('\n');
    assert.ok(text.includes('USD 145.00 a day') && !text.includes(fee) && !text.includes('besideValues'), text);
});

/** An answer of the agent's as the core writes it, a computed value its handle: what `gb search --want answer` prints in each format. */
const ANSWERED = Object.freeze({
    data: [{ text: 'TEST row' }], partial: false, presentation: DEGRADED,
    answer: {
        want: 'answer', text: 'TEST [PERSON_0123456789abcdef] paid [RESULT_0123456789abcdef_1] in all.', stated: true, from: 'memory', complete: false,
        partialReads: [{ step: 0, tool: 'search', why: 'ranked' }, { step: 2, tool: 'records', why: 'not_complete', call: { type: 'payment' } }], reasoned: true, steps: 3,
        restsOn: [{ documentId: 'doc_TEST', ordinal: 1 }, { spaceId: 'space-TEST', recordId: 'rec_TEST' }], handles: ['[RESULT_0123456789abcdef_1]'],
    },
});

// @lesson -- red with `gb search` printing an answer as rows print (apps/cli/src/commands/search.ts): NDJSON puts the answer on the last line
// with `partial`, where a program reading the rows' lines expects no member of its own, and text gives no person its handles.
test('@lesson an answer asked of `gb search --want answer`: JSON its reply whole; NDJSON the rows a line each, the answer member on a line of its own, then the last line as for rows; text the answer\'s text, said where it comes from where the memory does not state it, its handles, its rows, whether it is complete and its partial reads, then the rest', async () => {
    const json = await searched(['--file', '-', '--want', 'answer'], 'json', ANSWERED);
    assert.deepEqual([JSON.parse(json.lines[0]!), json.lines.length], [ANSWERED, 1]);
    assert.deepEqual(json.calls, [{ projectId: 'prj_TEST', spaces: ['space-TEST'], question: 'Did Merovia Vensel sign?', want: 'answer' }], 'the want in the call');
    const ndjson = await searched(['--file', '-', '--want', 'answer'], 'ndjson', ANSWERED);
    assert.deepEqual(ndjson.lines.map((line) => JSON.parse(line) as unknown), [{ text: 'TEST row' }, { answer: ANSWERED.answer }, { partial: false, presentation: DEGRADED }]);
    const text = await searched(['--file', '-', '--want', 'answer'], 'text', ANSWERED);
    assert.deepEqual(text.lines.slice(0, 5), [
        `answer: ${ANSWERED.answer.text}`, 'handles: [RESULT_0123456789abcdef_1]', `rows: ${JSON.stringify(ANSWERED.answer.restsOn)}`, 'complete: false',
        'partial reads: step 0 search (ranked), step 2 records (not_complete)',
    ], text.lines.join('\n'));
    assert.ok(text.lines.includes(`presentation: ${JSON.stringify(DEGRADED)}`), 'and the presentation, as for rows');
    // An answer that cites no handle says so; rows asked print no answer's line in any format (the control).
    const none = await searched(['--file', '-', '--want', 'answer'], 'text', { ...ANSWERED, answer: { ...ANSWERED.answer, handles: [], complete: true, partialReads: [] } });
    assert.deepEqual(none.lines.slice(1, 5), ['handles: none', `rows: ${JSON.stringify(ANSWERED.answer.restsOn)}`, 'complete: true', 'partial reads: none']);
    // A unit stated twice: each value's line and value, and its document's day where it states one.
    const unitsStatedTwice = [{ unit: 'Lot 7', values: [{ documentId: 'doc_B', table: 1, line: 2, value: '[AMOUNT_0123456789abcdef_2]', day: '2026-01-15' },
        { documentId: 'doc_A', table: 1, line: 2, value: null, day: null }] }];
    // A rendering that cannot read the units is a failed line, read as one.
    const failed = (error: unknown) => ({ lines: Array.from({ length: 6 }, () => String(error)) });
    const twice = await searched(['--file', '-', '--want', 'answer'], 'text', { ...ANSWERED, answer: { ...ANSWERED.answer, unitsStatedTwice } }).then((r) => r, failed);
    assert.equal(twice.lines[5], 'stated twice: Lot 7: doc_B 1/2 [AMOUNT_0123456789abcdef_2] (2026-01-15); doc_A 1/2 no value', twice.lines.join('\n'));
    // Past those shown: the values of a unit and the units in all.
    const more = await searched(['--file', '-', '--want', 'answer'], 'text', { ...ANSWERED, answer: { ...ANSWERED.answer,
        unitsStatedTwice: [{ ...unitsStatedTwice[0]!, valuesTotal: 6 }], unitsStatedTwiceTotal: 9 } }).then((r) => r, failed);
    assert.equal(more.lines[5], 'stated twice: Lot 7: doc_B 1/2 [AMOUNT_0123456789abcdef_2] (2026-01-15); doc_A 1/2 no value (6 values in all) (9 units counted)', more.lines.join('\n'));
    // An answer the memory does not state: what the model knows, or that it does not, each said so.
    for (const [from, label] of [['knowledge', 'answer, from what the model knows'], ['unknown', 'answer, the model does not know']] as const) {
        const beyond = await searched(['--file', '-', '--want', 'answer'], 'text', { ...ANSWERED, answer: { ...ANSWERED.answer, text: 'TEST A fee is paid each spring.', stated: false, from, restsOn: [], handles: [] } });
        assert.equal(beyond.lines[0], `${label}: TEST A fee is paid each spring.`, beyond.lines.join('\n'));
    }
    const rows = await searched(['--file', '-'], 'ndjson');
    assert.deepEqual(rows.lines.map((line) => JSON.parse(line) as unknown), [{ text: 'TEST row' }, { partial: false, presentation: DEGRADED }]);
});

// @lesson -- red with `gb search`'s text printing an answer that is none under an answer's label (apps/cli/src/commands/search.ts): a
// person reads why no answer came, and what to do next, as words the model answered.
test('@lesson `gb search --want answer` in text prints an answer that is none under its own label, its cause and what to do next beside it, never as an answer: the model declining, the question in other words; no row holding the answer up, or a tag nothing read holds, asked again', async () => {
    for (const [cause, action] of [['model_declined', 'fix_request'], ['no_supported_answer', 'retry'], ['unheld_forms', 'retry']] as const) {
        const none = {
            want: 'answer', text: NO_ANSWER_TEXTS[cause], stated: false, complete: false, partialReads: [], reasoned: true, steps: 1, restsOn: [], handles: [],
            noAnswer: { cause, action },
        };
        const text = await searched(['--file', '-', '--want', 'answer'], 'text', { ...ANSWERED, answer: none });
        assert.deepEqual(text.lines.slice(0, 2), [`no answer (${cause}, ${action}): ${NO_ANSWER_TEXTS[cause]}`, 'handles: none'], text.lines.join('\n'));
    }
});

test('@lesson `gb search --want answer` and `--want reason` on the real core: the reply whole on the stdout, its answer member as the core wrote it, masked, beside the rows, each chat call a completion of the masker\'s; in NDJSON the member on its own line before the last', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number; text: string }>>`SELECT document_id, ordinal, text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const text = `${person} signed the lease.`;
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten(text, [1]) : answerWritten(text, [1])) });
    const asking = { ...agent, stdin: 'What did Orsolya Thrennick sign?' };
    const restsOn = [{ documentId: passage!.document_id, ordinal: passage!.ordinal }];
    const answered = ok<Found>(await world.gb(['search', '--file', '-', '--want', 'answer'], asking), 'gb search --want answer');
    const first = [{ step: 0, tool: 'search', why: 'ranked' }];
    assert.deepEqual(answered.answer, { want: 'answer', text, stated: true, from: 'memory', complete: false, partialReads: first, reasoned: false, steps: 0, restsOn, handles: [] });
    assert.match(String(answered.data[0]?.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot\.$/u);
    const run = await world.gb(['--format', 'ndjson', 'search', '--file', '-', '--want', 'reason'], asking);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const lines = run.stdout.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.deepEqual(lines.at(-2), { answer: { want: 'reason', text, stated: true, from: 'memory', complete: false, partialReads: first, reasoned: true, steps: 2, restsOn, handles: [] } }, 'the member on its own line');
    assert.deepEqual(lines.at(-1), { partial: false, presentation: { requested: 'masked', effective: 'masked' } }, 'the last line as for rows');
    // The agent's answer, given before any read, goes back once: two steps, each the masker's completion as the direct answer is.
    assert.deepEqual([world.model.attempts.map((a) => a.purpose), world.calls.completion], [['answer', 'reason', 'reason'], 3]);
    assert.ok(!run.stdout.includes('Orsolya') && !run.stdout.includes('Thrennick'), 'no clear name printed');
});

test('@lesson `gb search` asks the question sealed in the manifest\'s Space with the agent\'s key and prints the rows masked as stored, the fields asked; asked in clear, each row\'s values beside its tags in JSON and NDJSON, the presentation said in each format', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { spaceId, agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const asking = { ...agent, stdin: 'What did Orsolya Thrennick sign?' };
    const found = ok<Found>(await world.gb(['search', '--file', '-', '--fields', 'spaceId,text'], asking), 'gb search');
    assert.ok(found.data.length >= 1, JSON.stringify(found));
    assert.deepEqual(Object.keys(found.data[0]!).sort(), ['alsoSaid', 'app', 'day', 'dayIs', 'displaced', 'host', 'mine', 'order', 'source', 'spaceId', 'speaker', 'text', 'version',
        'writtenAt'], 'the fields asked, its writing and what stands beside its words');
    assert.deepEqual([found.data[0]!.spaceId, found.partial, found.presentation], [spaceId, false, { requested: 'masked', effective: 'masked' }]);
    assert.match(String(found.data[0]!.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot\.$/u);
    assert.equal(world.calls.question, 1, 'the question masked by the masker, once');
    const clear = ['search', '--file', '-', '--consent', '{"mode":"clear"}'];
    const rendered = ok<Found & { data: Array<{ values?: unknown }> }>(await world.gb(clear, asking), 'gb search, clear');
    assert.deepEqual(rendered.presentation, CLEAR_RENDERED);
    const tag = /^\[PERSON_[0-9a-f]{16}\]/u.exec(String(rendered.data[0]?.text))?.[0];
    assert.deepEqual(rendered.data[0]?.values, [{ tag, value: 'Orsolya Thrennick' }], 'JSON: the row masked as stored, its value beside its tag');
    const printed = async (format: string) => {
        const run = await world.gb(['--format', format, ...clear], asking);
        assert.equal(run.status, 0, `${format}: ${run.stdout}${run.stderr}`);
        return run.stdout.split('\n').filter((line) => line !== '');
    };
    const lines = (await printed('ndjson')).map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.deepEqual(lines.at(-1), { partial: false, presentation: CLEAR_RENDERED }, 'NDJSON: the last line');
    assert.ok(lines.length >= 2 && lines.slice(0, -1).every((row) => /^\[PERSON_[0-9a-f]{16}\]/u.test(String(row.text)) && Array.isArray(row.values)), 'NDJSON: the rows before it, masked, their values beside');
    assert.ok((await printed('text')).includes(`presentation: ${JSON.stringify(CLEAR_RENDERED)}`), 'text: the presentation line');
});

// @lesson -- red with `gb search` reading its question from its arguments (apps/cli/src/commands/search.ts): a question that is not public
// stands in the process's arguments, which `ps` shows every user of the machine.
test('@lesson `gb search` reads its question from a file or the stdin with --file alone, as an ingest\'s content: the same rows either way; --question, alone or beside --file, and no --file at all, refused before any request', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const question = 'What did Orsolya Thrennick sign?';
    const piped = ok<Found>(await world.gb(['search', '--file', '-', '--fields', 'text'], { ...agent, stdin: question }), 'gb search --file -');
    const dir = mkdtempSync(join(tmpdir(), 'gb-search-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'question.txt'), question);
    const filed = ok<Found>(await world.gb(['search', '--file', join(dir, 'question.txt'), '--fields', 'text'], agent), 'gb search --file <path>');
    assert.ok(piped.data.length >= 1, JSON.stringify(piped));
    assert.deepEqual(filed.data, piped.data, 'the same rows, the question read from the stdin and from a file');
    const asked = world.calls.question;
    for (const args of [['search', '--question', question], ['search', '--file', '-', '--question', question], ['search']]) {
        const refused = await world.gb(args, { ...agent, stdin: question });
        assert.equal(refused.status, 2, `${args.join(' ')}: ${refused.stdout}${refused.stderr}`);
    }
    assert.equal(world.calls.question, asked, 'refused before any request');
});

// @lesson -- red with a bare `--consent clear` handed to the SDK as a word (apps/cli/src/args.ts, bareWord), or the CLI's text printing a reply
// in clear with its tags where their values stand (apps/cli/src/output.ts, inPlace).
test('@lesson `gb search` and `gb tools private` asked with `--consent clear`, a bare word: an answer and a plan\'s handles in clear, in JSON each value beside its tag, in text each in its place; `--consent masked` the same, masked', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot for USD 1,250.75.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(passage!.text)![0];
    const text = `${person} paid ${amount}.`;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(text, [1])) } : undefined);
    const asking = { ...agent, stdin: 'What did Orsolya Thrennick pay?' };
    const answered = ok<Found>(await world.gb(['search', '--file', '-', '--want', 'answer', '--consent', 'clear'], asking), 'gb search --consent clear');
    assert.deepEqual([answered.presentation, answered.answer?.values], [CLEAR_RENDERED, [{ tag: person, value: 'Orsolya Thrennick' }, { tag: amount, value: 'USD 1,250.75' }]]);
    const printed = await world.gb(['--format', 'text', 'search', '--file', '-', '--want', 'answer', '--consent', 'clear'], asking);
    assert.equal(printed.status, 0, printed.stdout + printed.stderr);
    assert.ok(printed.stdout.split('\n').includes('answer: Orsolya Thrennick paid USD 1,250.75.'), `text: the answer, each value in its place: ${printed.stdout}`);
    assert.ok(printed.stdout.includes('"text":"Orsolya Thrennick signed the lease of the TEST depot for USD 1,250.75."') && !printed.stdout.includes('"values"'), `text: the rows: ${printed.stdout}`);
    const masked = ok<Found>(await world.gb(['search', '--file', '-', '--want', 'answer', '--consent', 'masked'], asking), 'gb search --consent masked');
    assert.deepEqual([masked.presentation, masked.answer?.text, masked.answer?.values], [{ requested: 'masked', effective: 'masked' }, text, undefined]);
    // A plan's handles, its call read from a file.
    const plan = join(world.home, 'plan.json');
    writeFileSync(plan, JSON.stringify({ steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }, { op: 'max', rows: { step: 1 } }] }));
    const computed = ok<{ data: { steps: Array<{ result: string }>; values?: unknown } }>(await world.gb(['tools', 'private', '--file', plan, '--consent', 'clear'], agent), 'gb tools private --consent clear');
    const [filtered, most] = computed.data.steps.map((step) => step.result);
    assert.deepEqual(computed.data.values, [{ tag: filtered, value: '1250.75 USD (1 of 1 rows)', result: { kind: 'rows', unread: 0, all: 1, rows: [{ rank: 1, value: 1250.75, unit: 'USD' }], branch: null } }, { tag: most, value: '1250.75 USD', result: { kind: 'number', unread: 0, all: 1, value: 1250.75, unit: 'USD', branch: null } }]);
    const shown = await world.gb(['--format', 'text', 'tools', 'private', '--file', plan, '--consent', 'clear'], agent);
    assert.equal(shown.status, 0, shown.stdout + shown.stderr);
    assert.ok(shown.stdout.includes('"result":"1250.75 USD"') && !shown.stdout.includes('[RESULT_'), `text: each handle's value in its place: ${shown.stdout}`);
});

// @lesson -- red with `--clear` sealed for no destination or handed to the core (apps/cli/src/commands/search.ts; the SDK's mark), or the
// released answer masked again or opened by the core: the name a flag marks reaches a byte the core reads, no model is shown it, or the
// reader reads not what the model wrote; or with the key's view, or the list of Spaces, silent on its project's release
// (services/core/src/http/credentialRoute.ts, spacesRoute.ts).
test('@lesson `gb search --clear` on the real core: `gb auth status` and `gb spaces list`, in JSON and a Space a line, say before it asks which names\' families the project releases, and the command\'s help says the list does; the name shown to the release\'s destination alone, once; its answer read as the model wrote it, in JSON beside the tag of a name it was shown masked its value and where it comes from, in text that value in its place; no byte the core reads holds the name or a word the model wrote; a name of a refused kind clear_refused, by why, exit 2', async (t) => {
    const ORG = 'Halvercombe Lettings';
    const personIn = (prompt: string) => /^\[1\] [^\n]*?(\[PERSON_[0-9a-f]{16}\])/mu.exec(prompt)?.[1] ?? '[PERSON_absent]';
    const release = releaseDouble((call) => ({ answer: directWritten(`${ORG} leased it to ${personIn(call.prompt)}, TESTWROTE.`, [1]), json: true }));
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }, { surface: ORG, category: 'organization' }] }, release, relays: true });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    // The project's administrator lets the names out to a model: an organization's alone, the family the mark is of.
    ok(await world.gb(['--admin', 'policy', 'set', '--release', '{"ORGANIZATION":"on_request"}']), 'gb --admin policy set --release');
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', `Orsolya Thrennick leased the TEST depot from ${ORG}.`], agent), 'gb memories ingest');
    await worker.ended(3);
    world.model.script = () => undefined;
    const view = ok<{ readonly release?: unknown }>(await world.gb(['auth', 'status'], agent), 'gb auth status');
    const organization = { PERSON: 'forbidden', ORGANIZATION: 'on_request', LOCATION: 'forbidden' };
    assert.deepEqual(view.release, organization, 'known before it asks: an organization\'s alone');
    const spaces = ok<{ readonly data: ReadonlyArray<{ readonly release?: unknown }> }>(await world.gb(['spaces', 'list'], agent), 'gb spaces list');
    assert.deepEqual(spaces.data.map((space) => space.release), [organization], 'beside each Space of the list, as the key\'s view says it');
    const lines = await world.gb(['--format', 'ndjson', 'spaces', 'list'], agent);
    assert.equal(lines.status, 0, lines.stdout + lines.stderr);
    assert.deepEqual(lines.stdout.trim().split('\n').map((line) => (JSON.parse(line) as { release?: unknown }).release), [organization], 'a Space a line, each with it');
    assert.match(ok<{ readonly summary: string }>(await world.gb(['describe', 'spaces', 'list']), 'gb describe spaces list').summary, /\brelease\b/u, 'the help says it');
    const asking = { ...agent, stdin: 'Who leased the TEST depot?' };
    const answered = ok<Found>(await world.gb(['search', '--file', '-', '--want', 'answer', '--consent', 'clear', '--clear', ORG], asking), 'gb search --clear');
    const person = personIn(release.calls[0]!.prompt);
    assert.deepEqual([answered.answer?.text, answered.answer?.values, answered.answer?.from, release.calls.length, world.model.attempts.length],
        [`${ORG} leased it to ${person}, TESTWROTE.`, [{ tag: person, value: 'Orsolya Thrennick' }], 'memory', 1, 0], 'shown once, to the destination alone, read as it wrote it');
    const text = await world.gb(['--format', 'text', 'search', '--file', '-', '--want', 'answer', '--consent', 'clear', '--clear', ORG], asking);
    assert.ok(text.status === 0 && text.stdout.split('\n')[0] === `answer: ${ORG} leased it to Orsolya Thrennick, TESTWROTE.`, text.stdout + text.stderr);
    const exchanges = world.relays!.masker.exchanges.map((e) => `${e.requestBody.toString('latin1')} ${e.responseBody.toString('latin1')}`);
    const core = [...world.h.log.statements(), ...world.h.log.details(), ...world.h.lines.map((line) => JSON.stringify(line)), ...exchanges].join('\n').toLowerCase();
    assert.deepEqual([core.includes(ORG.toLowerCase()), core.includes('testwrote')], [false, false], 'no byte the core reads holds the name or a word the model wrote');
    const refused = await world.gb(['search', '--file', '-', '--want', 'answer', '--consent', 'clear', '--clear', '4111 1111 1111 1111'], asking);
    assert.ok(refused.status === 2 && refused.stdout.includes('clear_refused') && refused.stdout.includes('"code":"card"'), refused.stdout + refused.stderr);
});

// @lesson -- red with a release's part printed in text with its tags beside a list of values (apps/cli/src/output.ts, inPlace): a person
// reading `gb search --clear` in text reads what the release found with its tags, not their values.
test('@lesson `gb search --clear` whose release answers part of its question: in JSON the agent\'s answer and beside it what the release found, its tags beside their values; in text that part with each value in its place', async (t) => {
    const ORG = 'Halvercombe Lettings';
    const personIn = (prompt: string) => /^\[1\] [^\n]*?(\[PERSON_[0-9a-f]{16}\])/mu.exec(prompt)?.[1] ?? '[PERSON_absent]';
    const release = releaseDouble((call) => ({ answer: directWritten(`${ORG} leased it to ${personIn(call.prompt)}, TESTWROTE.`, [1], 'memory', ['when it was leased']), json: true }));
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }, { surface: ORG, category: 'organization' }] }, release });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    ok(await world.gb(['--admin', 'policy', 'set', '--release', '{"ORGANIZATION":"on_request"}']), 'gb --admin policy set --release');
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', `Orsolya Thrennick leased the TEST depot from ${ORG}.`], agent), 'gb memories ingest');
    await worker.ended(3);
    world.model.script = () => ({ text: JSON.stringify(answerWritten('TEST-the-agent-read-on', [1])) });
    const asking = { ...agent, stdin: 'Who leased the TEST depot, and when?' };
    const flags = ['search', '--file', '-', '--want', 'answer', '--consent', 'clear', '--clear', ORG];
    const answered = ok<Found & { readonly answer?: { readonly releasedPart?: unknown } }>(await world.gb(flags, asking), 'gb search --clear');
    const person = personIn(release.calls[0]!.prompt);
    assert.deepEqual([answered.answer?.text, answered.answer?.releasedPart], ['TEST-the-agent-read-on',
        { from: 'memory', text: `${ORG} leased it to ${person}, TESTWROTE.`, values: [{ tag: person, value: 'Orsolya Thrennick' }] }], 'the agent\'s answer, beside it the release\'s part');
    const text = await world.gb(['--format', 'text', ...flags], asking);
    assert.ok(text.status === 0 && text.stdout.includes(`${ORG} leased it to Orsolya Thrennick, TESTWROTE.`) && !text.stdout.includes('"values"'), text.stdout + text.stderr);
});

// @lesson -- red with the search's filters left off the payload the CLI seals (the SDK's inputs, from SearchPayload): `gb search --writers
// mine --source said` reads every writer's rows; and with a filter off its form sealed and sent, or refused naming the value written.
test('@lesson `gb search --writers --source` narrows the rows to what the flags name, sealed in the payload: the agent\'s own statements, then its documents; a filter off its form refused before any request by its member\'s place and form, never its value, in JSON and in text', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease MARKSAID of the TEST depot.', '--source', 'said'], agent), 'a statement');
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease MARKDOC of the TEST depot.'], agent), 'a document');
    await worker.ended(6);
    const asking = { ...agent, stdin: 'What did Orsolya Thrennick sign?' };
    const markers = (found: Found) => found.data.map((row) => /MARK[A-Z]+/u.exec(String(row.text))?.[0]).sort();
    assert.deepEqual(markers(ok<Found>(await world.gb(['search', '--file', '-'], asking), 'gb search')), ['MARKDOC', 'MARKSAID'], 'the control: both');
    assert.deepEqual(markers(ok<Found>(await world.gb(['search', '--file', '-', '--writers', 'mine', '--source', 'said'], asking), 'its own statements')), ['MARKSAID']);
    assert.deepEqual(markers(ok<Found>(await world.gb(['search', '--file', '-', '--source', 'document'], asking), 'its documents')), ['MARKDOC']);
    const asked = world.calls.question;
    for (const [flags, place] of [[['--writers', 'Thrennick'], "search's writers: /writers/0"], [['--source', 'Thrennick'], "search's source: One of document, said"]] as const) {
        const refused = await world.gb(['search', '--file', '-', ...flags], asking);
        const problem = JSON.parse(refused.stdout) as { code: string; detail: string };
        assert.ok(refused.status !== 0 && problem.code === 'invalid_request' && problem.detail.includes(place), `${place}: ${refused.stdout}`);
        const text = await world.gb(['--format', 'text', 'search', '--file', '-', ...flags], asking);
        assert.ok(text.status !== 0 && `${text.stdout}${text.stderr}`.includes(place), `${place}, text: ${text.stdout}${text.stderr}`);
        assert.ok(![refused.stdout, refused.stderr, text.stdout, text.stderr].some((said) => said.includes('Thrennick')), `${place}: never the value written`);
    }
    assert.equal(world.calls.question, asked, 'refused before any request');
});

// @lesson -- red with a value only another Space of the reader holds printed as a bare tag (packages/client/src/rendering.ts, shownText):
// the person reads a tag and no word of why it stands there.
test('@lesson `gb search` in text: a tag the reply holds no value of -- a value only another Space of the reader holds among them -- beside the words that say it is not available in this search; a value the reply holds in its place', async () => {
    const [person, other] = [`[PERSON_${'1'.repeat(16)}]`, `[PERSON_${'2'.repeat(16)}]`];
    const values = [{ tag: person, value: 'Orsolya Thrennick' }, { tag: other, reason: 'not_held' }];
    const reply = {
        data: [{ text: `${other} signed after ${person}.`, values }], partial: false, presentation: CLEAR_RENDERED,
        answer: { ...ANSWERED.answer, text: `${person} met ${other}.`, handles: [], values },
    };
    const text = await searched(['--file', '-', '--want', 'answer', '--consent', 'clear'], 'text', reply);
    assert.equal(text.lines[0], `answer: Orsolya Thrennick met ${other} (not available in this search).`, text.lines.join('\n'));
    const printed = text.lines.join('\n');
    assert.ok(printed.includes(`"text":"${other} (not available in this search) signed after Orsolya Thrennick."`) && !printed.includes('"values"'), `the row: ${printed}`);
});
