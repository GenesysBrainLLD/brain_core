// The clear for whoever has access, bound to a shell a person opened (apps/cli/src/context.ts, clearByDefault and clearReadOf): a command
// typed in `gb shell`, or in `gb --admin`'s shell, and read in text at a terminal asks the clear of a reply the masker renders unless it asks
// --consent masked; a command run alone -- at a terminal or under a pseudo-terminal, which an agent's host gives it as well -- and JSON or
// NDJSON anywhere ask none, masked unless --consent clear. Every request served in clear writes its audit line, named on its request's line.
// A credential whose level forbids the clear is answered masked, never refused: in text its reason, the levels that forbid and each one's
// next step on the stderr, and a walk of every page (--all), whose output drops its pages' presentation, says it once in every format. On
// the real core, each command of a person's door that asks a consent -- gb search, gb chat send, gb chat history, gb tools private, gb
// identities list --, a turn's key sent again with another consent, and the walks. Names are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT_FAMILIES, familyExits, type ExitLevel } from '../../packages/masker-wire/src/index.ts';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { OPERATIONS, PROBLEMS, type ClientOperation, type OperationId } from '../../packages/sdk/src/index.ts';
import { parseFlags } from '../../apps/cli/src/args.ts';
import { PATTERNS, flagsOf, inputsOf, type Context, type Pattern } from '../../apps/cli/src/context.ts';
import { main, ownFlags } from '../../apps/cli/src/main.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { clientsWorld, type ClientsWorld, type CliRun } from './testing/world.ts';

type Format = 'json' | 'ndjson' | 'text';

/** What a command runs with, as far as its inputs read it: its format, its stdout a terminal or not, and whether a shell's line. */
const ctxOf = (format: Format, out: boolean, shell: boolean) => ({ format, io: { terminal: { out, errColumns: null } }, manifest: null, globals: new Map(), shell }) as unknown as Context;

/** A command's line read off `args` by its view's flags: its pattern, operation and flags, as the CLI reads one before any request. */
function lineOf(pattern: Pattern, args: readonly string[]) {
    const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
    return { pattern, operation, parsed: parseFlags(args, flagsOf(operation, ownFlags(pattern))) };
}

/** The consent a command hands its operation, read in `format`, its stdout a terminal or not, in a shell or alone, `args` its flags. */
function consentOf(pattern: Pattern, format: Format, out: boolean, shell: boolean, args: readonly string[] = []): unknown {
    const line = lineOf(pattern, args);
    return inputsOf(ctxOf(format, out, shell), pattern, line.operation, line.parsed).consent;
}

/** Whether a reply of the operation comes rendered by the masker, beside it: what a consent asks the clear of. */
const renders = (operation: ClientOperation) => operation.responses.some((response) => response.reply?.rendered === 'gbreply/1');

/** The commands a shell's text at a terminal reads in clear by default: their operation takes a consent, and the masker renders its reply. */
const CLEAR_BY_DEFAULT = ['gb chat history --clear', 'gb chat send', 'gb identities list', 'gb search', 'gb tools private', 'gb tools read', 'gb tools records', 'gb tools unit-history'];

/** Each way a command is read that asks no clear by default: its format, its stdout a terminal or not, in a shell or alone. */
const MASKED_DOORS = [['text', true, false], ['json', true, true], ['ndjson', true, true], ['text', false, true], ['json', false, false]] as const;

const doorOf = (format: Format, out: boolean, shell: boolean) => `${format}${out ? ' at a terminal' : ''}, ${shell ? 'typed in a shell' : 'run alone'}`;

// @lesson -- red with the clear asked by default for any command read in text at a terminal (apps/cli/src/context.ts, clearByDefault): an
// agent's command run alone under a pseudo-terminal read the clear with no flag, and handed it to its model.
test('@lesson the consent each command hands its operation: the clear typed in a shell -- text, the stdout a terminal -- where the operation takes a consent and the masker renders its reply; none, masked, run alone at a terminal, in JSON or NDJSON in a shell, or in a shell whose stdout no terminal shows; --consent masked masked in a shell', () => {
    const defaulted: string[] = [];
    for (const pattern of PATTERNS) {
        const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
        // A deletion names what it deletes on its own line: the line of a deletion with none is refused before any input is read.
        if (operation.method === 'DELETE') continue;
        const takes = operation.inputs.some((input) => input.name === 'consent');
        // What the default rests on: a reply the masker renders is the clear a consent asks.
        assert.ok(!renders(operation) || takes, `${pattern.view.command}: a reply rendered, a consent taken`);
        const typed = consentOf(pattern, 'text', true, true);
        if (typed !== undefined) defaulted.push(pattern.view.command);
        assert.deepEqual(typed, renders(operation) ? { mode: 'clear' } : undefined, `${pattern.view.command}, ${doorOf('text', true, true)}`);
        for (const [format, out, shell] of MASKED_DOORS) assert.equal(consentOf(pattern, format, out, shell), undefined, `${pattern.view.command}, ${doorOf(format, out, shell)}`);
        if (takes) {
            assert.deepEqual(consentOf(pattern, 'text', true, true, ['--consent', 'masked']), { mode: 'masked' }, `${pattern.view.command} --consent masked, typed in a shell`);
            assert.deepEqual(consentOf(pattern, 'text', true, false, ['--consent', 'clear']), { mode: 'clear' }, `${pattern.view.command} --consent clear, run alone`);
        }
    }
    assert.deepEqual(defaulted.sort(), CLEAR_BY_DEFAULT, 'the commands read in clear by default');
});

