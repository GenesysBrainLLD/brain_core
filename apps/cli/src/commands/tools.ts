// `gb tools <tool>`: an opened tool's call (packages/masker-wire/src/tools.ts), read with `--file` alone, from a file or the stdin, as
// one JSON object -- the call as the agent writes it, its names and words in clear --, so that no name ever stands in the process's
// arguments, which `ps` shows every user of the machine (docs/guide/cli-from-a-program.md): no member of the call is a flag. Its Spaces
// are --spaces or the manifest's. The reply is printed as the SDK opened it: JSON whole, a plan asked in clear its handles' values beside
// them; NDJSON the items of the reply's list a line each, then its other members beside the presentation on a last line, of two of one name
// the one its data holds; text its members a line each, each value in its handle's place (output.ts, inPlace). A call the tool refused was
// answered, so the command exits 0 whatever the format; the stderr says the refusal too, as any command's is said there (printToolRefusal).

import { OPENED_TOOL_NAMES, toolOperationId } from '../../../../packages/masker-wire/src/tools.ts';
import { CLI_COMMANDS, OPERATIONS, type ClientOperation, type OperationId } from '../../../../packages/sdk/src/index.ts';
import { atPlace } from '../../../../packages/surface/src/jsonSchema.ts';
import { kebab, usage } from '../args.ts';
import { fileText, inputsOf, type CommandLine, type CommandRun, type Context, type Handler } from '../context.ts';
import { EXIT, inPlace, printMaskedStep, printResult, printToolRefusal } from '../output.ts';

/** The lists a tool's reply holds its rows in, the first it holds read as its list: a type's rows, records, passages, candidates. */
const LISTS = ['rows', 'records', 'passages', 'candidates'] as const;

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The command of an opened tool's operation: every member of its call read off --file, none a flag of its own. */
export function toolHandler(operation: ClientOperation): Handler<Record<string, unknown>> {
    const members = operation.inputs.filter((input) => input.in === 'payload' && input.name !== 'spaces').map((input) => input.name);
    return {
        flags: { file: { fills: members, kind: 'value' }, ...Object.fromEntries(members.map((member) => [kebab(member), null])) },
        /** Its inputs and its call, read once from --file, a path or - for the stdin, and held to its members. */
        async prepare(ctx: Context, line: CommandLine): Promise<Record<string, unknown>> {
            const command = line.pattern.view.command;
            const input = inputsOf(ctx, line.pattern, line.operation, line.parsed);
            const file = line.parsed.flags.get('file');
            if (typeof file !== 'string') usage(`${command} reads its call with --file <path>, or --file - for the stdin, and never from its arguments`);
            const text = await fileText(ctx, file, '--file');
            let call: unknown;
            try {
                call = JSON.parse(text);
            } catch {
                return usage(`${command} reads its call as one JSON object, and what --file gave is no JSON`);
            }
            if (!isObject(call)) usage(`${command} reads its call as one JSON object of ${members.join(', ')}`);
            // A member the call does not take named by its place among the call's, as JSON.parse lists them, never as written.
            for (const [place, [member, value]] of Object.entries(call as Readonly<Record<string, unknown>>).entries()) {
                if (!members.includes(member)) usage(`the call's member ${atPlace(place)}, is none ${command} takes: it takes ${members.join(', ')}`);
                input[member] = value;
            }
            return input;
        },
        async run(ctx: Context, run: CommandRun, input: Record<string, unknown>): Promise<number> {
            const reply = await run.client.call(run.operation.operationId as OperationId, input as never, run.options) as Readonly<Record<string, unknown>>;
            if (ctx.format !== 'ndjson') {
                printResult(ctx.io.streams, ctx.format, ctx.format === 'text' ? inPlace(reply) : reply);
                printMaskedStep(ctx.io.streams, ctx.format, reply);
                printToolRefusal(ctx.io.streams, reply.data);
                return EXIT.ok;
            }
            const { data: held, ...beside } = reply;
            const data = isObject(held) ? held : {};
            const list = LISTS.find((name) => Array.isArray(data[name]));
            const items = list === undefined ? [] : data[list] as readonly unknown[];
            for (const item of items) printResult(ctx.io.streams, 'json', item);
            const rest = Object.fromEntries(Object.entries(data).filter(([name]) => name !== list));
            // A member beside `data` under a name `data` holds is left to JSON and text, which print both: the cursor a program asks the next page by is the data's.
            const others = Object.fromEntries(Object.entries(beside).filter(([name]) => !Object.hasOwn(data, name)));
            printResult(ctx.io.streams, 'json', { ...rest, ...others });
            printToolRefusal(ctx.io.streams, data);
            return EXIT.ok;
        },
    };
}

/** The opened tools' commands, by their words past `gb`: one an opened tool whose operation the CLI was built with. */
export const TOOL_HANDLERS: Readonly<Record<string, Handler>> = Object.freeze(Object.fromEntries(OPENED_TOOL_NAMES.flatMap((name) => {
    const operation = OPERATIONS[toolOperationId(name) as OperationId] as ClientOperation | undefined;
    const view = CLI_COMMANDS.find((c) => c.operationId === toolOperationId(name));
    return operation === undefined || view === undefined ? [] : [[view.command.split(' ').slice(1).join(' '), toolHandler(operation)]];
})));
