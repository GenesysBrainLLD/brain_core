// The CLI's flags over its whole table (apps/cli/src/args.ts, main.ts): each flag of a command reaches it, no global flag taking it first, and
// gives the input its help says; a switch given both ways the last one's, but for who fills a type; a list of objects is one JSON value, known by
// its input's schema and held to it before any request, a list of lists of names that or a list a flag, every other list repeated, parted at its
// commas or one JSON list; and a shell's line gives a flag's JSON as one word, its blanks and its quotes in it. No core here: a type declared,
// closed and opened again through these flags, read back from the core, is typedWrites.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GenesysBrainError, LOCAL_COMMANDS, OPERATIONS, SCHEMAS, type ClientInput, type ClientOperation, type OperationId } from '../../packages/sdk/src/index.ts';
import { GLOBAL_FLAGS, flagOf, parseFlags, readArgv, shellWords, tokensFrom, valueOf, type FlagSpec } from '../../apps/cli/src/args.ts';
import { describeCommand } from '../../apps/cli/src/commands/describe.ts';
import { INIT_FLAGS, PROFILE_FLAGS } from '../../apps/cli/src/commands/local.ts';
import { remove } from '../../apps/cli/src/commands/chat.ts';
import { PATTERNS, flagsOf, inputsOf, namedOnce, type CommandLine, type Context, type Pattern } from '../../apps/cli/src/context.ts';
import { ownFlags } from '../../apps/cli/src/main.ts';

type Flags = ReadonlyMap<string, FlagSpec>;
type Argument = { readonly name: string; readonly flag: string | null; readonly syntax?: string; readonly schema: { readonly items?: { readonly $ref?: string; readonly properties?: object } } };

const operationOf = (pattern: Pattern) => OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
const flagsIn = (pattern: Pattern): Flags => flagsOf(operationOf(pattern), ownFlags(pattern));
const patternOf = (command: string): Pattern => PATTERNS.find((p) => p.view.command === command)!;
const helpOf = (pattern: Pattern) => describeCommand(pattern, ownFlags(pattern)) as { readonly arguments: readonly Argument[]; readonly flags: readonly string[] };

/** What a line gives a command's operation, `tokens` after its words, read as the CLI reads a line, no manifest beside it. */
function given(pattern: Pattern, tokens: readonly string[]): Record<string, unknown> {
    const line = readArgv([...pattern.words, ...tokens]);
    assert.deepEqual([line.problem, [...line.globals]], [null, []], tokens.join(' '));
    const ctx = { format: 'json', io: {}, manifest: null, globals: new Map(), shell: false } as unknown as Context;
    return inputsOf(ctx, pattern, operationOf(pattern), parseFlags(tokensFrom(line, pattern.words.length).tokens, flagsIn(pattern)));
}

/** A usage error's detail, or what was thrown or answered in its place. */
function refusal(call: () => unknown): string {
    try {
        return `none: ${JSON.stringify(call())}`;
    } catch (error) {
        return error instanceof GenesysBrainError && error.code === 'usage' ? error.detail ?? '' : String(error);
    }
}

/** The CLI's own commands that take flags of their own, each with those its parser reads. */
const LOCAL: Readonly<Record<string, Flags>> = { 'gb init': INIT_FLAGS, 'gb profile add': PROFILE_FLAGS };

/** The forms a line gives a flag in: a switch alone, negated and with its word; any other with its value, after a blank and after an equals sign. */
const formsOf = ([flag, { kind }]: readonly [string, FlagSpec]): string[][] => (kind === 'switch'
    ? [[`--${flag}`], [`--no-${flag}`], [`--${flag}=true`]] : [[`--${flag}`, 'TEST'], [`--${flag}=TEST`]]);

/** The forms of a command's flags a global flag takes, whole or in part, before the command reads them. */
const takenOf = (words: readonly string[], flags: Flags): string[] => [...flags].flatMap(formsOf).filter((form) => {
    const { globals, problem, rest } = readArgv([...words, ...form]);
    return globals.size > 0 || problem !== null || rest.join(' ') !== form.join(' ');
}).map((form) => form.join(' '));

