// `gb account`: the account service of an installation that has one, through the TypeScript SDK's `client.account`. Every operation of the
// service is a command, `gb account <group> <name>`, made from its table (packages/sdk/src/accountGenerated.ts) and none by hand: its
// inputs the flags of their names, the resource its path names a bare word. Two commands are the CLI's own: `use` keeps the account and
// the project the others act on, `status` says who calls and what is kept. NO SECRET ON THE LINE OR THE STDOUT: a provider's credential is
// read off the stdin or a file, and a minted key goes to a new file at 0600 (--out), its place decided before the request. What a DELETE
// deletes its own line names, never what `use` keeps.

import {
    ACCOUNT_OPERATIONS, ACCOUNT_SCHEMAS, GenesysBrainError, Secret, refusedHere, type AccountPagedOperationId, type AccountToken,
} from '../../../../packages/sdk/src/index.ts';
import type { AccountInput, AccountOperation } from '../../../../packages/sdk/src/table.ts';
import { atPlace, deref, isObject, resolverOf, validate, type Json } from '../../../../packages/surface/src/jsonSchema.ts';
import { parseFlags, usage, type FlagSpec, type Parsed } from '../args.ts';
import { accountTokenOf } from '../auth/accountToken.ts';
import { clientOf, fileText, type Context } from '../context.ts';
import { EXIT, failureSaid, jsonText, printResult } from '../output.ts';
import { readAccountInUse, writeAccountInUse, type AccountInUse } from '../profile.ts';
import { reserveSecretFile, secretFileTarget } from '../store.ts';

type OperationId = keyof typeof ACCOUNT_OPERATIONS;

/** A command of the group over an operation: its words after `gb account`. */
export type AccountCommand = { readonly words: readonly [string, string]; readonly operation: AccountOperation };

