// The CLI's help, as a program reads it and as a person does (apps/cli/src/help.ts, commands/describe.ts, main.ts), over every command of the
// table and each of the CLI's own: a help lists the flags its command's line reads and no other; where text is asked, or at a terminal where no
// format is, it prints the commands by their groups, a line each within the terminal's width, and of a command its line, what it does, each
// flag with what it is for and whether it is required, by the declaration, and the guide's example; everywhere else it is JSON. In process, in
// a home that does not exist, which no help reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { GLOBAL_FLAGS, kebab, parseFlags, readArgv, tokensFrom, type FlagSpec } from '../../apps/cli/src/args.ts';
import { INIT_FLAGS, PROFILE_FLAGS } from '../../apps/cli/src/commands/local.ts';
import { PATTERNS, commandOf, deletedOf, flagsOf, inputsOf, spaceNamed, type CommandRun, type Context, type Pattern } from '../../apps/cli/src/context.ts';
import { EXAMPLES } from '../../apps/cli/src/help.ts';
import { handlerOf, main, ownFlags } from '../../apps/cli/src/main.ts';
import type { Manifest } from '../../apps/cli/src/profile.ts';
import { CLI_COMMANDS, LOCAL_COMMANDS, OPERATIONS, type ClientOperation, type OperationId } from '../../packages/sdk/src/index.ts';
import { REPO } from './testing/world.ts';

type Spec = ReadonlyMap<string, FlagSpec>;
type View = { readonly command: string; readonly arguments: ReadonlyArray<{ readonly name: string; readonly flag: string }>; readonly flags: readonly string[]; readonly globalFlags: readonly string[] };

/** `gb <argv>` run by main in this process, its stdout a terminal of `out` columns and its stderr one of `err`, or none where null. */
async function gb(argv: readonly string[], out: number | null = null, err: number | null = null) {
    const said = { out: '', err: '' };
    const refused = (): never => { throw new Error('TEST: a help reads nothing'); };
    const status = await main({
        argv, env: { HOME: '/TEST-no-home', LANG: 'C' }, cwd: '/', platform: process.platform, signal: new AbortController().signal,
        streams: { out: (text) => { said.out += text; }, err: (text) => { said.err += text; } },
        stdin: refused, lines: refused, input: refused, read: refused, terminal: { out: out !== null, outColumns: out, errColumns: err },
    });
    return { status, ...said };
}

const operationOf = (pattern: Pattern) => OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
const specOf = (pattern: Pattern): Spec => flagsOf(operationOf(pattern), ownFlags(pattern));

/** The words that name a command on a line, an embedded flag's value TEST. */
const wordsOf = (command: string): string[] => command.split(' ').slice(1).flatMap((word, i, all) => (!word.startsWith('<') ? [word] : all[i - 1]?.startsWith('--') === true ? ['TEST'] : []));

/** The flags of `gb profile add`'s line: its parser's, and the global one it writes in the profile. */
const PROFILE_LINE: Spec = new Map([...PROFILE_FLAGS, ['no-keep', { kind: 'switch' }]]);

/** Each command, the core's and the CLI's own: the words that name it, and the flags its line is read by. */
const COMMANDS: ReadonlyArray<readonly [string, readonly string[], Spec]> = [
    ...PATTERNS.map((pattern) => [pattern.view.command, wordsOf(pattern.view.command), specOf(pattern)] as const),
    ...LOCAL_COMMANDS.map(({ command }) => [command, wordsOf(command), command === 'gb init' ? INIT_FLAGS : command === 'gb profile add' ? PROFILE_LINE : new Map()] as const),
];

