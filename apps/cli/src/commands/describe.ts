// How an agent learns what the CLI can do: `gb describe` prints the document the core serves, as it serves it (GET /v1/openapi.json,
// the command's operation in the view); `gb describe <command>` and `gb <command> --help` print that command's view from the table the
// CLI was built with -- its operation, its arguments as JSON Schema with the flag of each, its outputs as the view declares them, and
// the codes it may answer with their actions -- with no request.

import { LOCAL_COMMANDS, OPERATIONS, PROBLEMS, SCHEMAS, type ClientOperation, type OperationId } from '../../../../packages/sdk/src/index.ts';
import { kebab, usage } from '../args.ts';
import { KEY_ARGUMENT, clientOf, commandOf, flagsOf, noCommand, type Context, type Io, type OwnFlags, type Pattern } from '../context.ts';
import { EXIT, printResult, type Format } from '../output.ts';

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

/** A command's view as `gb describe <command>` and `--help` print it: the operation's key as the command line gives it, bare (KEY_ARGUMENT). */
export function describeCommand(pattern: Pattern, own: OwnFlags = {}): Readonly<Record<string, unknown>> {
    const view = pattern.view;
    const operation = OPERATIONS[view.operationId as OperationId] as ClientOperation;
    const flags = flagsOf(operation, own);
    return {
        command: view.command, operationId: view.operationId, method: operation.method, path: operation.path, session: view.session, summary: operation.summary,
        nextStep: operation.nextStep,
        arguments: operation.inputs.filter((i) => i.in !== 'key' && i.in !== 'reply').map((i) => {
            const flag = flagOfArgument(i.name, own);
            const spec = flag === null ? undefined : flags.get(flag);
            return {
                name: i.name, flag: flag === null ? null : `--${flag}`, in: i.in, required: i.required && !i.minted,
                schema: i.name === 'idempotencyKey' ? KEY_ARGUMENT : shownSchema(i.schema, spec?.json === true), ...(spec?.syntax === undefined ? {} : { syntax: spec.syntax }),
            };
        }),
        flags: [...flags.keys()].sort(),
        outputs: view.outputs,
        errors: operation.errors.map((code) => ({ code, ...(PROBLEMS[code] ?? {}) })),
    };
}

/** `gb describe <command>`: the command's view, local, `at` its words' places on the line; with no words, the document the core serves. */
export async function describe(ctx: Context | null, io: Io, words: readonly string[], format: Format, ownFlags: (pattern: Pattern) => OwnFlags, flags: readonly string[],
    at: readonly number[]): Promise<number> {
    if (words.length > 0) {
        const pattern = commandOf(words, flags);
        const local = LOCAL_COMMANDS.find((c) => c.command === `gb ${words.join(' ')}`);
        if (pattern === null && local === undefined) noCommand(words, at);
        printResult(io.streams, format, pattern === null ? local : describeCommand(pattern, ownFlags(pattern)));
        return EXIT.ok;
    }
    if (ctx === null) usage('gb describe reads the document the core serves: it wants a profile');
    const surface = await clientOf(ctx, null).getSurface({}, { signal: io.signal });
    printResult(io.streams, format, surface);
    return EXIT.ok;
}