const dashed = (name: string): string => name.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`).replaceAll('_', '-');

/** Every command over an operation of the service, in its table's order. */
export const ACCOUNT_COMMANDS: readonly AccountCommand[] = Object.values(ACCOUNT_OPERATIONS).map((operation) => ({
    words: operation.operationId.split('.').map(dashed) as [string, string], operation,
}));

/** An input whose own name a global flag holds, which the CLI takes first wherever it stands (args.ts, readArgv): the flag that gives it. */
const RENAMED: Readonly<Record<string, string>> = Object.freeze({ version: 'current-version' });

/** The flag that gives an input. */
export const accountFlag = (name: string): string => RENAMED[name] ?? dashed(name);

const resolveSchema = resolverOf({ components: { schemas: ACCOUNT_SCHEMAS } } as unknown as Json);

/** The types an input's schema admits, its references and its unions followed. */
function typesOf(schema: Json | undefined): ReadonlySet<string> {
    const declared = deref(schema, resolveSchema);
    if (!isObject(declared)) return new Set();
    const branches = [declared.anyOf, declared.oneOf].flatMap((given) => (Array.isArray(given) ? given : []));
    return new Set([...[declared.type ?? []].flat().map(String), ...branches.flatMap((branch) => [...typesOf(branch)])]);
}

/** How a command line gives an input: `text` as it is, `number`, `switch`, `json` a value or its file, `secret` a file or the stdin alone. */
type Form = 'text' | 'number' | 'switch' | 'json' | 'secret';

function formOf(input: AccountInput): Form {
    if (input.secret) return 'secret';
    const types = typesOf(input.schema as Json);
    if (types.has('object') || types.has('array')) return 'json';
    if (types.has('boolean')) return 'switch';
    return types.has('integer') || types.has('number') ? 'number' : 'text';
}

/** What a flag's help says of its value, where its schema does not. */
const SYNTAX: Readonly<Partial<Record<Form, string>>> = Object.freeze({
    json: "a JSON value, or its file: @<path>, or - for the stdin; a list of names may be given with commas",
    secret: 'never on the line: @<path>, or - for the stdin; its text, or a JSON object or null',
});

/** The flags a command reads: its inputs', `--all` where its answer is a page, `--out` where it answers a secret. */
export function accountFlags(operation: AccountOperation): Map<string, FlagSpec> {
    const flags = new Map<string, FlagSpec>(operation.inputs.map((input) => {
        const form = formOf(input);
        return [accountFlag(input.name), { input: input.name, kind: form === 'switch' ? 'switch' : 'value', ...(form === 'json' ? { json: true } : {}) }];
    }));
    if (operation.paged) flags.set('all', { kind: 'switch' });
    if (operation.secrets.length > 0) flags.set('out', { kind: 'value' });
    return flags;
}

/** The inputs a bare word gives, in their order: what the path names past the account and the project, either of them where it ends the path, then a name. */
function wordsOf(operation: AccountOperation): readonly string[] {
    const ends = /\{([a-z_]+)\}$/u.exec(operation.path)?.[1];
    const path = operation.inputs.filter((i) => i.in === 'path' && (!['account', 'project'].includes(i.name) || i.name === ends)).map((i) => i.name);
    return [...path, ...operation.inputs.filter((i) => i.in === 'body' && i.name === 'name').map((i) => i.name)];
}

/** A command's view, as `--help` and `gb describe account …` print it: with no profile and no request. */
export function describeAccount({ words, operation }: AccountCommand): Readonly<Record<string, unknown>> {
    return {
        command: ['gb account', ...words].join(' '), operationId: operation.operationId, method: operation.method, path: operation.path, summary: operation.summary,
        arguments: operation.inputs.map((input) => {
            const syntax = SYNTAX[formOf(input)];
            return {
                name: input.name, flag: `--${accountFlag(input.name)}`, in: input.in, required: input.required, schema: deref(input.schema as Json, resolveSchema),
                ...(syntax === undefined ? {} : { syntax }),
            };
        }),
        words: wordsOf(operation), flags: [...accountFlags(operation).keys()].sort(),
    };
}

/** The group's commands whose words begin with `words`. */
export const accountCommands = (words: readonly string[]): readonly AccountCommand[] => ACCOUNT_COMMANDS.filter((c) => words.every((word, i) => c.words[i] === word));

/** The command `words` name, any word after the two its own; null for none. */
export const accountCommandOf = (words: readonly string[]): AccountCommand | null => (words.length < 2 ? null : accountCommands(words.slice(0, 2))[0] ?? null);

/** A flag's text as its input's form reads it, refused by the flag and never by what it holds. */
async function valueOf(ctx: Context, input: AccountInput, given: string | boolean): Promise<unknown> {
    const flag = `--${accountFlag(input.name)}`;
    const form = formOf(input);
    if (typeof given === 'boolean') return given;
    if (form === 'number') {
        if (!/^-?\d{1,15}$/u.test(given)) usage(`${flag} is a whole number`);
        return Number(given);
    }
    if (form === 'text') return given === 'null' && typesOf(input.schema as Json).has('null') ? null : given;
    const named = given === '-' ? '-' : given.startsWith('@') ? given.slice(1) : null;
    if (form === 'secret' && named === null) usage(`${flag} is a secret, which a process list shows: give it as @<path>, or - for the stdin`);
    const text = named === null ? given : (await fileText(ctx, named, flag)).trim();
    try {
        return JSON.parse(text) as unknown;
    } catch {
        // A secret that is no JSON is the provider's key itself; a list with no bracket, its names between commas.
        if (form === 'secret') return text;
        if (typesOf(input.schema as Json).has('array') && !/^[[{]/u.test(text)) return text.split(',').filter((item) => item !== '');
        return usage(`${flag} is a JSON value: what it was given is none`);
    }
}

/** A command's inputs: its flags', its bare words', then the account and the project in use where its path requires them and it deletes neither. */
export async function accountInputs(ctx: Context, { words, operation }: AccountCommand, parsed: Parsed, inUse: AccountInUse | null): Promise<Record<string, unknown>> {
    const command = ['gb account', ...words].join(' ');
    const input: Record<string, unknown> = {};
    const byName = new Map(operation.inputs.map((i) => [i.name, i]));
    const readsStdin = [...parsed.flags].filter(([flag, given]) => given === '-' && parsed.spec.get(flag)?.input !== undefined && ['json', 'secret'].includes(formOf(byName.get(parsed.spec.get(flag)!.input!)!)));
    if (readsStdin.length > 1) usage(`${readsStdin.map(([flag]) => `--${flag}`).join(' and ')} each read the stdin: one does`);
    const bare = [...parsed.positionals];
    for (const name of wordsOf(operation)) {
        if (bare.length === 0) break;
        if (parsed.flags.has(accountFlag(name))) continue;
        input[name] = await valueOf(ctx, byName.get(name)!, bare.shift()!);
    }
    if (bare.length > 0) usage(`the argument ${atPlace(parsed.positionalsAt[parsed.positionals.length - bare.length]!)}, is one ${command} does not take`);
    for (const [flag, given] of parsed.flags) {
        const declared = byName.get(parsed.spec.get(flag)?.input ?? '');
        if (declared !== undefined) input[declared.name] = await valueOf(ctx, declared, given as string | boolean);
    }
    const deleted = operation.method === 'DELETE' ? /\{([a-z_]+)\}$/u.exec(operation.path)?.[1] : undefined;
    if (deleted !== undefined && input[deleted] === undefined) usage(`${command} deletes what its own line names, never what gb account use keeps: give its --${accountFlag(deleted)}`);
    for (const name of ['account', 'project'] as const) {
        const kept = inUse?.[name];
        if (byName.get(name)?.in !== 'path' || input[name] !== undefined) continue;
        // A project kept is the kept account's: beside another account it names nothing.
        if (kept !== undefined && (name === 'account' || input.account === inUse?.account)) input[name] = kept;
        else usage(`${command} acts on ${name === 'account' ? 'an account' : 'a project'}: give --${name}, or keep one with gb account use <account> [--project <project>]`);
    }
    return input;
}

/** What follows a key the service made and its file did not take: the CLI's own step, since the CLI alone puts one in a file. */
export const KEY_NOT_STORED_STEP = 'Revoke the key the answer printed, by its id (gb account keys revoke, or management-keys revoke), and make another with --out naming a file the CLI can write.';

/** The SDK's client with the account token of this run, or none. */
const accountClientOf = (ctx: Context, token: AccountToken | null) => clientOf(ctx, null, { accountToken: token }).account;

/** `gb account <group> <name>`: its operation called, its answer printed; a secret it answers put in `--out`'s file and never printed. */
async function runAccountCommand(ctx: Context, command: AccountCommand, tokens: readonly string[], at: readonly number[]): Promise<number> {
    const { operation } = command;
    const parsed = parseFlags(tokens, accountFlags(operation), at);
    const out = parsed.flags.get('out');
    if (operation.secrets.length > 0 && typeof out !== 'string') usage(`gb account ${command.words.join(' ')} answers a secret, shown once: name the new file that takes it, --out <path>`);
    const files = { cwd: ctx.io.cwd, platform: ctx.io.platform, allowWorkingTree: ctx.globals.has('allow-working-tree') };
    if (typeof out === 'string') secretFileTarget(out, files);
    const input = await accountInputs(ctx, command, parsed, readAccountInUse(ctx.places, ctx.profileName));
    const account = accountClientOf(ctx, await accountTokenOf(ctx));
    const options = { signal: ctx.io.signal };
    if (parsed.flags.get('all') === true) {
        const items: unknown[] = [];
        for await (const item of account.paginate(operation.operationId as AccountPagedOperationId, input as never, options)) {
            if (ctx.format === 'ndjson') ctx.io.streams.out(`${jsonText(item)}\n`);
            else items.push(item);
        }
        if (ctx.format !== 'ndjson') printResult(ctx.io.streams, ctx.format, { items, next: null });
        return EXIT.ok;
    }
    if (typeof out !== 'string') {
        const answer = await account.call(operation.operationId as OperationId, input as never, options);
        if (operation.answer !== null) printResult(ctx.io.streams, ctx.format, answer);
        return EXIT.ok;
    }
    const file = reserveSecretFile(out, files);
    try {
        const answer = await account.call(operation.operationId as OperationId, input as never, options) as unknown as Record<string, unknown>;
        const said = Object.fromEntries(Object.entries(answer).filter(([name]) => !operation.secrets.includes(name)));
        try {
            file.write(secretText(operation, answer));
        } catch (error) {
            // The key lives at the service and nothing holds its secret: its own metadata, which the refusal cannot carry whole, says which to revoke.
            printResult(ctx.io.streams, ctx.format, said);
            throw refusedHere('credential_not_stored', 'none', 'The account service made the key and its file did not take it', failureSaid(error), { nextStep: KEY_NOT_STORED_STEP });
        }
        printResult(ctx.io.streams, ctx.format, { ...said, stored: { kind: 'file-0600', location: file.path } });
        return EXIT.ok;
    } finally {
        file.release();
    }
}

/** A minted secret's file: a management key under the variable `gb account` reads it from, so that GB_CREDENTIALS may name the file. */
function secretText(operation: AccountOperation, answer: Readonly<Record<string, unknown>>): string {
    const name = operation.operationId.startsWith('managementKeys.') ? 'GB_ACCOUNT_TOKEN' : 'GB_ACCOUNT_API_KEY';
    const lines = operation.secrets.map((member) => `${name}=${(answer[member] as Secret).reveal()}`);
    return `# GenesysBrain: a key of the account. Keep this file at 0600; never commit it.\n${lines.join('\n')}\n`;
}