// @lesson -- red with an input under a flag a global flag holds (apps/cli/src/main.ts, RENAMED): `gb types state <type> --version 1` printed the
// CLI's own version and exited 0, the type left open. A flag added to any command under a global flag's name is red here, named.
test('@lesson no flag of a command is one a global flag takes first, over the whole table: its operation\'s inputs and its own, the CLI\'s own commands\' too, after a blank, after an equals sign and negated', () => {
    const wordsOf = (command: string) => command.split(' ').slice(1);
    for (const { command, usage } of LOCAL_COMMANDS) {
        // A global flag a line says is read off it as off any other: `gb profile add`'s --no-keep (localCommands.test.ts).
        const said = [...usage.slice(command.length).matchAll(/--([a-z][a-z-]*)/g)].map(([, flag]) => flag!).filter((flag) => !Object.hasOwn(GLOBAL_FLAGS, flag));
        assert.deepEqual([...(LOCAL[command]?.keys() ?? [])].sort(), said.sort(), `${command}: the flags its line says, each read below`);
    }
    const commands = [...PATTERNS.map((p) => [p.view.command, p.words, flagsIn(p)] as const), ...Object.entries(LOCAL).map(([command, flags]) => [command, wordsOf(command), flags] as const)];
    assert.deepEqual(commands.flatMap(([command, words, flags]) => takenOf(words, flags).map((form) => `${command} ${form}`)), []);
    // The control: an input's flag and a switch, each under a global flag's name -- a switch's, a value's, a negated switch's -- are found.
    const planted: Flags = new Map([['type-version', { kind: 'value' }], ['version', { kind: 'value' }], ['profile', { kind: 'list' }], ['admin', { kind: 'switch' }], ['retry', { kind: 'switch' }]]);
    assert.deepEqual(takenOf(['types', 'state'], planted), ['--version TEST', '--version=TEST', '--profile TEST', '--profile=TEST', '--admin', '--admin=true', '--no-retry']);
});

/** A schema with its $ref followed, as this suite reads it. */
const resolved = (schema: unknown): Readonly<Record<string, unknown>> => {
    const ref = (schema as { readonly $ref?: string }).$ref;
    return (ref === undefined ? schema : SCHEMAS[ref.slice(ref.lastIndexOf('/') + 1)]) as Readonly<Record<string, unknown>>;
};

/** A value of a flag's schema, of the fewest members: a list's of one item, a text "berth" where no enum says another. */
function sampleOf(schema: unknown): unknown {
    const { type, enum: values, items, properties, required } = resolved(schema) as { type?: string | string[]; enum?: unknown[]; items?: unknown; properties?: Record<string, unknown>; required?: string[] };
    const is = (name: string) => [type].flat().includes(name);
    if (values !== undefined) return values[0];
    if (is('array')) return [sampleOf(items ?? { type: 'string' })];
    if (is('object')) return Object.fromEntries((required ?? Object.keys(properties ?? {}).slice(0, 1)).map((name) => [name, sampleOf(properties![name])]));
    return is('boolean') ? true : is('integer') || is('number') ? 1 : 'berth';
}

/** Whether a command fills an input from the flag and does not take its value for one: a file's path, and an ingest's memory published. */
const fills = (command: string, flag: string): boolean => flag === '--file' || (command === 'gb memories ingest' && ['--publish', '--records'].includes(flag));

/** A value as a line gives it: a text or a number as it is, a list of them by its commas, an object and a list of objects or of lists as JSON. */
const textOf = (value: unknown): string => (Array.isArray(value) && value.every((item) => typeof item !== 'object') ? value.join(',') : typeof value === 'object' ? JSON.stringify(value) : String(value));