const history = (command: string) => PATTERNS.find((p) => p.view.command === command)!;

// @lesson -- red with `gb chat history` read in clear by its default for any command read in text at a terminal (apps/cli/src/context.ts,
// clearReadOf): run alone under a pseudo-terminal, an agent's history read in clear.
test('@lesson gb chat history read in clear (its --clear read, readHistory) typed in a shell, its text at a terminal, or by --consent clear; masked (readMaskedHistory) by --consent masked, run alone at a terminal, and in JSON or NDJSON or on a stdout no terminal shows; any other consent the read in clear\'s, which holds it to its schema', async () => {
    // Imported here, not above: the lessons of this file run red where the read in clear is not.
    const { clearReadOf } = await import('../../apps/cli/src/context.ts');
    const masked = history('gb chat history');
    const read = (format: Format, out: boolean, shell: boolean, args: readonly string[] = []) => clearReadOf(ctxOf(format, out, shell), lineOf(masked, args))?.view.operationId
        ?? masked.view.operationId;
    assert.equal(masked.view.operationId, 'readMaskedHistory', 'the control: the words alone name the masked read');
    assert.equal(read('text', true, true), 'readHistory', 'typed in a shell, text at a terminal');
    assert.equal(read('text', true, true, ['--consent', 'masked']), 'readMaskedHistory', 'typed in a shell, --consent masked');
    assert.equal(read('text', true, true, ['--consent', '{"mode":"masked"}']), 'readMaskedHistory', 'typed in a shell, the consent masked as JSON');
    for (const [format, out, shell] of MASKED_DOORS) {
        assert.equal(read(format, out, shell), 'readMaskedHistory', doorOf(format, out, shell));
        assert.equal(read(format, out, shell, ['--consent', 'clear']), 'readHistory', `${doorOf(format, out, shell)}, --consent clear`);
    }
    assert.equal(read('json', false, false, ['--consent', 'TEST']), 'readHistory', 'another consent: the read in clear\'s, its schema\'s to refuse');
    assert.equal(clearReadOf(ctxOf('text', true, true), lineOf(history('gb chat history --clear'), [])), null, 'the read in clear has none of its own');
    assert.equal(clearReadOf(ctxOf('text', true, true), lineOf(history('gb search'), [])), null, 'a command with no read in clear has none');
});

/** A reply asked in clear and answered masked by the levels `levels` forbid every family by. */
const forbiddenBy = (levels: readonly ExitLevel[], reason: string) => ({
    data: [], presentation: { requested: 'app_encrypted.v1', effective: 'masked', degradedReason: reason, families: familyExits({
        forbidden: levels.includes('project') ? [...EXIT_FAMILIES] : [], key: levels.includes('key') ? 'forbidden' : null, app: levels.includes('app') ? 'forbidden' : null,
        host: levels.includes('host') ? 'unverified' : null,
    }) },
});

/** What printMaskedStep writes on the stderr for `reply` in `format`, a line each. */
async function stepsOf(format: Format, reply: unknown): Promise<string[]> {
    const { printMaskedStep } = await import('../../apps/cli/src/output.ts');
    const lines: string[] = [];
    printMaskedStep({ err: (text) => { lines.push(...text.split('\n').filter((line) => line !== '')); } }, format, reply);
    return lines;
}

/** The next step of each level, as the surface declares them. */
const clearSteps = async () => (await import('../../packages/surface/src/problems.ts')).CLEAR_STEPS;