/** A command's flags as its help in text lists them: the names a line gives it by, whether it is required, and what it is for. */
function flagsSaid(help: string): Array<{ readonly flags: string[]; readonly required: string; readonly says: string }> {
    const heads = /\nIts flags:\n(.*?)\n\n/s.exec(help)?.[1]?.split(/\n(?= {2}--)/) ?? [];
    return heads.map((head) => {
        const [names, mark, says] = /^ {2}(--.*?)(?: \((required.*?)\))?\n {6}(?=\S)(?! *\()(.*)$/s.exec(head.replace(/\n {6}(?=[^ (]*\))/g, ' '))!.slice(1) as [string, string | undefined, string];
        return { flags: [...names.matchAll(/--(?:\[no-\])?([a-z][a-z-]*)/g)].map(([, flag]) => flag!), required: mark ?? '', says: says.replace(/\s+/g, ' ') };
    });
}

/** What a command runs with where nothing answers it, `manifest` its folder's. */
const contextOf = (manifest: Manifest | null) => ({
    format: 'json', io: { env: {}, cwd: '/', platform: 'TEST', streams: { out: () => {}, err: () => {} } }, manifest, globals: new Map(), profile: {}, keychain: {}, shell: false,
}) as unknown as Context;

/** The flags a command asks for by their name as it runs, with --out and with none: all that one which prepares nothing of its line reads. It is stopped where it would leave the process. */
async function askedBy(pattern: Pattern): Promise<ReadonlySet<string>> {
    const asked = new Set<string>();
    for (const out of ['/TEST-no-home/out', undefined]) {
        const flags = new Map<string, string>();
        flags.get = (name) => { asked.add(name); return name === 'out' ? out : undefined; };
        flags.has = (name) => { asked.add(name); return false; };
        const run = { pattern, operation: operationOf(pattern), parsed: { spec: specOf(pattern), flags, positionals: [], positionalsAt: [] }, client: {}, options: {}, status: () => 0 } as unknown as CommandRun;
        await assert.rejects(async () => handlerOf(pattern)!.run(contextOf(null), run, undefined));
    }
    return asked;
}

// @lesson -- red with a command's help made off its operation's inputs (apps/cli/src/commands/describe.ts, describeCommand): `gb auth login`'s
// told --nonce-salt and --provider-token, which the sign-in makes by itself, and no help told --no-browser or any flag of the CLI's.
test('@lesson each flag a command\'s help lists is read by its line, and each its line reads is listed, over every command and each of the CLI\'s own, in JSON and in text, the global flags among them; an input the command makes by itself is none of it', async () => {
    const globals = Object.keys(GLOBAL_FLAGS);
    for (const [command, words, spec] of COMMANDS) {
        const line = command === 'gb --admin' ? ['--admin'] : words;
        const help = await gb([...line, '--help']);
        const view = JSON.parse(help.out) as View;
        const text = (await gb([...line, '--help', '--format', 'text'])).out;
        assert.deepEqual([help.status, view.command], [0, command]);
        const read = [...spec].filter(([, { idle }]) => idle !== true).map(([flag]) => flag).sort();
        assert.deepEqual(flagsSaid(text).flatMap(({ flags }) => flags).sort(), read, `${command}: its flags in text`);
        const said = /\nFlags of any command:\n(.*?)\n\n/s.exec(text)![1]!;
        assert.deepEqual([view.globalFlags, [...said.matchAll(/^ {2}--([a-z-]+)/gm)].map(([, flag]) => flag)], [globals.map((flag) => `--${flag}`), globals], `${command}: the flags of any command`);
        // Each global flag is taken off this command's line, whatever stands before it.
        for (const flag of globals) assert.ok(readArgv([...words, ...(GLOBAL_FLAGS[flag] === 'switch' ? [`--${flag}`] : [`--${flag}`, 'TEST'])]).globals.has(flag), `${command} --${flag}`);
        if (view.flags === undefined) continue;
        assert.deepEqual([view.flags, view.arguments.map(({ flag }) => flag.slice(2)).filter((flag) => !read.includes(flag))], [read, []], `${command}: its flags in JSON`);
        // What the help lists is what the line takes, and nothing else: a flag beside them is refused.
        for (const flag of read) assert.ok(parseFlags([`--${flag}=true`], spec).flags.has(flag), `${command} --${flag}`);
    }
    // A command prepares its operation's inputs off its line (cliFlags.test.ts), or prepares nothing, and reads only what it asks for.
    const unprepared = PATTERNS.filter((pattern) => handlerOf(pattern) !== undefined && handlerOf(pattern)!.prepare === undefined);
    assert.ok(unprepared.some(({ view }) => view.command === 'gb auth login'), 'the control: the sign-in prepares none of its operation\'s inputs');
    for (const pattern of unprepared) {
        const listed = (JSON.parse((await gb([...pattern.words, '--help'])).out) as View).flags;
        const asked = await askedBy(pattern);
        assert.deepEqual(listed.filter((flag) => !asked.has(flag)), [], `${pattern.view.command}: each flag listed is one it asks for`);
    }
});

// @lesson -- red with a flag taken and ignored in silence (apps/cli/src/commands/auth.ts, login, main), which its help listed.
test('@lesson a line that gives `gb auth login` what its exchange takes and the command makes by itself, --nonce-salt, --provider-token or --use, runs as one without, and is told on the stderr that the flag does nothing, never by its value', async () => {
    const pattern = PATTERNS.find(({ view }) => view.command === 'gb auth login')!;
    const said = async (line: readonly string[]) => {
        let err = '';
        const ctx = { ...contextOf(null), io: { ...contextOf(null).io, streams: { out: () => {}, err: (text: string) => { err += text; } } } } as Context;
        // A line that names the two places a session goes to is refused before anything is asked of a person.
        const run = { pattern, operation: operationOf(pattern), parsed: parseFlags([...line, '--keychain', '--out', 'TEST'], specOf(pattern)), client: {}, options: {}, status: () => 0 } as unknown as CommandRun;
        await assert.rejects(async () => handlerOf(pattern)!.run(ctx, run, undefined), { code: 'usage' });
        return err;
    };
    assert.equal(await said([]), '', 'the control');
    const line = ['--nonce-salt', 'TEST-value', '--provider-token', 'TEST-value', '--use', 'TEST-value'];
    assert.equal(await said(line), ['nonce-salt', 'provider-token', 'use'].map((flag) => `gb: --${flag} does nothing here: gb auth login makes it by itself\n`).join(''));
});

/** A folder's manifest that names all it can, one Space. */
const MANIFEST = { format: 'gb-manifest/1', profile: 'TEST', endpoint: 'https://test.example', project: 'TEST-project', app: 'TEST-app', spaces: ['TEST-space'] } as Manifest;

// @lesson -- red with a help of one JSON line at a terminal (apps/cli/src/main.ts, main): `gb --help` was 29,852 characters of it. Red too with
// a flag of any command that says nothing of what it is for, as an input the declaration gives by its type alone.
test('@lesson a command\'s help in text says its line, what it does, and of each flag what it is for and whether it is required, by its operation\'s declaration and the folder\'s manifest, over every command and each of the CLI\'s own', async () => {
    const ids = new Set(CLI_COMMANDS.map(({ operationId }) => operationId).filter((id) => /[A-Z]/.test(id)));
    for (const pattern of PATTERNS) {
        const { command, session } = pattern.view;
        const [operation, spec] = [operationOf(pattern), specOf(pattern)];
        const text = (await gb([...wordsOf(command), '--help', '--format', 'text'])).out;
        const [line, does] = text.split('\n\n').map((part) => part.replace(/\s+/g, ' ')) as [string, string];
        assert.ok(line.startsWith(`${session === 'admin' ? 'gb --admin' : 'gb'} ${pattern.words.join(' ')}`) && /^[A-Z].*[.]$/.test(does), `${command}: ${line}: ${does}`);
        // What the declaration requires of the caller: none of what the client makes, nor of what the command does by itself.
        const needed = operation.inputs.filter(({ name, required, minted, in: at }) => required && !minted && at !== 'key' && at !== 'reply' && spec.get(kebab(name))?.idle !== true).map(({ name }) => name);
        const deleted = deletedOf(operation);
        const given = inputsOf(contextOf(MANIFEST), pattern, operation, { spec, flags: new Map(deleted === undefined ? [] : [[kebab(deleted), 'TEST']]), positionals: [], positionalsAt: [] });
        const flags = flagsSaid(text).map((said) => ({ ...said, inputs: said.flags.flatMap((flag) => { const { input, fills } = spec.get(flag)!; return input === undefined ? fills ?? [] : [input]; }) }));
        for (const { flags: [flag], required, says, inputs } of flags) {
            assert.ok(says.length > 8, `${command} --${flag}: what it is for: ${says}`);
            // The revision an app's change is made on is required by its route alone, which answers 428 with none.
            assert.equal(required !== '', inputs.some((name) => needed.includes(name) || name === 'ifMatch'), `${command} --${flag}: ${required}`);
            assert.equal(required.includes('manifest'), required !== '' && inputs.some((name) => name in given && name !== deleted), `${command} --${flag}: ${required}`);
            if (required === 'required') assert.ok([...inputs.map((name) => `<${name}>`), `--${flag}`].some((said) => line.includes(said)), `${command} --${flag}: on its line, ${line}`);
        }
        assert.deepEqual(needed.filter((name) => !flags.some(({ inputs }) => inputs.includes(name))), [], `${command}: each thing it requires, by a flag`);
        assert.deepEqual((text.match(/\b[a-z]+(?:[A-Z][a-z]+)+\b/g) ?? []).filter((word) => ids.has(word)), [], `${command}: no operation by its id, which nobody types`);
        for (const printed of text.replace(/\nExample:\n.*?\n\n/s, '\n').split('\n')) assert.ok(printed.length <= 80, `${command}: ${printed}`);
    }
    for (const { command, usage } of LOCAL_COMMANDS) {
        const text = (await gb([...(command === 'gb --admin' ? ['--admin'] : wordsOf(command)), '--help', '--format', 'text'])).out;
        assert.equal(text.split('\n\n')[0]!.replace(/\s+/g, ' '), usage, command);
        const needed = usage.replace(/\[[^\]]*\]/g, '');
        for (const { flags, required, says } of flagsSaid(text)) assert.deepEqual([required === 'required', says.length > 8], [needed.includes(`--${flags[0]}`), true], `${command} --${flags[0]}`);
    }
});