// @lesson -- red with a flag bound to an input by its own name (apps/cli/src/context.ts, inputsOf) and not by the command's table: `--type-version`
// gave `gb types state` no version. Red too with an argument whose flag the help does not give, or gives as another's.
test('@lesson the flag a command\'s help gives an argument is the one whose value is that input, over the whole table, no argument without one; `gb types state` takes its version as --type-version, --version no flag of it', () => {
    for (const pattern of PATTERNS) {
        const { command } = pattern.view;
        const { arguments: args, flags } = helpOf(pattern);
        const read = [...flagsIn(pattern)].filter(([, spec]) => spec.idle !== true).map(([flag]) => flag);
        assert.deepEqual([args.filter((a) => a.flag === null).map((a) => a.name), flags], [[], read.sort()], `${command}: each argument's flag, every flag it reads listed`);
        // What a deletion deletes stands on every line of it, or the line is refused (inputsOf).
        const deleted = operationOf(pattern).method === 'DELETE' ? args.find((a) => operationOf(pattern).path.endsWith(`{${a.name}}`)) : undefined;
        for (const [flag, spec] of flagsIn(pattern)) if (fills(command, `--${flag}`)) {
            for (const form of formsOf([flag, spec])) assert.deepEqual(given(pattern, form), {}, `${command} ${form.join(' ')}: its handler's to read`);
        }
        for (const { name, flag } of args) {
            if (fills(command, flag!)) continue;
            const spec = flagsIn(pattern).get(flag!.slice(2))!;
            const beside = deleted === undefined || deleted.name === name ? [] : [deleted.flag!, 'berth'];
            const sample = sampleOf(operationOf(pattern).inputs.find((i) => i.name === name)!.schema);
            const forms = spec.kind === 'switch' ? [[[flag!], true], [[`--no-${flag!.slice(2)}`], false]] as const : [[[flag!, textOf(sample)], sample], [[`${flag}=${textOf(sample)}`], sample]] as const;
            for (const [form, value] of forms) assert.deepEqual(given(pattern, [...beside, ...form])[name], value, `${command} ${form.join(' ')}`);
        }
    }
    const state = helpOf(patternOf('gb types state'));
    assert.deepEqual([state.arguments.find((a) => a.name === 'version')!.flag, state.flags.includes('version')], ['--type-version', false]);
    assert.equal(refusal(() => given(patternOf('gb types state'), ['--type-version', 'one'])), '--type-version is a number', 'refused by the flag given, not by its input');
});

// @lesson -- red with the last of two opposite flags held of who fills a type (apps/cli/src/args.ts, parseFlags, `oneWay`): a script that adds --no-typed-writes-only to a line that leaves
// the type to typed writes exits 0, and lets its texts in. Red with any other switch held so: a line of 1.0.x that gives one twice is refused.
test('@lesson who fills a type is said one way on a line: both flags are refused by their names, in either order and however each is written, one given twice alike is one; of every other switch the last holds', () => {
    const ways = (flag: string): ReadonlyArray<readonly [string, boolean]> => [[`--${flag}`, true], [`--${flag}=true`, true], [`--no-${flag}`, false], [`--${flag}=false`, false]];
    const held: string[] = [];
    for (const pattern of PATTERNS) for (const [flag, spec] of flagsIn(pattern)) {
        if (spec.kind !== 'switch') continue;
        for (const [first, one] of ways(flag)) for (const [second, other] of ways(flag)) {
            const read = refusal(() => parseFlags([first, second], flagsIn(pattern)).flags.get(flag));
            if (one !== other && flag === 'typed-writes-only') assert.equal(read, '--typed-writes-only and --no-typed-writes-only say opposite things: give one of them', `${pattern.view.command} ${first} ${second}`);
            else assert.equal(read, `none: ${other}`, `${pattern.view.command} ${first} ${second}`);
        }
        if (spec.oneWay === true) held.push(`${pattern.view.command} --${flag}`);
    }
    assert.deepEqual(held.sort(), ['gb types declare --typed-writes-only', 'gb types state --typed-writes-only']);
});

/** A flag's input of a schema no operation declares. */
const planted = (schema: object): ClientInput => ({ name: 'planted', python: 'planted', in: 'body', required: false, minted: false, schema } as unknown as ClientInput);
const listOf = (items: object) => planted({ type: 'array', items });
const named = (component: string) => ({ $ref: `#/components/schemas/${component}` });
const [FIELD, OPERATION] = [named('TypeField'), named('Operation')];

/** A type's fields, a description holding what parts a list of single values or ends a JSON read by its brackets: commas, quotes, brackets. */
const FIELDS = [
    { name: 'berth', type: 'string', description: 'The berth, as "B-3, north" or [B-3] writes it: the pilot\'s word.', required: true },
    { name: 'tags', type: 'list', description: 'Words on it, an odd " and ]} and \\', required: false, default: ['a,b', ']'] },
];