// @lesson -- red with a reply answered masked by a level printed with no word of why or of what to do (apps/cli/src/output.ts,
// printMaskedStep): a person who may not ask the clear read tags, and nothing told her which level to open.
test('@lesson a reply asked in clear and answered masked by a level says, in text, its reason, the levels that forbid in their order and each one\'s next step; nothing in JSON or NDJSON, for a reply rendered, asked masked, or whose path renders none of it', async () => {
    const CLEAR_STEPS = await clearSteps();
    const steps = (levels: readonly ExitLevel[]) => levels.map((level) => `gb: next step: ${CLEAR_STEPS[level]}`);
    assert.deepEqual(await stepsOf('text', forbiddenBy(['key'], 'POLICY_REQUIRES_MASKED')),
        ['gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by key', ...steps(['key'])]);
    assert.deepEqual(await stepsOf('text', forbiddenBy(['project', 'app'], 'POLICY_REQUIRES_MASKED')),
        ['gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by project, app', ...steps(['project', 'app'])]);
    assert.deepEqual(await stepsOf('text', forbiddenBy(['key', 'host'], 'HOST_UNVERIFIED')),
        ['gb: the reply is masked, HOST_UNVERIFIED: the clear is forbidden by key, host', ...steps(['key', 'host'])]);
    // A project that forbids one family alone, the key all: each level that forbids one.
    const one = forbiddenBy(['key'], 'POLICY_REQUIRES_MASKED');
    const mixed = { ...one, presentation: { ...one.presentation, families: { ...one.presentation.families, CARD: { exit: 'forbidden', by: ['project', 'key'] } } } };
    assert.deepEqual((await stepsOf('text', mixed)).slice(1), steps(['project', 'key']));
    for (const format of ['json', 'ndjson'] as const) assert.deepEqual(await stepsOf(format, forbiddenBy(['key'], 'POLICY_REQUIRES_MASKED')), [], format);
    const families = familyExits({ forbidden: [], key: null, app: null, host: null });
    for (const [what, presentation] of [
        ['rendered', { requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families }], ['asked masked', { requested: 'masked', effective: 'masked' }],
        ['a path that renders none of it', { requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED', families }],
    ] as const) assert.deepEqual(await stepsOf('text', { data: [], presentation }), [], what);
    assert.deepEqual(await stepsOf('text', { data: [] }), [], 'a reply with no presentation, the masked history\'s');
    for (const level of ['project', 'key', 'app', 'host'] as const) assert.match(CLEAR_STEPS[level], /\bgb --admin \S+/u, `${level}: the command that opens it`);
});

// @lesson -- red with a presentation read by this release's form of one alone (apps/cli/src/output.ts, printClearSteps): one member more in a later
// release's, and a person who asked the clear reads tags with no word of why.
test('@lesson a later release\'s reply masked by a level still says why: a member more in its presentation or in an exit, a level more said beside the others\', a reason no level gives; what this CLI cannot open, by the release to bring it to', async () => {
    const CLEAR_STEPS = await clearSteps();
    const later = 'gb: next step: bring the CLI to the release the installation runs, the version gb describe prints under info.';
    const one = forbiddenBy(['key'], 'POLICY_REQUIRES_MASKED');
    const families = Object.fromEntries(Object.entries(one.presentation.families).map(([family, exit]) => [family, { ...exit, later: 'TEST' }]));
    assert.deepEqual(await stepsOf('text', { ...one, presentation: { ...one.presentation, families, later: 'TEST' } }),
        ['gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by key', `gb: next step: ${CLEAR_STEPS.key}`]);
    const more = { ...one.presentation, families: { ...one.presentation.families, CARD: { exit: 'forbidden', by: ['key', 'region'] } } };
    assert.deepEqual(await stepsOf('text', { ...one, presentation: more }),
        ['gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by key, region', `gb: next step: ${CLEAR_STEPS.key}`, later]);
    assert.deepEqual(await stepsOf('text', { ...one, presentation: { requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'WINDOW_CLOSED' } }), ['gb: the reply is masked, WINDOW_CLOSED', later]);
});

// @lesson -- red with the step of a walk said a page at a time (apps/cli/src/output.ts, printClearSteps): a walk of many pages repeated its
// reason and its steps for each, or said the levels of one page alone where another level forbade the next.
test('@lesson the step of several replies, a walk\'s pages: each reason and each level that forbids said once, the levels in their order whatever the pages\' order; none where no reply came masked by a level', async () => {
    const { printClearSteps } = await import('../../apps/cli/src/output.ts');
    const CLEAR_STEPS = await clearSteps();
    const said = (presentations: readonly unknown[]): string[] => {
        const lines: string[] = [];
        printClearSteps({ err: (text) => { lines.push(...text.split('\n').filter((line) => line !== '')); } }, presentations);
        return lines;
    };
    const steps = (levels: readonly ExitLevel[]) => levels.map((level) => `gb: next step: ${CLEAR_STEPS[level]}`);
    const [byKey, byProjectAndApp, byHost] = [forbiddenBy(['key'], 'POLICY_REQUIRES_MASKED'), forbiddenBy(['project', 'app'], 'POLICY_REQUIRES_MASKED'),
        forbiddenBy(['key', 'host'], 'HOST_UNVERIFIED')].map((reply) => reply.presentation);
    assert.deepEqual(said([byKey, byKey, byKey]), ['gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by key', ...steps(['key'])], 'three pages alike: once');
    assert.deepEqual(said([byProjectAndApp, undefined, byKey]), ['gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by project, key, app',
        ...steps(['project', 'key', 'app'])], 'pages forbidden by other levels: each level once, in their order');
    assert.deepEqual(said([byHost, byKey]), ['gb: the reply is masked, HOST_UNVERIFIED, POLICY_REQUIRES_MASKED: the clear is forbidden by key, host', ...steps(['key', 'host'])],
        'each reason once, in the pages\' order');
    assert.deepEqual(said([undefined, { requested: 'masked', effective: 'masked' }]), [], 'no page masked by a level: no step');
});

/** What a run under a terminal showed, a line's end a newline: macOS's script(1) echoes the end of its stdin, ^D and two backspaces. */
const shownOf = (run: CliRun): string => run.stdout.replace('^D\x08\x08', '').replaceAll('\r\n', '\n');

/** The presentation a run printed: in text its line's, in JSON the reply's; none where the reply holds none, the masked history's. */
function presentationIn(shown: string, format: Format): Record<string, unknown> | undefined {
    if (format === 'json') return (JSON.parse(shown.split('\n')[0]!) as { presentation?: Record<string, unknown> }).presentation;
    const line = shown.split('\n').find((l) => l.startsWith('presentation: '));
    return line === undefined ? undefined : JSON.parse(line.slice('presentation: '.length)) as Record<string, unknown>;
}

/** The audit lines of the requests the core served in clear. */
const servedInClear = async (world: ClientsWorld) => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.audit_logs WHERE action = 'served_in_clear'`)[0]!.n;

/**
 * The line of the request a command made since `from`, the masker's certificates aside, which a client reads where it holds none of the key
 * that signs a rendering: its operation, and the audit line it names served in clear, or none.
 */
function answeredSince(world: ClientsWorld, from: number): { readonly operation: unknown; readonly released: unknown } {
    const lines = world.h.lines.slice(from).filter((l) => l.message === 'http_answered' && l.operation !== 'getMaskerCertificates');
    assert.equal(lines.length, 1, `one request: ${JSON.stringify(lines.map((l) => l.operation))}`);
    return { operation: lines[0]!.operation, released: (lines[0]!.outcome as { released?: unknown } | undefined)?.released };
}

const MASKED = Object.freeze({ requested: 'masked', effective: 'masked' });
const RENDERED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });
const BY_KEY = Object.freeze({ requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'POLICY_REQUIRES_MASKED', families: familyExits({ forbidden: [], key: 'forbidden', app: null, host: null }) });

/** Where a run's credential comes from: the keychain's, or a credentials file's (GB_CREDENTIALS). */
type Options = { readonly env?: Record<string, string> };

/**
 * A line typed in a shell -- `gb shell`, or `gb --admin` with no command -- in this process, as a person types it: the shell's format, its
 * stdout a terminal or not, the line its stdin's one; what it printed on each stream, and its status.
 */
async function typedIn(world: ClientsWorld, shell: readonly string[], format: Format, out: boolean, line: readonly string[], options: Options): Promise<CliRun> {
    let stdout = '';
    let stderr = '';
    const status = await main({
        argv: ['--format', format, ...shell], env: world.env(options.env), cwd: world.workdir, platform: process.platform, signal: new AbortController().signal,
        streams: { out: (text) => { stdout += text; }, err: (text) => { stderr += text; } },
        stdin: async () => '', lines: async function* () {}, input: async function* () { yield Buffer.from(`${line.join(' ')}\n`); }, read: (path) => readFileSync(path),
        terminal: { out, errColumns: null },
    });
    return { status, signal: null, stdout, stderr };
}

/**
 * How a person's command is read: run alone, under a pseudo-terminal as an agent's host or a person's shell runs one, or on a pipe; or
 * typed in `gb shell`, its stdout a terminal or a pipe.
 */
const HOWS = {
    'alone, text under a pseudo-terminal': { format: 'text', out: true, shell: null },
    'alone, JSON under a pseudo-terminal': { format: 'json', out: true, shell: null },
    'alone, text on a pipe': { format: 'text', out: false, shell: null },
    'typed in gb shell, text at a terminal': { format: 'text', out: true, shell: ['shell'] },
    'typed in gb shell, JSON at a terminal': { format: 'json', out: true, shell: ['shell'] },
    'typed in gb shell, NDJSON at a terminal': { format: 'ndjson', out: true, shell: ['shell'] },
    'typed in gb shell, text on a pipe': { format: 'text', out: false, shell: ['shell'] },
    'typed in gb --admin\'s shell, text at a terminal': { format: 'text', out: true, shell: ['--admin'] },
} as const;
type How = keyof typeof HOWS;

/** A person's run of a command, `how` it is read: what it printed on the stdout, what it said on the stderr, its presentation. */
type Read = { readonly run: CliRun; readonly shown: string; readonly said: string; readonly presentation: Record<string, unknown> | undefined };

async function readAs(world: ClientsWorld, args: readonly string[], how: How, options: Options): Promise<Read> {
    const { format, out, shell } = HOWS[how];
    if (shell !== null) {
        const run = await typedIn(world, shell, format, out, args, options);
        return { run, shown: run.stdout, said: run.stderr, presentation: run.status === 0 && format !== 'ndjson' ? presentationIn(run.stdout, format) : undefined };
    }
    // Under a pseudo-terminal the stdout and the stderr are one, as a terminal shows them.
    const run = await world.gb(['--format', format, ...args], { ...options, terminal: out });
    const shown = out ? shownOf(run) : run.stdout;
    return { run, shown, said: out ? shown : run.stderr, presentation: run.status === 0 ? presentationIn(shown, format) : undefined };
}

/** Each way a command is read, and whether it comes in clear with no consent, or masked: run alone it never does. */
const READS: ReadonlyArray<readonly [How, readonly string[], 'clear' | 'masked']> = [
    ['alone, text under a pseudo-terminal', [], 'masked'], ['alone, JSON under a pseudo-terminal', [], 'masked'], ['alone, text on a pipe', [], 'masked'],
    ['typed in gb shell, text at a terminal', [], 'clear'], ['typed in gb shell, text at a terminal', ['--consent', 'masked'], 'masked'],
    ['typed in gb shell, JSON at a terminal', [], 'masked'], ['typed in gb shell, NDJSON at a terminal', [], 'masked'], ['typed in gb shell, text on a pipe', [], 'masked'],
];

// @lesson -- red with the clear by default of any command read in text at a terminal (apps/cli/src/context.ts, clearByDefault): run alone
// under a pseudo-terminal, as an agent's host runs it, gb search read the clear with no flag, its audit line written; and with no shell of
// the data plane (apps/cli/src/main.ts, runShell), whose lines are the one place a person's text asks it.
test('@lesson gb search, gb chat send, gb chat history and gb tools private: run alone -- in text under a pseudo-terminal, in JSON, on a pipe -- masked, no audit line; typed in gb shell in text at a terminal in clear with no flag, each request\'s audit line written and named on its line; in the shell --consent masked, JSON, NDJSON and a stdout no terminal shows masked; a key issued with --clear forbidden answered masked in the shell, POLICY_REQUIRES_MASKED by the key, exit 0, its next step said, no audit line', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat', 'history'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot for USD 1,250.75.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(passage!.text)![0];
    const question = join(world.home, 'TEST-question.txt');
    writeFileSync(question, 'What did Orsolya Thrennick sign?');
    const plan = join(world.home, 'TEST-plan.json');
    writeFileSync(plan, JSON.stringify({ steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }, { op: 'max', rows: { step: 1 } }] }));
    world.model.script = () => ({ text: JSON.stringify(chatWritten('TEST noted.', [])) });
    const commands = (conversation: string) => [
        ['gb search', ['search', '--file', question], 'search', 'search'],
        ['gb chat send', ['chat', 'send', conversation, '--file', question, '--want', 'rows'], 'sendMessage', 'sendMessage'],
        ['gb chat history', ['chat', 'history', conversation], 'readHistory', 'readMaskedHistory'],
        ['gb tools private', ['tools', 'private', '--file', plan], 'toolPrivate', 'toolPrivate'],
    ] as const;
    const conversation = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new').conversationId;
    let reads = 0;
    for (const [command, args, clear, masked] of commands(conversation)) {
        for (const [how, extra, expected] of READS) {
            const what = `${command}${extra.length > 0 ? ` ${extra.join(' ')}` : ''}, ${how}`;
            // The key's buckets refilled first: eight reads of one command pass the burst of the narrowest.
            world.h.clock.advance(20_000);
            const [lines, from] = [await servedInClear(world), world.h.lines.length];
            const read = await readAs(world, [...args, ...extra], how, agent);
            reads += 1;
            assert.equal(read.run.status, 0, `${what}: ${read.shown}${read.said}`);
            const answered = answeredSince(world, from);
            if (expected === 'clear') {
                assert.deepEqual([read.presentation, answered.operation, await servedInClear(world) - lines, typeof answered.released], [RENDERED, clear, 1, 'string'],
                    `${what}: rendered, its audit line written and named on the request's line`);
                assert.ok(read.shown.includes('Orsolya Thrennick') || read.shown.includes('1250.75'), `${what}: a value in clear: ${read.shown}`);
            } else {
                const presentation = HOWS[how].format === 'ndjson' || answered.operation === 'readMaskedHistory' ? MASKED : read.presentation;
                assert.deepEqual([presentation, answered.operation, await servedInClear(world) - lines, answered.released], [MASKED, masked, 0, undefined], `${what}: masked, no audit line`);
                assert.ok(!read.shown.includes('Orsolya Thrennick') && !read.shown.includes('1250.75'), `${what}: no value in clear: ${read.shown}`);
            }
        }
    }
    assert.equal(reads, 32, 'four commands, each read eight ways');
    // A key whose level forbids the clear, issued by the administrator: masked in the shell, said why and what to do, never refused.
    const forbidden = join(world.home, 'TEST-forbidden.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'search,chat,history', '--clear', 'forbidden', '--out', forbidden]), 'gb --admin keys create --clear forbidden');
    const narrowed = { env: { GB_CREDENTIALS: forbidden } };
    const its = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], narrowed), 'gb chat new, the forbidden key').conversationId;
    for (const [command, args, clear] of commands(its)) {
        const [lines, from] = [await servedInClear(world), world.h.lines.length];
        const read = await readAs(world, args, 'typed in gb shell, text at a terminal', narrowed);
        assert.equal(read.run.status, 0, `${command}, the forbidden key: answered, never refused: ${read.shown}${read.said}`);
        assert.deepEqual([read.presentation, answeredSince(world, from).operation, await servedInClear(world) - lines], [BY_KEY, clear, 0], `${command}, the forbidden key: masked by the key, no audit line`);
        assert.ok(read.said.includes('gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by key\n')
            && read.said.includes(`gb: next step: ${(await clearSteps()).key}\n`), `${command}, the forbidden key: its reason and its next step: ${read.said}`);
        const alone = await readAs(world, args, 'alone, text under a pseudo-terminal', narrowed);
        assert.ok(alone.run.status === 0 && !alone.shown.includes('next step'), `${command}, the forbidden key run alone: asked masked, no step: ${alone.shown}`);
        reads += 1;
    }
    assert.equal(reads, 36, 'and each command with the forbidden key');
});

