// `gb identities list`: an administrator's list of the project's identities, run with the data session, or under `gb --admin` with the
// administrator's -- the operation's session use is any. The reply is printed as the SDK opened it and held it to its schema; asked in
// clear (`--consent clear`), each identity's forms beside its tag (`values`), and asked with pairs (`--pairs N`), the pairs the judge is
// unsure of (`unsure`) and how many it is unsure of in all (`unsureOf`), both left out where no pair is read. JSON the reply whole;
// NDJSON the identities one a line, then the pairs read and their count on a line, then the page's other members; text each identity a
// line, each pair a line, then the rest. `--all` walks the identities alone, an identity a line in text (identityLine): the pairs are
// the project's, which a walk would ask again of each page and drop, so `--all` beside `--pairs` past 0 is refused before any request.

import { shownText, type IdentityList, type ListedIdentity, type TagValue, type UnsurePair } from '../../../../packages/sdk/src/index.ts';
import { usage } from '../args.ts';
import { inputsOf, type CommandLine, type CommandRun, type Context, type Handler } from '../context.ts';
import { EXIT, printMaskedStep, printResult } from '../output.ts';

/** A form or a side's value as the list shows one: in its tag's place, a tag no form the list holds fills beside words that say so, any other as a search shows it. */
const shown = (value: TagValue): string => ('reason' in value && value.reason === 'not_held' ? `${value.tag} (no form held)` : shownText(value.tag, [value]));

/** An identity a line: its tag and its type, its forms' values in their order, its counts, and its class, its root and its members. */
export function identityLine(row: ListedIdentity): string {
    const values = Array.isArray(row.values) ? (row.values as readonly TagValue[]) : [];
    const forms = values.length === 0 ? '' : `: ${values.map(shown).join('; ')}`;
    return `${row.tag} ${row.type}${forms} (documents ${row.documents}, passages ${row.passages}, writings ${row.writings}; class ${row.root}: ${row.members.join(', ')})`;
}

/** A pair the judge is unsure of a line: its score and the threshold, then each side's value beside its tag, or the tag as the search shows it. */
export function pairLine(pair: UnsurePair): string {
    const side = (value: TagValue) => ('value' in value ? `${value.tag} ${value.value}` : shown(value));
    return `unsure ${pair.score} (threshold ${pair.threshold}): ${pair.values.map(side).join('; ')}`;
}

/** `gb identities list [--consent masked|clear] [--pairs n] [--limit n] [--cursor id] [--all]`: its inputs the operation's, its output its own. */
export const listIdentities: Handler<Record<string, unknown>> = {
    prepare(ctx: Context, line: CommandLine): Record<string, unknown> {
        const input = inputsOf(ctx, line.pattern, line.operation, line.parsed);
        if (line.parsed.flags.get('all') === true && typeof input.pairs === 'number' && input.pairs > 0) {
            usage('--all walks the identities alone, and the pairs (--pairs) are the project\'s, asked of one page: give either, not both');
        }
        return input;
    },
    line: (item) => identityLine(item as ListedIdentity),
    async run(ctx: Context, run: CommandRun, input: Record<string, unknown>): Promise<number> {
        const reply = await run.client.call('listIdentities', input as never, run.options) as IdentityList;
        if (ctx.format === 'json') {
            printResult(ctx.io.streams, ctx.format, reply);
            return EXIT.ok;
        }
        const { data, unsure, unsureOf, ...rest } = reply;
        if (ctx.format === 'ndjson') {
            printResult(ctx.io.streams, ctx.format, { data });
            if (unsure !== undefined) printResult(ctx.io.streams, ctx.format, { unsure, unsureOf });
            printResult(ctx.io.streams, ctx.format, rest);
            return EXIT.ok;
        }
        for (const row of data) printResult(ctx.io.streams, ctx.format, identityLine(row));
        for (const pair of Array.isArray(unsure) ? (unsure as readonly UnsurePair[]) : []) printResult(ctx.io.streams, ctx.format, pairLine(pair));
        printResult(ctx.io.streams, ctx.format, unsureOf === undefined ? rest : { ...rest, unsureOf });
        printMaskedStep(ctx.io.streams, ctx.format, reply);
        return EXIT.ok;
    },
};