// @lesson -- red with a list of objects or of lists parted at its commas (apps/cli/src/args.ts, flagOf and valueOf): every `gb types declare`
// refused by the core, each field a text. Red too with the form decided by a flag's name, or by a schema whose component or branch is not read.
test('@lesson a list whose schema holds objects or lists is one JSON value, over the whole table and in every form a schema says it; any other list is repeated, or parted at its commas; `[]` is an empty list, the flag left out none', () => {
    const declare = patternOf('gb types declare');
    const read: Record<'json' | 'commas', string[]> = { json: [], commas: [] };
    for (const pattern of PATTERNS) for (const [flag, spec] of flagsIn(pattern)) {
        const input = operationOf(pattern).inputs.find((i) => i.name === spec.input);
        const sample = input === undefined ? null : sampleOf(input.schema);
        if (!Array.isArray(sample)) continue;
        const json = typeof sample[0] === 'object';
        read[json ? 'json' : 'commas'].push(`${pattern.view.command} --${flag}`);
        const twice = json ? [`--${flag}`, JSON.stringify([...sample, ...sample])] : [`--${flag}`, textOf(sample), `--${flag}`, textOf(sample)];
        assert.deepEqual([spec.json === true, given(pattern, twice)[input!.name]], [json, [...sample, ...sample]], `${pattern.view.command} ${twice.join(' ')}`);
    }
    for (const flag of ['fields', 'personal-values', 'subject']) assert.ok(read.json.includes(`gb types declare --${flag}`), read.json.join(', '));
    for (const flag of ['gb types declare --unit-key', 'gb keys create --operations', 'gb search --fields']) assert.ok(read.commas.includes(flag), read.commas.join(', '));
    const schemas: ReadonlyArray<readonly [string, ClientInput, boolean]> = [
        ['objects, by a component', listOf(FIELD), true], ['texts, by a component', listOf(OPERATION), false], ['lists', listOf({ type: 'array' }), true],
        ['objects or null', listOf({ type: ['null', 'object'] }), true], ['texts or null', listOf({ type: ['string', 'null'] }), false], ['numbers', listOf({ type: 'integer' }), false],
        ...['oneOf', 'anyOf', 'allOf'].flatMap((union) => [
            [`a component, a branch of ${union}`, listOf({ [union]: [{ type: 'string' }, FIELD] }), true], [`texts and numbers, ${union}'s`, listOf({ [union]: [{ type: 'string' }, { type: 'number' }] }), false],
        ] as Array<[string, ClientInput, boolean]>),
        ['a tuple, a list at a place', planted({ type: 'array', prefixItems: [{ type: 'string' }, { type: 'array' }] }), true],
        ['a tuple of texts', planted({ type: 'array', prefixItems: [{ type: 'string' }] }), false], ['a list or null, of objects', planted({ type: ['array', 'null'], items: FIELD }), true],
        ['items of no schema', planted({ type: 'array' }), false], ['a list of objects, by its own $ref', planted(named('TypeDeclaration/properties/personalValues')), true],
        ['a list of texts, by its own $ref', planted(named('TypeDeclaration/properties/unitKey')), false],
    ];
    for (const [what, input, json] of schemas) {
        assert.deepEqual([flagOf(input).json === true, flagOf(input).kind], [json, json ? 'value' : 'list'], what);
        assert.deepEqual(json ? valueOf('planted', input, '[]') : valueOf('planted', input, ['a', 'b']), json ? [] : ['a', 'b'], what);
    }
    const [union, flag] = [planted(named('FamilyExit')), planted(named('TypeField/properties/required'))];
    assert.deepEqual([flagOf(union), valueOf('planted', union, '{"exit":"forbidden"}')], [{ input: 'planted', kind: 'value', json: true }, { exit: 'forbidden' }], 'a union of objects, by a component: an object');
    assert.deepEqual([flagOf(flag), valueOf('planted', flag, 'true')], [{ input: 'planted', kind: 'switch' }, true], 'a boolean, by its $ref: a switch');
    const contract = ['--fields', JSON.stringify(FIELDS), `--subject=${JSON.stringify([['berth'], ['tags', 'berth']])}`, '--unit-key', 'berth,tags'];
    assert.deepEqual(given(declare, contract), { fields: FIELDS, subject: [['berth'], ['tags', 'berth']], unitKey: ['berth', 'tags'] }, 'each value whole, its commas, its brackets and its quotes in it');
    assert.deepEqual([given(declare, ['--subject', '[]', '--personal-values=[]', '--unit-key=']), given(declare, [])], [{ subject: [], personalValues: [], unitKey: [] }, {}], 'an empty list, and none');
});

