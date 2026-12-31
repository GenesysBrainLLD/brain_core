// How an agent learns what the CLI can do: `gb describe` prints the document the core serves, as it serves it (GET /v1/openapi.json,
// the command's operation in the view); `gb describe <command>` and `gb <command> --help` print that command's view from the table the
// CLI was built with -- its operation, its arguments as JSON Schema with the flag of each, every flag its line reads, its outputs as the view
// declares them, and the codes it may answer with their actions -- with no request. In text both print it as a person reads it (help.ts).

import { LOCAL_COMMANDS, OPERATIONS, PROBLEMS, SCHEMAS, type ClientOperation, type LocalCommandView, type OperationId } from '../../../../packages/sdk/src/index.ts';
import { GLOBAL_FLAGS, kebab, usage } from '../args.ts';
import { KEY_ARGUMENT, clientOf, commandOf, flagsOf, noCommand, type Context, type Io, type OwnFlags, type Pattern } from '../context.ts';
import { columnsOf, commandForPerson, localForPerson } from '../help.ts';
import { EXIT, printLines, printResult, type Format } from '../output.ts';

/** The flag an argument is given with: its own, or where the command withholds it, the command's flag that gives it or fills it; null for none. */
function flagOfArgument(name: string, own: OwnFlags): string | null {
    if (own[kebab(name)] !== null) return kebab(name);
    return Object.entries(own).find(([, spec]) => spec?.input === name || spec?.fills?.includes(name) === true)?.[0] ?? null;
}

/**
 * An argument's schema as the view prints it: a component it names, its own schema beside the name, so that its form and description show;
 * where the line gives it as JSON, its items' alike, which whoever writes the list reads there.
 */
function shownSchema(schema: unknown, json: boolean): unknown {
    const items = (schema as { readonly items?: unknown } | null)?.items;
    if (json && items !== undefined) return { ...(schema as object), items: shownSchema(items, json) };
    const ref = (schema as { $ref?: unknown } | null)?.$ref;
    const name = typeof ref === 'string' ? ref.slice(ref.lastIndexOf('/') + 1) : null;
    return name !== null && Object.hasOwn(SCHEMAS, name) ? { $ref: ref, ...(SCHEMAS as Readonly<Record<string, object>>)[name] } : schema;
}

/** The global flags, which any command's line takes, as a view lists them. */
const globalFlags = Object.keys(GLOBAL_FLAGS).map((flag) => `--${flag}`);

/**
 * A command's view as `gb describe <command>` and `--help` print it: the operation's key as the command line gives it, bare (KEY_ARGUMENT);
 * an input the command makes by itself, whose flag its line takes and does not read (FlagSpec.idle), no argument and no flag of it.
 */
export function describeCommand(pattern: Pattern, own: OwnFlags = {}): Readonly<Record<string, unknown>> {
    const view = pattern.view;
    const operation = OPERATIONS[view.operationId as OperationId] as ClientOperation;
    const flags = flagsOf(operation, own);
    return {
        command: view.command, operationId: view.operationId, method: operation.method, path: operation.path, session: view.session, summary: operation.summary,
        nextStep: operation.nextStep,
        arguments: operation.inputs.filter((i) => i.in !== 'key' && i.in !== 'reply' && own[kebab(i.name)]?.idle !== true).map((i) => {
            const flag = flagOfArgument(i.name, own);
            const spec = flag === null ? undefined : flags.get(flag);
            return {
                name: i.name, flag: flag === null ? null : `--${flag}`, in: i.in, required: i.required && !i.minted,
                schema: i.name === 'idempotencyKey' ? KEY_ARGUMENT : shownSchema(i.schema, spec?.json === true), ...(spec?.syntax === undefined ? {} : { syntax: spec.syntax }),
            };
        }),
        flags: [...flags].filter(([, spec]) => spec.idle !== true).map(([flag]) => flag).sort(),
        globalFlags,
        outputs: view.outputs,
        errors: operation.errors.map((code) => ({ code, ...(PROBLEMS[code] ?? {}) })),
    };
}

/** What a help shows: a command over an operation, with the flags of its own, or one of the CLI's own commands. */
export type Helped = { readonly pattern: Pattern; readonly own: OwnFlags } | LocalCommandView;

/** A command's help printed: its view, a program's; in text as a person reads it, in the columns of the terminal. */
export function printHelp(io: Pick<Io, 'streams' | 'terminal'>, format: Format, helped: Helped): void {
    if (format !== 'text') printResult(io.streams, format, 'pattern' in helped ? describeCommand(helped.pattern, helped.own) : { ...helped, globalFlags });
    else printLines(io.streams, 'pattern' in helped ? commandForPerson(helped.pattern, helped.own, columnsOf(io)) : localForPerson(helped, columnsOf(io)));
}

/** `gb describe <command>`: the command's view, local, `at` its words' places on the line; with no words, the document the core serves. */
export async function describe(ctx: Context | null, io: Io, words: readonly string[], format: Format, ownFlags: (pattern: Pattern) => OwnFlags, flags: readonly string[],
    at: readonly number[]): Promise<number> {
    if (words.length > 0) {
        const pattern = commandOf(words, flags);
        const local = LOCAL_COMMANDS.find((c) => c.command === `gb ${words.join(' ')}`);
        if (pattern === null && local === undefined) noCommand(words, at);
        printHelp(io, format, pattern === null ? local! : { pattern, own: ownFlags(pattern) });
        return EXIT.ok;
    }
    if (ctx === null) usage('gb describe reads the document the core serves: it wants a profile');
    const surface = await clientOf(ctx, null).getSurface({}, { signal: io.signal });
    printResult(io.streams, format, surface);
    return EXIT.ok;
}