/** The form of an id `use` keeps, as the operations' own path declares it. */
function heldId(name: 'account' | 'project', id: string): string {
    const schema = ACCOUNT_OPERATIONS['projects.get'].inputs.find((input) => input.name === name)!.schema as Json;
    if (validate(id, schema, resolveSchema).length > 0) usage(`gb account use takes ${name === 'account' ? 'an account' : 'a project'}'s id, as gb account ${name}s list prints it`);
    return id;
}

/** The flags `gb account use` reads of its own. */
export const USE_FLAGS: ReadonlyMap<string, FlagSpec> = new Map([['project', { kind: 'value' }]]);

/** `gb account use <account> [--project <project>]`: what the group's commands act on under this profile, kept in the CLI's state; no request. */
function use(ctx: Context, tokens: readonly string[], at: readonly number[]): number {
    const parsed = parseFlags(tokens, USE_FLAGS, at);
    const [account, ...extra] = parsed.positionals;
    if (account === undefined || extra.length > 0) usage('gb account use <account> [--project <project>]');
    const project = parsed.flags.get('project');
    const inUse: AccountInUse = { format: 'gb-account/1', account: heldId('account', account), ...(typeof project === 'string' ? { project: heldId('project', project) } : {}) };
    writeAccountInUse(ctx.places, ctx.profileName, inUse);
    printResult(ctx.io.streams, ctx.format, { profile: ctx.profileName, account: inUse.account, project: inUse.project ?? null });
    return EXIT.ok;
}