// @lesson -- red with a list of single values parted at its commas alone (apps/cli/src/args.ts, itemsOf): `--unit-key '["berth"]'`, as a
// program writes a list and as the guide writes --fields beside it, declared a key of a field called `["berth"]`. Red too with a value that
// opens a list and is none handed on, its commas parting it, or with a name between brackets, a masked tag, refused.
test('@lesson a flag of a list of single values takes one JSON list of texts too, over the whole table, each text whole, beside the values of the same flag its commas part; one that opens a list and is none is refused by its flag, never by what it holds, but of a flag that holds names, whose value it is', () => {
    const texts = ['berth, north', '[a]', ''];
    const read: string[] = [];
    for (const pattern of PATTERNS) for (const [flag, spec] of flagsIn(pattern)) {
        if (spec.kind !== 'list') continue;
        const at = `${pattern.view.command} --${flag}`;
        read.push(at);
        const parsed = (...values: string[]) => parseFlags(values.flatMap((value) => [`--${flag}`, value]), flagsIn(pattern)).flags.get(flag);
        assert.deepEqual([parsed(JSON.stringify(texts)), parsed('[]')], [texts, []], at);
        assert.deepEqual(parsed('berth', '["a","b"]', 'pilot'), ['berth', 'a', 'b', 'pilot'], `${at}: given more than once`);
        for (const value of ['[a,b]', '["TEST-value"', '["TEST-value",]', '[7]', '[["TEST-value"]]', '[null]', '[PERSON_00000000000000000000000000000001]']) {
            if (spec.whole === true) assert.deepEqual(parsed(value), [value], `${at} ${value}: a name`);
            else assert.equal(refusal(() => parsed(value)), `--${flag} takes its values parted by commas, a,b, or one JSON list of texts in single quotes, '["a","b"]': what it was given opens a list and is no JSON list of texts`, `${at} ${value}`);
        }
        // Its JSON list is one word of a shell's line, as any JSON is; a value between brackets that is no list ends at its blank.
        const [lists, json] = [new Set([`--${flag}`]), new Set<string>()];
        assert.deepEqual(shellWords(`--${flag} ["a", "b c"] --x`, json, lists), [`--${flag}`, '["a", "b c"]', '--x'], at);
        assert.deepEqual(shellWords(`--${flag}='["a", "b c"]' [a b]`, json, lists), [`--${flag}=["a", "b c"]`, '[a', 'b]'], at);
        assert.deepEqual(shellWords(`--${flag} [a, b]`, json, lists), [`--${flag}`, '[a,', 'b]'], at);
    }
    for (const flag of ['gb types declare --unit-key', 'gb keys create --operations', 'gb search --spaces', 'gb search --clear', 'gb jobs get --fields', 'gb erasures list --state']) assert.ok(read.includes(flag), read.join(', '));
    assert.deepEqual(given(patternOf('gb types declare'), ['--unit-key', '["berth","tags"]']), { unitKey: ['berth', 'tags'] });
    assert.deepEqual(given(patternOf('gb jobs get'), ['--fields', '["state","jobId"]']), { fields: 'state,jobId' }, 'one text, as its route takes it');
});

