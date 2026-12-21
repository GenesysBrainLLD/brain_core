// `gb search`: the sealed search, its question read with `--file` alone, from a file or the stdin as an ingest's content is, so
// that no question ever stands in the process's arguments, which `ps` shows every user of the machine (docs/guide/cli-from-a-program.md):
// the operation's `question` is no flag of the command. The reply is printed as the SDK opened it and held it to its schema, asked in clear
// (`--consent clear`) each value beside its tag; in NDJSON a row a line, then the answer where one was asked (`--want answer|reason`) on a
// line of its own, then its other members on a last line; in text, each value in its tag's place (output.ts, inPlace), the answer's text,
// its handles, its rows, whether its reads make it complete and those that do not, each unit two documents state, with the documents in
// all and the units counted where more than shown, and what a release found beside the answer.

import type { SearchAnswer } from '../../../../packages/sdk/src/index.ts';
import { usage } from '../args.ts';
import { fileText, inputsOf, type CommandLine, type CommandRun, type Context, type Handler } from '../context.ts';
import { EXIT, inPlace, printMaskedStep, printResult } from '../output.ts';

/**
 * `gb search [--spaces s,...] (--file <path> | --file -) [--want rows|answer|reason] [--limit n] [--fields f,...] [--consent masked|clear]
 * [--clear <name>]...`: --clear marks a name for the answer's model, once a name, never split on its commas.
 */
export const search: Handler<Record<string, unknown>> = {
    flags: { file: { fills: ['question'], kind: 'value' }, question: null, clear: { input: 'clear', kind: 'list', whole: true } },
    /** Its inputs and its question, read once from --file, a path or - for the stdin, refused where none is given. */
    async prepare(ctx: Context, line: CommandLine): Promise<Record<string, unknown>> {
        const input = inputsOf(ctx, line.pattern, line.operation, line.parsed);
        const file = line.parsed.flags.get('file');
        if (typeof file !== 'string') usage('gb search reads its question with --file <path>, or --file - for the stdin, and never from its arguments');
        input.question = await fileText(ctx, file, '--file');
        return input;
    },
    async run(ctx: Context, run: CommandRun, input: Record<string, unknown>): Promise<number> {
        printReply(ctx, await run.client.call('search', input as never, run.options) as Readonly<Record<string, unknown>>);
        return EXIT.ok;
    },
};

/** A reply of rows and an answer, a search's or a turn's (commands/chat.ts), printed in the command's format as the header says. */
export function printReply(ctx: Context, reply: Readonly<Record<string, unknown>>): void {
    if (ctx.format === 'json') {
        printResult(ctx.io.streams, ctx.format, reply);
        return;
    }
    const { answer, ...found } = (ctx.format === 'text' ? inPlace(reply) : reply) as Readonly<Record<string, unknown>>;
    const asked = answer as SearchAnswer | undefined;
    if (asked !== undefined && ctx.format === 'text') {
        // A person reads the answer first: its text, said where it comes from where the memory does not state it, or no answer with why
        // and what to do next; the handles it cites, the rows it rests on, whether its reads make it complete, which not, and each unit
        // stated twice with its values, the units past those counted.
        const twice = asked.unitsStatedTwice?.map((unit) => `${unit.unit}: ${unit.values
            .map((line) => `${line.documentId} ${line.table}/${line.line} ${line.value ?? 'no value'}${line.day === null ? '' : ` (${line.day})`}`).join('; ')}`
            + `${unit.valuesTotal === undefined ? '' : ` (${unit.valuesTotal} values in all)`}`);
        const said = asked.noAnswer !== undefined ? `no answer (${asked.noAnswer.cause}, ${asked.noAnswer.action})`
            : asked.from === 'knowledge' ? 'answer, from what the model knows' : asked.from === 'unknown' ? 'answer, the model does not know' : 'answer';
        printResult(ctx.io.streams, ctx.format, {
            [said]: asked.text, handles: asked.handles.length === 0 ? 'none' : asked.handles.join(', '),
            rows: asked.restsOn, complete: asked.complete,
            'partial reads': asked.partialReads.length === 0 ? 'none' : asked.partialReads.map((read) => `step ${read.step} ${read.tool} (${read.why})`).join(', '),
            ...(twice === undefined ? {} : { 'stated twice': `${twice.join(' | ')}${asked.unitsStatedTwiceTotal === undefined ? '' : ` (${asked.unitsStatedTwiceTotal} units counted)`}` }),
            ...(asked.marksUnused === undefined ? {} : { 'marked names not shown to the model': asked.marksUnused }),
            ...(asked.releasedPart === undefined ? {} : { 'found by the release': asked.releasedPart.text, 'what it found comes from': asked.releasedPart.from }),
        });
    }
    printResult(ctx.io.streams, ctx.format, found);
    if (ctx.format === 'ndjson') {
        if (asked !== undefined) printResult(ctx.io.streams, ctx.format, { answer: asked });
        const { data: _rows, ...rest } = found;
        printResult(ctx.io.streams, ctx.format, rest);
    }
    printMaskedStep(ctx.io.streams, ctx.format, reply);
}