// @lesson -- red with the clear by default of any command read in text at a terminal (apps/cli/src/context.ts, clearByDefault): gb identities
// list run alone under a pseudo-terminal listed every identity's forms in clear; and with no shell of the data plane (apps/cli/src/main.ts).
test('@lesson gb identities list: run alone in text under a pseudo-terminal, with the data session or under gb --admin, masked, no audit line; typed in gb shell or in gb --admin\'s shell in text at a terminal in clear, its audit line written and named on its line; in the shell --consent masked and JSON masked; the project\'s switches forbidding every family, answered masked in the shell, POLICY_REQUIRES_MASKED by the project, exit 0, its next step said', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent, person } = await personMakesAgent(world, { operations: ['ingest'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    await worker.settled();
    let reads = 0;
    for (const [how, prefix, extra, expected] of [['alone, text under a pseudo-terminal', [], [], MASKED], ['alone, text under a pseudo-terminal', ['--admin'], [], MASKED],
        ['typed in gb shell, text at a terminal', [], [], RENDERED], ['typed in gb --admin\'s shell, text at a terminal', [], [], RENDERED],
        ['typed in gb shell, text at a terminal', [], ['--consent', 'masked'], MASKED], ['typed in gb shell, JSON at a terminal', [], [], MASKED]] as const) {
        const what = `${prefix.length > 0 ? 'gb --admin ' : ''}identities list${extra.length > 0 ? ` ${extra.join(' ')}` : ''}, ${how}`;
        const lines = await servedInClear(world);
        const from = world.h.lines.length;
        const read = await readAs(world, [...prefix, 'identities', 'list', ...extra], how, person);
        assert.equal(read.run.status, 0, `${what}: ${read.shown}${read.said}`);
        // Under gb --admin, run alone or as its shell's line, the administrator's session opens and closes around the list's request.
        const answered = world.h.lines.slice(from).filter((l) => l.message === 'http_answered' && l.operation === 'listIdentities');
        assert.equal(answered.length, 1, what);
        assert.deepEqual([read.presentation, await servedInClear(world) - lines, typeof (answered[0]!.outcome as { released?: unknown } | undefined)?.released],
            [expected, expected === RENDERED ? 1 : 0, expected === RENDERED ? 'string' : 'undefined'], what);
        assert.equal(read.shown.includes('Orsolya Thrennick'), expected === RENDERED, `${what}: ${read.shown}`);
        reads += 1;
    }
    assert.equal(reads, 6, 'read six ways');
    const shut = Object.fromEntries(EXIT_FAMILIES.map((family) => [family, 'forbidden']));
    ok(await world.gb(['--admin', 'policy', 'set', '--families', JSON.stringify(shut)]), 'gb --admin policy set --families, every family forbidden');
    const lines = await servedInClear(world);
    const read = await readAs(world, ['identities', 'list'], 'typed in gb shell, text at a terminal', person);
    const byProject = { requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'POLICY_REQUIRES_MASKED', families: familyExits({ forbidden: [...EXIT_FAMILIES], key: null, app: null, host: null }) };
    assert.deepEqual([read.run.status, read.presentation, await servedInClear(world) - lines], [0, byProject, 0], `the project's switches: masked, never refused, no audit line: ${read.shown}`);
    assert.ok(read.said.includes('gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by project\n')
        && read.said.includes(`gb: next step: ${(await clearSteps()).project}\n`), `its reason and its next step: ${read.said}`);
    // A walk of the list asked in clear, its pages' presentation in their encrypted replies: in JSON its reason and step once on the stderr.
    const walked = await world.gb(['identities', 'list', '--all', '--consent', 'clear'], person);
    assert.deepEqual([walked.status, walked.stderr.split('\n').filter((line) => line !== '')],
        [0, ['gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by project', `gb: next step: ${(await clearSteps()).project}`]], `the walk: ${walked.stderr}`);
});

// @lesson -- red with the reuse of a key said by a step that names no consent (packages/surface/src/problems.ts, idempotency_key_reused): a
// turn sent in the shell, in clear by its default, then by a script, masked, told to take a new key, never to give the first consent.
test('@lesson a turn\'s key first sent in gb shell, in clear by its default, and run alone again, masked, is refused idempotency_key_reused, exit 6, its step telling to send it again with every input it was sent with, its consent among them, and holding no value of the turn; sent again with --consent clear, the first turn, no turn more', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat', 'history'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const question = join(world.home, 'TEST-question.txt');
    writeFileSync(question, 'What did Orsolya Thrennick sign?');
    world.model.script = () => ({ text: JSON.stringify(chatWritten('TEST noted.', [])) });
    const conversation = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new').conversationId;
    const thread = async () => ok<{ data: unknown[] }>(await world.gb(['chat', 'history', conversation], agent), 'gb chat history').data.length;
    const key = randomUUID();
    const turn = ['chat', 'send', conversation, '--file', question, '--want', 'rows', '--idempotency-key', key];
    const lines = await servedInClear(world);
    const first = await typedIn(world, ['shell'], 'text', true, turn, agent);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.equal(await servedInClear(world) - lines, 1, 'the first send in clear, the shell\'s default');
    const message = first.stdout.split('\n').find((line) => line.startsWith('message: '));
    const turns = await thread();
    const script = await world.gb(turn, agent);
    const refused = JSON.parse(script.stdout) as { code: string; nextStep: string };
    assert.deepEqual([script.status, refused.code, refused.nextStep], [6, 'idempotency_key_reused', PROBLEMS.idempotency_key_reused!.nextStep], script.stdout);
    assert.match(refused.nextStep, /\bwith every input it was sent with, its consent among them\b/u, 'the step: the first request sent again, its consent the first\'s');
    assert.ok(script.stderr.split('\n').includes(`gb: next step: ${refused.nextStep}`), script.stderr);
    for (const value of [key, conversation, 'Orsolya', 'sign?']) assert.ok(!refused.nextStep.includes(value), `the step holds no value of the turn: ${value}`);
    const again = await world.gb([...turn, '--consent', 'clear'], agent);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.deepEqual([`message: ${String((JSON.parse(again.stdout) as { message: unknown }).message)}`, await thread()], [message, turns], 'the first turn, no turn more');
});