// @lesson -- red with a list of lists given as JSON alone (apps/cli/src/args.ts, parseFlags and jsonList): the group of one field that most
// types have, `--subject berth`, refused as no JSON. Red too with its groups joined in one, or with one JSON value and a list a flag taken
// together.
test('@lesson a list of lists of names, `--subject`, is given a list a flag, its names parted by commas, or whole as one JSON value: the same groups, held alike to the schema; the two never on one line', () => {
    const declare = patternOf('gb types declare');
    assert.deepEqual([...flagsIn(declare)].filter(([, spec]) => spec.lists === true).map(([flag]) => flag), ['subject'], 'the lists of lists the declaration has');
    for (const groups of [[['berth']], [['berth', 'pilot']], [['berth'], ['pilot', 'berth']]]) {
        const forms = [groups.flatMap((group) => ['--subject', group.join(',')]), groups.map((group) => `--subject=${group.join(',')}`), ['--subject', JSON.stringify(groups)]];
        assert.deepEqual(forms.map((form) => given(declare, form)), forms.map(() => ({ subject: groups })), JSON.stringify(groups));
    }
    const refused = (...tokens: string[]) => refusal(() => given(declare, tokens)).replace(/; a right one: .*$/u, '');
    assert.deepEqual([refused('--subject', ''), refused('--subject', 'berth', '--subject', ','), refused('--subject', 'TEST value')],
        ['--subject[0]: fewer than 1 items', '--subject[1]: fewer than 1 items', '--subject[0][0]: does not match ^[a-z][a-z0-9_]{0,62}$']);
    for (const two of [['berth', '[["pilot"]]'], ['[["pilot"]]', 'berth'], ['[["pilot"]]', '[["pilot"]]']]) assert.equal(refused(...two.flatMap((value) => ['--subject', value])), '--subject is given twice');
});

// @lesson -- red with a JSON list handed on as it is read (apps/cli/src/args.ts, jsonList): the core's refusal after an administrator's session
// was opened for it. Red too with a refusal that quotes what the list holds, a name of the caller's among it, or that shows no list the command
// takes.
test('@lesson a JSON list is refused as the line, by its flag and each place off its schema, three at most, never by what it holds, and with a right one, which the command takes: no JSON, another value, an item\'s member, a list\'s item, a flag given twice', () => {
    const [berth] = FIELDS;
    const { description: _description, ...undescribed } = berth!;
    const noJson = '--fields is a JSON list, the whole list as one value: what it was given is no JSON';
    const right: Readonly<Record<string, string>> = {
        '--fields': '--fields \'[{"name":"depot","type":"string","description":"The depot leased","required":true}]\'',
        '--personal-values': '--personal-values \'[{"field":"iban","person":"tenant"}]\'', '--subject': '--subject depot,tenant',
    };
    // Each a field its schema takes, but for a number past a double's range: JSON.parse reads it, and no JSON writes it back.
    const infinite = ['1e999', '-1e999'].map((number) => JSON.stringify([{ ...berth, default: 7 }]).replace('7', number));
    const kinds = "not one of ['string', 'number', 'date', 'entity', 'amount', 'identifier', 'boolean', 'list']";
    const cases: ReadonlyArray<readonly [string, unknown, string]> = [
        ...['', 'berth,TEST-value', '[{"name":"TEST-value"', "'[]'", '[{"name":"TEST-value"},]', '[] []', ...infinite].map((text) => ['--fields', text, noJson] as const),
        ['--fields', { name: 'TEST-value' }, '--fields: a object, not array'], ['--fields', 'null', '--fields: a null, not array'], ['--fields', [], '--fields: fewer than 1 items'],
        ['--fields', [berth, 'TEST-value'], '--fields[1]: a string, not object'], ['--fields', [undescribed], '--fields[0]: lacks description'],
        ['--fields', [{ ...berth, type: 'TEST-value' }], `--fields[0].type: ${kinds}`], ['--fields', [{ ...berth, 'TEST-value': 1 }], '--fields[0]: the member at place 4, from 0, is not allowed'],
        ['--fields', ['TEST-value', undescribed, { ...berth, type: 'TEST-value' }, 'TEST-value'], `--fields[0]: a string, not object; --fields[1]: lacks description; --fields[2].type: ${kinds}`],
        ['--subject', ['TEST-value'], '--subject[0]: a string, not array'], ['--subject', [['berth'], []], '--subject[1]: fewer than 1 items'], ['--subject', [['berth', 7]], '--subject[0][1]: a integer, not string'],
        ['--personal-values', [{ field: 'iban' }], '--personal-values[0]: lacks person'],
    ];
    for (const [flag, value, detail] of cases) {
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        const said = [[flag, text], [`${flag}=${text}`]].map((tokens) => refusal(() => given(patternOf('gb types declare'), tokens)));
        assert.deepEqual(said, Array.from({ length: 2 }, () => `${detail}; a right one: ${right[flag]}`), `${flag} ${text}`);
    }
    // What a refusal shows is a line the command takes, typed as it stands in its shell and in a person's: each member of it is the
    // declaration's.
    const taken = Object.entries(right).map(([flag, line]) => given(patternOf('gb types declare'), shellWords(line, new Set([flag]))));
    assert.deepEqual(taken, [
        { fields: [{ name: 'depot', type: 'string', description: 'The depot leased', required: true }] }, { personalValues: [{ field: 'iban', person: 'tenant' }] }, { subject: [['depot', 'tenant']] },
    ]);
    assert.equal(refusal(() => given(patternOf('gb types declare'), ['--subject', '[]', '--subject', '[]'])), '--subject is given twice');
});

