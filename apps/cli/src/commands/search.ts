// `gb search`: the sealed search, its question read with `--file` alone, from a file or the stdin as an ingest's content is, so
// that no question ever stands in the process's arguments, which `ps` shows every user of the machine (docs/guide/cli-from-a-program.md):
// the operation's `question` is no flag of the command. The reply is printed as the SDK opened it and held it to its schema, asked in clear
// (`--consent clear`) each value beside its tag; in NDJSON a row a line, then the answer where one was asked (`--want answer|reason`) on a
// line of its own, then its other members on a last line; in text, each value in its tag's place (output.ts, inPlace), the answer's text,
// its handles, its rows, whether its reads make it complete and those that do not, each unit two documents state, with the documents in
// all and the units counted where more than shown, and what a release found beside the answer: of these, those the answer holds in a shape
// this CLI knows, since a later release may answer in a form that lacks some or gives one another shape; and after them, as it came, each
// member this CLI does not know, or whose shape it does not (readable).

import { SCHEMAS, type SearchAnswer } from '../../../../packages/sdk/src/index.ts';
import { resolverOf, validate, type Json, type JsonObject, type Resolver } from '../../../../packages/surface/src/jsonSchema.ts';
import { opened } from '../../../../packages/surface/src/opened.ts';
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

/** Each member of an answer by the schema this CLI carries of it, opened (opened.ts), and what resolves the components it names, opened too. */
let carried: { readonly members: JsonObject; readonly resolve: Resolver } | null = null;

/** Them, opened once, as the first answer is printed in text. */
function membersCarried() {
    if (carried === null) {
        const resolve = resolverOf({ components: { schemas: SCHEMAS } } as unknown as Json);
        const schemas = Object.fromEntries(Object.entries(SCHEMAS).map(([name, schema]) => [name, opened(schema as Json, { resolve })]));
        carried = { members: (schemas.SearchAnswer as JsonObject).properties as JsonObject, resolve: resolverOf({ components: { schemas } }) };
    }
    return carried;
}

/** The members read in another's line, printed as they came where that other did: the units in all with the units given, the values with the text they stand in. */
const BESIDE: Readonly<Record<string, string>> = Object.freeze({ unitsStatedTwiceTotal: 'unitsStatedTwice', values: 'text' });

/**
 * Whether text reads an answer's member, for a line or to leave it to JSON: one this CLI knows, in a shape it knows, which holds the schema
 * carried of it, opened, whatever a later release adds inside it. Any other is printed as it came.
 */
function readable(answer: Readonly<Record<string, unknown>>, name: string): boolean {
    const { members, resolve } = membersCarried();
    const other = BESIDE[name];
    return Object.hasOwn(members, name) && validate(answer[name] as Json, members[name], resolve).length === 0
        && (other === undefined || answer[other] === undefined || readable(answer, other));
}

/** A list's items one after another, `none` for an empty one. */
const listed = <T>(list: readonly T[], said: (item: T) => string): string => (list.length === 0 ? 'none' : list.map(said).join(', '));

/**
 * An answer as a person reads it: its text, said where it comes from where the memory does not state it, or no answer with why and what to
 * do next; the handles it cites, the rows it rests on, whether its reads make it complete, which not, and each unit stated twice with its
 * values, the units past those counted; then, as it came, each member none of these lines may read (readable). One that says why no answer
 * came, or where it comes from, in a shape not read is no answer still, or from a source not known: never the memory's.
 */
function printAnswer(ctx: Context, answer: Readonly<Record<string, unknown>>): void {
    const given = Object.entries(answer).filter(([, member]) => member !== undefined);
    const those = (read: boolean) => Object.fromEntries(given.filter(([name]) => readable(answer, name) === read));
    const asked = (inPlace({ answer: those(true) }) as { readonly answer: Partial<SearchAnswer> }).answer;
    const twice = asked.unitsStatedTwice?.map((unit) => `${unit.unit}: ${unit.values
        .map((line) => `${line.documentId} ${line.table}/${line.line} ${line.value ?? 'no value'}${line.day === null ? '' : ` (${line.day})`}`).join('; ')}`
        + `${unit.valuesTotal === undefined ? '' : ` (${unit.valuesTotal} values in all)`}`);
    const said = asked.noAnswer !== undefined ? `no answer (${asked.noAnswer.cause}, ${asked.noAnswer.action})` : (answer.noAnswer ?? null) !== null ? 'no answer'
        : asked.from === 'knowledge' ? 'answer, from what the model knows' : asked.from === 'unknown' ? 'answer, the model does not know'
            : asked.from === undefined && answer.from !== undefined ? 'answer, from a source this CLI does not know'
                : asked.from === undefined || asked.from === 'memory' ? 'answer' : `answer, from ${String(asked.from)}`;
    const lines = (of: Readonly<Record<string, unknown>>) => { if (Object.keys(of).length > 0) printResult(ctx.io.streams, ctx.format, of); };
    lines({
        ...(asked.text === undefined && asked.noAnswer === undefined && asked.from === undefined ? {} : { [said]: asked.text ?? '' }),
        ...(asked.handles === undefined ? {} : { handles: listed(asked.handles, String) }),
        ...(asked.restsOn === undefined ? {} : { rows: asked.restsOn }), ...(asked.complete === undefined ? {} : { complete: asked.complete }),
        ...(asked.partialReads === undefined ? {} : { 'partial reads': listed(asked.partialReads, (read) => `step ${read.step} ${read.tool} (${read.why})`) }),
        ...(twice === undefined ? {} : { 'stated twice': `${twice.join(' | ')}${asked.unitsStatedTwiceTotal === undefined ? '' : ` (${asked.unitsStatedTwiceTotal} units counted)`}` }),
        ...(asked.marksUnused === undefined ? {} : { 'marked names not shown to the model': asked.marksUnused }),
        ...(asked.releasedPart === undefined ? {} : { 'found by the release': asked.releasedPart.text, 'what it found comes from': asked.releasedPart.from }),
    });
    // Apart, so that a member named as a line above is a line more, and takes the place of none.
    lines(those(false));
}

/** A reply of rows and an answer, a search's or a turn's (commands/chat.ts), printed in the command's format as the header says. */
export function printReply(ctx: Context, reply: Readonly<Record<string, unknown>>): void {
    if (ctx.format === 'json') {
        printResult(ctx.io.streams, ctx.format, reply);
        return;
    }
    const { answer, ...found } = reply;
    // A person reads the answer first.
    if (answer !== undefined && ctx.format === 'text') printAnswer(ctx, answer as Readonly<Record<string, unknown>>);
    printResult(ctx.io.streams, ctx.format, ctx.format === 'text' ? inPlace(found) : found);
    if (ctx.format === 'ndjson') {
        if (answer !== undefined) printResult(ctx.io.streams, ctx.format, { answer });
        const { data: _rows, ...rest } = found;
        printResult(ctx.io.streams, ctx.format, rest);
    }
    printMaskedStep(ctx.io.streams, ctx.format, reply);
}