/** `gb account status`: the service's address, or null for an installation with none; what calls it, held or refused; what `use` keeps. */
async function status(ctx: Context, tokens: readonly string[], at: readonly number[]): Promise<number> {
    if (parseFlags(tokens, new Map(), at).positionals.length > 0) usage('gb account status takes no argument');
    const inUse = readAccountInUse(ctx.places, ctx.profileName);
    let address: string | null = null;
    try {
        address = await accountClientOf(ctx, null).address();
    } catch (error) {
        if (!(error instanceof GenesysBrainError) || error.code !== 'account_service_none') throw error;
    }
    const token = address === null ? null : await accountTokenOf(ctx);
    const accounts = token === null ? null : (await accountClientOf(ctx, token).call('accounts.list', {}, { signal: ctx.io.signal })).items;
    printResult(ctx.io.streams, ctx.format, { service: address, signedIn: token !== null, accounts, account: inUse?.account ?? null, project: inUse?.project ?? null });
    return EXIT.ok;
}

/** `gb account …`, its words and tokens after `account`. */
export async function runAccount(ctx: Context, words: readonly string[], rest: readonly string[], at: { readonly words: readonly number[]; readonly rest: readonly number[] }): Promise<number> {
    const from = (count: number) => ({ tokens: [...words.slice(count), ...rest], at: [...at.words.slice(count), ...at.rest] });
    if (words[0] === 'use' || words[0] === 'status') {
        const line = from(1);
        return words[0] === 'use' ? use(ctx, line.tokens, line.at) : status(ctx, line.tokens, line.at);
    }
    const command = accountCommandOf(words);
    if (command === null) return usage('gb account <group> <name>: gb account --help lists them');
    const line = from(2);
    return runAccountCommand(ctx, command, line.tokens, line.at);
}