// @lesson -- red with an input that two flags name taken from the last of them (apps/cli/src/context.ts, namedOnce): a line that says two Spaces
// acts in one, with no word of the other. Red too with the two values sent back in the refusal, or with one value said twice refused.
test('@lesson a project, a Space, an app, a key and a job are each named by two flags, --space and --space-id, over the whole table: given two values, in either order, the line is refused by the two flags, never by what they hold; given one value, it is that one', () => {
    const pairs = [['project', 'projectId'], ['space', 'spaceId'], ['app', 'appId'], ['key', 'keyId'], ['job', 'jobId']] as const;
    for (const [short, input] of pairs) {
        const long = `${short}-id`;
        const commands = PATTERNS.filter((pattern) => [short, long].every((flag) => flagsIn(pattern).get(flag)?.input === input));
        assert.ok(commands.length > 0, `--${short} and --${long}: no command takes both`);
        for (const pattern of commands) {
            const read = (tokens: readonly string[]) => namedOnce(parseFlags(tokens, flagsIn(pattern)));
            for (const tokens of [[`--${short}`, 'TEST-one', `--${long}`, 'TEST-two'], [`--${long}=TEST-two`, `--${short}=TEST-one`]]) {
                assert.equal(refusal(() => read(tokens)), `--${short} and --${long} name one input, and are given two values`, `${pattern.view.command} ${tokens.join(' ')}`);
            }
            assert.deepEqual([...read([`--${short}`, 'TEST-one', `--${long}`, 'TEST-one']).flags], [[short, 'TEST-one'], [long, 'TEST-one']], `${pattern.view.command}: one value by both`);
        }
    }
    // Two flags of two inputs, each its own value: nothing is said twice.
    const two = patternOf('gb documents delete');
    assert.equal(namedOnce(parseFlags(['--project', 'TEST-one', '--space', 'TEST-two'], flagsIn(two))).flags.size, 2);
});

// @lesson -- red with the help of a JSON list's flag saying a list alone (apps/cli/src/commands/describe.ts; args.ts, the flag's syntax): the form
// a line takes and its items' schema, the component's, said nowhere.
test('@lesson the help of `gb types declare` says each list of objects or of lists is one JSON value, `[]` an empty one, its items\' schema whole beside it, and that a list of lists is given a list a flag too; a list of single values its schema alone', () => {
    const { arguments: args } = helpOf(patternOf('gb types declare'));
    const of = (name: string) => args.find((a) => a.name === name)!;
    const whole = '\'[...]\', the whole list as one JSON value, each item of the schema beside it; \'[]\' is an empty list, the flag left out none';
    assert.deepEqual(['fields', 'personalValues', 'subject'].map((name) => of(name).syntax), [whole, whole, `${whole}; or a list a flag, its values parted by commas`]);
    assert.deepEqual(of('fields').schema.items, { $ref: '#/components/schemas/TypeField', ...(SCHEMAS.TypeField as object) }, 'the component, its members beside its name');
    assert.deepEqual(args.filter((a) => a.syntax !== undefined).map((a) => a.name).sort(), ['fields', 'personalValues', 'subject'], 'no other argument');
    const operations = helpOf(patternOf('gb keys create')).arguments.find((a) => a.name === 'operations')!;
    assert.deepEqual([operations.syntax, operations.schema.items], [undefined, { $ref: '#/components/schemas/Operation' }], 'a list of texts, as declared');
});