// @lesson -- red with the flag's own words out of the help (apps/cli/src/help.ts): the declaration's stand there, of a member that is true or false, and say of no form of it
// what it does to what was read before. Red with a version opened said to give its type back to texts, which the other flag does.
test('@lesson the help of the two commands that say who fills a type tells a person what each form of the flag does, and what it leaves as it is; a version opened is not its type given back to texts', async () => {
    for (const [words, leaves] of [[['types', 'declare'], /holds whatever the type had, in a declaration made again too; without it, the type keeps what it had/], [['types', 'state'], /What was read before stays as it is/]] as const) {
        const said = flagsSaid((await gb([...words, '--help', '--format', 'text'])).out).find(({ flags }) => flags.includes('typed-writes-only'));
        assert.match(said!.says, /typed writes .*, whoever sends them.*--no-typed-writes-only: texts fill it/, words.join(' '));
        assert.match(said!.says, leaves, words.join(' '));
    }
    const state = flagsSaid((await gb(['types', 'state', '--help', '--format', 'text'])).out).find(({ flags }) => flags.includes('state'));
    assert.match(state!.says, /open, it takes them again, a text's only where texts fill the type, which --no-typed-writes-only says and this does not/);
});

test('@lesson `gb --help` in text lists every command by its group, its first word, a line each within the terminal\'s width whatever it is, a star before an administrator\'s; words that begin commands, those alone', async () => {
    for (const width of [40, 60, 80, 100, 200]) {
        const lines = (await gb(['--help'], width)).out.split('\n');
        assert.deepEqual(lines.filter((line) => line.length > width && !/^  --/.test(line)), [], `${width} columns`);
        let group = '';
        const listed = lines.flatMap((line) => {
            if (/^[a-z][a-z' -]*$/.test(line)) group = line;
            const [, star, words] = /^([* ]) ([a-z-].*?)(?: {2,}\S.*)$/.exec(line) ?? [];
            if (words !== undefined && !line.startsWith('  --')) return [`${star === '*' ? 'admin ' : ''}gb ${group === 'gb\'s own' ? '' : `${group} `}${words}`];
            return /^[a-z]+ {2,}\S/.test(line) ? [`gb ${line.split(' ')[0]}`] : [];
        });
        const own = ['gb init', 'gb mcp serve', 'gb profile add <name>', 'gb shell'];
        assert.deepEqual(listed.filter((command) => !own.includes(command)), CLI_COMMANDS.map(({ command, session }) => `${session === 'admin' ? 'admin ' : ''}${command}`), `${width} columns: every command once, in its group`);
        assert.deepEqual(listed.filter((command) => own.includes(command)), own, `${width} columns: the CLI's own`);
        assert.ok(lines.some((line) => line.startsWith('  --admin [<command>]')), 'and gb --admin');
        assert.equal(lines.join(' ').split('gb --help --format text | less').length, 2, `${width} columns: how to read it page by page, once`);
    }
    const group = (await gb(['keys', '--help'], 80)).out;
    assert.doesNotMatch(group, /\| less/, 'a group\'s help, which a screen holds');
    const keys = group.split('\n\nkeys\n')[1]!.trimEnd().split('\n').map((line) => line.slice(2).split(/ {2,}/)[0]);
    assert.deepEqual(keys, CLI_COMMANDS.filter(({ command }) => command.startsWith('gb keys ')).map(({ command }) => command.slice('gb keys '.length)), 'gb keys --help: its own alone');
});

// @lesson -- red with JSON at a terminal, or text where a program reads (apps/cli/src/main.ts, main).
test('@lesson a help prints for a person at a terminal where no format is asked, and wherever text is; as JSON where its stdout is no terminal or a format of a program\'s is asked; a command\'s answer stays JSON at a terminal, `gb describe <command>` among them', async () => {
    for (const line of [['--help'], ['keys', '--help'], ['keys', 'create', '--help'], ['init', '--help'], ['--admin', '--help'], ['mcp', 'serve', '--help']]) {
        const [person, program] = [(await gb([...line, '--format', 'text'])).out, (await gb(line)).out];
        assert.ok(!person.startsWith('{') && typeof JSON.parse(program) === 'object', line.join(' '));
        assert.equal((await gb(line, 80)).out, person, `${line.join(' ')}: at a terminal, as text is`);
        for (const format of ['json', 'ndjson']) assert.equal((await gb([...line, '--format', format], 80)).out, program, `${line.join(' ')} --format ${format}, at a terminal`);
        assert.equal((await gb(line, null, 80)).out, program, `${line.join(' ')}: its stderr alone a terminal`);
        assert.notEqual((await gb(line, 80, 80)).err, line[0] === 'mcp' ? 'TEST' : '', `${line.join(' ')}: headed as text is`);
    }
    for (const line of [['describe', 'keys', 'create'], ['--admin', 'describe'], ['describe', 'init'], ['--version']]) {
        assert.equal((await gb(line, 80, 80)).out, (await gb(line)).out, `${line.join(' ')}: JSON at a terminal too`);
        assert.equal(typeof JSON.parse((await gb(line, 80)).out), 'object');
    }
    assert.equal((await gb(['describe', 'keys', 'create', '--format', 'text'])).out, (await gb(['keys', 'create', '--help', '--format', 'text'])).out, 'gb describe in text, the same help');
    const refused = await gb(['TEST-nothing', '--help'], 80, 80);
    assert.deepEqual([refused.status, (JSON.parse(refused.out) as { code: string }).code], [2, 'usage'], 'a help refused: its problem as any command\'s');
});

/** The lines of a shell the guide shows, a line that goes on after a backslash one with the next, each with the command it names. */
function guideLines(): Map<string, string[]> {
    const lines = new Map<string, string[]>();
    const folder = join(REPO, 'docs', 'guide');
    for (const page of readdirSync(folder).filter((name) => name.endsWith('.md'))) {
        for (const [, block] of readFileSync(join(folder, page), 'utf8').matchAll(/^```sh\n(.*?)^```/gms)) {
            for (const line of block!.split(/(?<!\\)\n/)) {
                const typed = /(?:^|[|] |"? )gb ([a-z-][^']*)/.exec(line.replaceAll('\\\n', ' '))?.[1];
                if (typed === undefined || line.startsWith('<')) continue;
                const { words, rest } = readArgv(typed.trim().split(/\s+/));
                const command = commandOf(words, rest)?.view.command ?? LOCAL_COMMANDS.find((local) => local.command !== 'gb --admin' && wordsOf(local.command).every((word, i) => words[i] === word))?.command;
                if (command !== undefined) lines.set(command, [...(lines.get(command) ?? []), line]);
            }
        }
    }
    return lines;
}

/**
 * A line without the names that are its page's own, which is how the guide's and the help's are alike: each id, whether the page gives it by a
 * variable of its shell, as $TICKETS, or leaves it blank, as <writer's keyId>, is <id>; and a key's file, which the page's steps before it
 * made or had a folder made for, is left out, as the variable that names it and as the flag that writes it.
 */
const alike = (line: string): string => line.replace(/\bGB_CREDENTIALS=\S+ | (?:\\\n {2})?--out \S+/g, '').replace(/\$[A-Z]+|<[^<>]*Id>/g, '<id>');

test('@lesson a command\'s help in text gives an example wherever the guide shows a line of it, one of the guide\'s but for the names that are its page\'s own, and none of its own making', async () => {
    const shown = guideLines();
    assert.ok(shown.size > 25 && shown.has('gb init') && shown.has('gb types declare') && shown.has('gb chat history --clear'), [...shown.keys()].join(', '));
    for (const [command, words] of COMMANDS) {
        const text = (await gb([...(command === 'gb --admin' ? ['--admin'] : words), '--help', '--format', 'text'])).out;
        const example = /\nExample:\n(.*?)\n\n/s.exec(text)?.[1]!.replace(/^ {2}/gm, '');
        assert.equal(example === undefined, shown.get(command) === undefined, `${command}: ${example ?? shown.get(command)?.[0]}`);
        if (example !== undefined) assert.ok(shown.get(command)!.some((line) => alike(line) === alike(example)), `${command}: ${example}`);
    }
});

// @lesson -- red with a page's own names in an example (apps/cli/src/help.ts, EXAMPLES): `gb changes --help` gave `--spaces $TICKETS`, which a
// shell reads as nothing; and with a deletion that leaves the CLI to choose the Space, refused in a folder of two.
test('@lesson each example of a help is typed as it stands, or once its blanks hold ids: a shell reads it with no variable and no file of anybody\'s, and the CLI takes its line, in a folder whose manifest names two Spaces', () => {
    const ctx = contextOf({ ...MANIFEST, spaces: ['TEST-space', 'TEST-other'] } as Manifest);
    const examples = COMMANDS.filter(([command]) => EXAMPLES[command] !== undefined);
    assert.ok(examples.length > 25 && examples.length === Object.keys(EXAMPLES).length);
    for (const [command, words, spec] of examples) {
        const example = EXAMPLES[command]!;
        // The words the shell gives gb, here a function that prints them; a variable set nowhere ends it.
        const { status, stderr, stdout } = spawnSync('sh', ['-uc', `gb() { printf '%s\\0' "$@"; }\n${example.replace(/<[^<>]+>/g, '1')}`], { env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8' });
        assert.deepEqual([status, stderr, /[$]|\.env\b/.test(example)], [0, '', false], `${command}: ${example}`);
        const line = readArgv(stdout.split('\0').slice(0, -1));
        const pattern = PATTERNS.find(({ view }) => view.command === command);
        assert.equal(commandOf(line.words, line.rest)?.view.command, pattern?.view.command, command);
        assert.doesNotThrow(() => {
            const parsed = parseFlags(tokensFrom(line, (pattern?.words ?? words).length).tokens, spec);
            if (pattern === undefined) return;
            const given = { pattern, operation: operationOf(pattern), parsed };
            spaceNamed(ctx, given);
            inputsOf(ctx, pattern, given.operation, parsed);
        }, `${command}: ${example}`);
    }
});
