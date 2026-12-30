// `gb chat send`: a turn of a conversation, sealed by the SDK for the masker with its conversation, Space, own id and want in the
// envelope's header, its text read with `--file` alone, from a file or the stdin as a search's question is, so that no turn ever stands in
// the process's arguments, which `ps` shows every user of the machine (docs/guide/cli-from-a-program.md): the operation's `text` is no flag
// of the command. The conversation is its bare word or --conversation-id, its Space --space or the manifest's, as `gb chat new` made it; to
// delete it, the manifest's only where it names one alone (context.ts, spaceNamed).
// A turn named by its key and no id has its id made of its project, Space, conversation, key, text and the fact it publishes, under this
// machine's secret (turnIdFor), so that a run again on this machine is the same turn. The reply is printed as `gb search` prints its own
// (search.ts, printReply), the conversation and the turn's id beside `partial` and the presentation; in text, after it, how many its
// answer left out of what it proposes forgotten and the next step. `gb chat history [--clear]` reads its thread again, masked or in clear
// (history); `gb chat delete [--message]` deletes the conversation, or its turn (remove).

import { createHash, createHmac } from 'node:crypto';
import { inClientForm } from '../../../../packages/client/src/index.ts';
import type { TurnMemory } from '../../../../packages/sdk/src/index.ts';
import { usage } from '../args.ts';
import { fileText, inputsOf, type CommandLine, type CommandRun, type Context, type Handler } from '../context.ts';
import { sayChosen, sayGone } from '../done.ts';
import { EXIT, printMaskedStep, printResult } from '../output.ts';
import { machineSecret } from './memories.ts';
import { printReply } from './search.ts';

/**
 * The id of a turn a program names by its Idempotency-Key and no id, the same for a run again, which the core answers as stored
 * where a new id under the key is refused as its reuse: an HMAC under this machine's secret of the project, the Space, the
 * conversation, the key, the text's digest and the fact it publishes, so that nothing the core holds tests a guess.
 */
export function turnIdFor(secret: Uint8Array, turn: {
    readonly projectId: string; readonly spaceId: string; readonly conversationId: string; readonly idempotencyKey: string; readonly text: string;
    readonly publish?: string;
}): string {
    const text = createHash('sha256').update(turn.text, 'utf8').digest('hex');
    const mac = createHmac('sha256', secret)
        .update(['gb-turn-id/1', turn.projectId, turn.spaceId, turn.conversationId, turn.idempotencyKey, text, turn.publish ?? ''].join('\0'), 'utf8').digest('hex');
    return inClientForm(mac.slice(0, 32));
}

/**
 * `gb chat send [<conversationId>] (--file <path> | --file -) --want rows|answer|reason [--consent masked|clear] [--clear <name>]...
 * [--speaker person|agent] [--publish <factId>]`: --clear marks a name for the answer's model as a search's does, once a name, never split
 * on its commas; --publish names a fact kept private after an agent's text, which the turn publishes.
 */
export const send: Handler<Record<string, unknown>> = {
    flags: { file: { fills: ['text'], kind: 'value' }, text: null, clear: { input: 'clear', kind: 'list', whole: true } },
    /** Its inputs and its text, read once from --file, a path or - for the stdin, refused where none is given. */
    async prepare(ctx: Context, line: CommandLine): Promise<Record<string, unknown>> {
        const input = inputsOf(ctx, line.pattern, line.operation, line.parsed);
        const file = line.parsed.flags.get('file');
        if (typeof file !== 'string') usage('gb chat send reads its turn with --file <path>, or --file - for the stdin, and never from its arguments');
        input.text = await fileText(ctx, file, '--file');
        return input;
    },
    async run(ctx: Context, run: CommandRun, input: Record<string, unknown>): Promise<number> {
        if (input.idempotencyKey !== undefined && input.message === undefined) {
            input.message = turnIdFor(machineSecret(ctx), {
                projectId: String(input.projectId), spaceId: String(input.spaceId), conversationId: String(input.conversationId),
                idempotencyKey: String(input.idempotencyKey), text: String(input.text), ...(input.publish === undefined ? {} : { publish: String(input.publish) }),
            });
        }
        const reply = await run.client.call('sendMessage', input as never, run.options) as Readonly<Record<string, unknown>>;
        printReply(ctx, reply);
        // The memory's one line holds every memory proposed, thousands past the bound: what it left out and the next step, apart for a person.
        const leftOut = (reply.memory as TurnMemory | undefined)?.forgetLeftOut;
        if (ctx.format === 'text' && leftOut !== undefined) printResult(ctx.io.streams, ctx.format, { 'forget left out': leftOut.count, 'next step': leftOut.nextStep });
        sayChosen(ctx, run);
        return EXIT.ok;
    },
};

/**
 * `gb chat history [<conversationId>] [--limit <n>] [--cursor <c>] [--all] [--clear] [--consent masked|clear]`: a page of the conversation's
 * thread, masked as it keeps it (readMaskedHistory); read again in clear under a history's envelope (readHistory), each value beside its tag,
 * with --clear or --consent clear, and typed in a shell, its text at a terminal, unless --consent masked (clearReadOf). --all walks each page.
 */
export const history: Handler<Record<string, unknown>> = {
    flags: { clear: { kind: 'switch' }, consent: { input: 'consent', kind: 'value' } },
    prepare(ctx: Context, line: CommandLine): Record<string, unknown> {
        const input = inputsOf(ctx, line.pattern, line.operation, line.parsed);
        if (line.pattern.view.operationId === 'readHistory' && input.consent === undefined) input.consent = { mode: 'clear' };
        return input;
    },
    async run(ctx: Context, run: CommandRun, input: Record<string, unknown>): Promise<number> {
        const page = await run.client.call(run.pattern.view.operationId as 'readHistory' | 'readMaskedHistory', input as never, run.options);
        if (ctx.format === 'ndjson') {
            // A message a line, then the page's other members on a last line: its cursor, and its presentation, which its program reads.
            const { data, ...rest } = page;
            printResult(ctx.io.streams, ctx.format, { data });
            printResult(ctx.io.streams, ctx.format, rest);
            return EXIT.ok;
        }
        printResult(ctx.io.streams, ctx.format, page);
        printMaskedStep(ctx.io.streams, ctx.format, page);
        return EXIT.ok;
    },
};

/**
 * `gb chat delete [<conversationId>] [--message <messageId>]`: the conversation deleted with its thread and the facts its turns remembered
 * (deleteConversation), or with --message its turn alone (deleteMessage), as its author or an administrator of the project deletes it; what it
 * deletes named on its own line, never by the manifest (context.ts, inputsOf), its Space --space, or the manifest's where it names one alone.
 * What is deleted is said on the stderr by its id (done.ts), since a 204 carries nothing.
 */
export const remove: Handler<Record<string, unknown>> = {
    flags: { message: { input: 'messageId', kind: 'value' } },
    /** Its inputs, its turn's id given by --message read as the operation's own --message-id, which it wins over wherever both are given. */
    prepare(ctx: Context, line: CommandLine): Record<string, unknown> {
        const flags = new Map(line.parsed.flags);
        const message = flags.get('message');
        if (message !== undefined) {
            flags.delete('message');
            flags.set('message-id', message);
        }
        return inputsOf(ctx, line.pattern, line.operation, { ...line.parsed, flags });
    },
    async run(ctx: Context, run: CommandRun, input: Record<string, unknown>): Promise<number> {
        await run.client.call(run.pattern.view.operationId as 'deleteConversation' | 'deleteMessage', input as never, run.options);
        sayGone(ctx, run, input);
        return EXIT.ok;
    },
};