// @lesson -- red with a shell's line parted at every blank (apps/cli/src/args.ts, shellWords): a JSON with a blank in it, as most programs write
// one, ended at its first blank. Red too with a line that gives no JSON parted otherwise than at its blanks.
test('@lesson a shell\'s line gives a flag\'s JSON as one word to its end, bare or in single quotes, after a blank or an equals sign, what its texts hold ending nothing; every other word ends at a space or a tab', () => {
    const json = new Set(['--fields', '--period']);
    const fields = JSON.stringify(FIELDS, null, 1).replaceAll('\n', '');
    assert.ok(/ /.test(fields) && JSON.stringify(JSON.parse(fields)) === JSON.stringify(FIELDS), 'the control: JSON with blanks outside its texts too');
    const cases: ReadonlyArray<readonly [string, readonly string[]]> = [
        [`types declare --fields ${fields} --name berths`, ['types', 'declare', '--fields', fields, '--name', 'berths']],
        [`types declare --fields '${fields}'\t--name berths`, ['types', 'declare', '--fields', fields, '--name', 'berths']],
        [`--fields=${fields} --period='{"from": "a b"}'`, [`--fields=${fields}`, '--period={"from": "a b"}']],
        [`--period {"from": {"a": [1, 2]}}\t`, ['--period', '{"from": {"a": [1, 2]}}']], ['--fields [ ] x', ['--fields', '[ ]', 'x']],
        // What is no JSON to a word's end, and the JSON of no flag among them, is parted at its blanks.
        ['--fields [{"a": 1 --name berths', ['--fields', '[{"a":', '1', '--name', 'berths']], ["--fields '[1, 2] --name b", ['--fields', "'[1,", '2]', '--name', 'b']],
        ['--fields [1, 2]x', ['--fields', '[1,', '2]x']], ["--fields '[1, 2]'x", ['--fields', "'[1,", "2]'x"]], ["--fields '[1, 2]x --name b", ['--fields', "'[1,", '2]x', '--name', 'b']],
        ['--text [1, 2]', ['--text', '[1,', '2]']], ['--text={"a": 1}', ['--text={"a":', '1}']],
        ['fields [1, 2]', ['fields', '[1,', '2]']], ['--fields "[1, 2]"', ['--fields', '"[1,', '2]"']], ['--fields x [1, 2]', ['--fields', 'x', '[1,', '2]']],
        // Parted at a space or a tab alone, as ever: a quote is a letter of its word, and no other blank ends one.
        ["  spaces create 'TEST'\t\tnotes ", ['spaces', 'create', "'TEST'", 'notes']], ['keys revoke a b\rc\u000bd', ['keys', 'revoke', 'a b\rc\u000bd']], ['', []], [' \t ', []],
    ];
    for (const [line, words] of cases) assert.deepEqual(shellWords(line, json), words, line);
});

// @lesson -- red with `gb chat delete`'s --message read by the operation's table alone (apps/cli/src/commands/chat.ts, remove): the last of
// --message and --message-id named the turn, where the command's own --message names it in either order.
test('@lesson `gb chat delete <conversationId> --message <messageId>` deletes the turn --message names, whatever --message-id the line gives before it or after it', () => {
    const pattern = patternOf('gb chat delete --message <messageId>');
    const ctx = { format: 'json', io: {}, manifest: null, globals: new Map(), shell: false } as unknown as Context;
    const turnOf = (tokens: readonly string[]): unknown => {
        const line = readArgv([...pattern.words, 'c1', ...tokens]);
        const parsed = parseFlags(tokensFrom(line, pattern.words.length).tokens, flagsIn(pattern));
        return (remove.prepare?.(ctx, { pattern, operation: operationOf(pattern), parsed } as CommandLine) as Record<string, unknown>).messageId;
    };
    const lines = [['--message', 'm1', '--message-id', 'm2'], ['--message-id', 'm2', '--message', 'm1'], ['--message', 'm1'], ['--message-id', 'm2']];
    assert.deepEqual(lines.map(turnOf), ['m1', 'm1', 'm1', 'm2']);
});