// @lesson -- red with a walk of every page that prints its items alone (apps/cli/src/main.ts, allPages; packages/sdk/src/client.ts,
// paginate): `gb chat history --all` asked in clear by a key the clear is forbidden to said nothing of why its messages came masked, nor
// what opens the clear, in any format, an empty walk's page lost whole; and with a single page in NDJSON whose presentation no line held.
test('@lesson a walk of every page (--all) asked in clear by a key the clear is forbidden to: its items alone on the stdout, and once on the stderr, in text, JSON and NDJSON, the reason and the key\'s next step, a walk of one empty page the same; a single page in NDJSON its presentation on its last line; asked masked, or by a key that may ask the clear, no step', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat', 'history'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'Orsolya Thrennick signed the lease of the TEST depot.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const question = join(world.home, 'TEST-question.txt');
    writeFileSync(question, 'What did Orsolya Thrennick sign?');
    world.model.script = () => ({ text: JSON.stringify(chatWritten('TEST noted.', [])) });
    const forbidden = join(world.home, 'TEST-forbidden.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'search,chat,history', '--clear', 'forbidden', '--out', forbidden]), 'gb --admin keys create --clear forbidden');
    const narrowed = { env: { GB_CREDENTIALS: forbidden } };
    const [said, empty] = [ok<{ conversationId: string }>(await world.gb(['chat', 'new'], narrowed), 'gb chat new').conversationId,
        ok<{ conversationId: string }>(await world.gb(['chat', 'new'], narrowed), 'gb chat new, an empty one').conversationId];
    for (const _ of [1, 2]) ok(await world.gb(['chat', 'send', said, '--file', question, '--want', 'rows'], narrowed), 'gb chat send');
    const messages = ok<{ data: unknown[] }>(await world.gb(['chat', 'history', said], narrowed), 'gb chat history').data.length;
    assert.ok(messages >= 2, `the control: a thread of more than one page of one message: ${messages}`);
    const step = ['gb: the reply is masked, POLICY_REQUIRES_MASKED: the clear is forbidden by key', `gb: next step: ${(await clearSteps()).key}`];
    for (const format of ['text', 'json', 'ndjson'] as const) {
        for (const [what, conversation, count] of [['a thread of several pages', said, messages], ['a thread of one empty page', empty, 0]] as const) {
            world.h.clock.advance(20_000);
            const from = world.h.lines.length;
            const walked = await world.gb(['--format', format, 'chat', 'history', conversation, '--all', '--limit', '1', '--consent', 'clear'], narrowed);
            assert.equal(walked.status, 0, `${what}, ${format}: ${walked.stdout}${walked.stderr}`);
            const pages = world.h.lines.slice(from).filter((l) => l.message === 'http_answered' && l.operation === 'readHistory').length;
            assert.ok(count === 0 ? pages === 1 : pages >= 2, `${what}, ${format}: ${pages} pages read`);
            assert.deepEqual(walked.stderr.split('\n').filter((line) => line !== ''), step, `${what}, ${format}: the step once, whatever the pages`);
            const out = walked.stdout.trim();
            const items = format === 'ndjson' ? out.split('\n').filter((line) => line !== '').length
                : format === 'json' ? (JSON.parse(out) as { data: unknown[] }).data.length : (JSON.parse(out.split('\n')[0]!.slice('data: '.length)) as unknown[]).length;
            assert.equal(items, count, `${what}, ${format}: the items alone on the stdout: ${out.slice(0, 300)}`);
        }
    }
    // A single page in NDJSON: its messages, then its other members on a last line, the presentation its program reads.
    const page = await world.gb(['--format', 'ndjson', 'chat', 'history', said, '--consent', 'clear', '--limit', '1'], narrowed);
    const last = JSON.parse(page.stdout.trim().split('\n').at(-1)!) as Record<string, unknown>;
    assert.deepEqual([page.status, last.presentation, typeof last.nextCursor, page.stderr], [0, BY_KEY, 'string', ''], `a single page in NDJSON: ${page.stdout}`);
    // The controls: a walk asked masked, and one asked in clear by a key that may ask it, say no step.
    world.h.clock.advance(20_000);
    const masked = await world.gb(['--format', 'text', 'chat', 'history', said, '--all', '--limit', '1'], narrowed);
    assert.deepEqual([masked.status, masked.stderr], [0, ''], `asked masked: ${masked.stderr}`);
    const its = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new, a key that may ask the clear').conversationId;
    ok(await world.gb(['chat', 'send', its, '--file', question, '--want', 'rows'], agent), 'gb chat send, a key that may ask the clear');
    const rendered = await world.gb(['--format', 'ndjson', 'chat', 'history', its, '--all', '--limit', '1', '--consent', 'clear'], agent);
    assert.deepEqual([rendered.status, rendered.stderr], [0, ''], `rendered: ${rendered.stderr}`);
    assert.ok(rendered.stdout.includes('Orsolya Thrennick'), `the control: the walk in clear: ${rendered.stdout.slice(0, 300)}`);
});
