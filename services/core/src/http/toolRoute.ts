// POST /v1/projects/{projectId}/tools/{tool}, one route an opened tool (packages/masker-wire/src/tools.ts): the agent's tool
// (services/core/src/search/tools.ts) called by an outside agent, sealed as a search is and entered as one (sealedRead.ts), the envelope's
// operation the tool's own. The masker's one call opens the call, holds its names to the catalog the first statement read and masks its clear
// words, a filter's as its rows write them and any other as a question's; it answers the Spaces the payload names, which the read gate
// decides, in memory, on the candidates the same statement read (readGate.ts): one the reader may not read refuses the call, by its
// position. A call naming what the catalog does not hold is answered the tool's refusal, from that statement; else the tool runs under the
// request's read, its caps and cursors its own. The reply goes back masked, encrypted for the reply key (gbcrep/1), a tool's refusal inside
// it, with its code and its next step beside the words the agent's own reads (search/tools.ts, toolRefusal), and says each family's exit as
// the masker answered it: asked in clear, a plan's handles rendered and sealed for that key in the call that computes them, another tool's
// masked all the same.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import {
    EXIT_FAMILIES, OPENED_TOOL_NAMES, SEALED_CLEAR, isSource, isWriters, toolComputes, toolMasks, toolNameMembers, toolOperationId, toolReadsCatalog, type OpenedToolName,
    type ToolMaskAnswer, type ToolOperationId,
} from '../../../../packages/masker-wire/src/index.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import type { PlanClear } from '../answer/contract.ts';
import { planTool, type PlanSealed } from '../answer/private.ts';
import { isVector, type QuestionVector } from '../embedding/queryEmbedder.ts';
import type { RequestLines } from '../log/coreLogger.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { filtersOf } from '../repositories/readRule.ts';
import { TOOLS, recordSearch, toolRefusal, unknownNames, type ToolOptions } from '../search/tools.ts';
import type { ClassRead, StoreRead } from '../repositories/storeReads.ts';
import { noVector, statementFailure, thrown, withdrawn } from './answers.ts';
import { CredentialWithdrawn } from '../repositories/clearMaterial.ts';
import { refused } from './problem.ts';
import { createSealedRead, type SealedReadOptions } from './sealedRead.ts';
import { readFailure, withReleased } from './searchRoute.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** What a plan's computation leaves of the request's time: its reply's encryption. */
export const AFTER_THE_PLAN_MS = 500;

export type ToolRouteOptions = SealedReadOptions & {
    readonly masker: Pick<MaskerChannel, 'toolMask' | 'planCompute'>;
    /** The masked words' vector in the space the records' vectors are stored in, for `record_search`, told the request's lines; or why none came back. */
    readonly embed: (masked: string, project: { readonly id: string; readonly incarnation: string }, signal: AbortSignal, lines: RequestLines | undefined) => Promise<QuestionVector>;
    readonly embeddingModel: string;
};

/** A tool's statement that failed, by its code; anything else by its name. */
function toolFailure(error: unknown): RouteAnswer {
    const code = failureCode(error);
    return code !== null && /^[0-9A-Z]{5}$|^[A-Z_]+$/.test(code) ? statementFailure('ToolReadFailure', code) : thrown(error);
}

/** The opened tools' routes, by their operations' ids: one a tool of the table, and none else; the composition binds each by its name. */
export function createToolRoutes(options: ToolRouteOptions): { readonly [N in OpenedToolName as ToolOperationId<N>]: Handler } {
    return Object.freeze(Object.fromEntries(OPENED_TOOL_NAMES.map((tool) => [toolOperationId(tool), createToolRoute(tool, options)]))) as never;
}

export function createToolRoute(tool: OpenedToolName, options: ToolRouteOptions): Handler {
    const { masker } = options;
    const now = options.now ?? Date.now;
    const names = toolReadsCatalog(tool);
    const entry = createSealedRead(options, { operation: tool, operationId: toolOperationId(tool), masks: toolMasks(tool), catalog: names });

    type Ran = { readonly reply: unknown; readonly maskerCalls?: number; readonly sealed?: PlanSealed } | { readonly answer: RouteAnswer };
    /** What a tool runs beside its masked call: the masker's answer whole, the request's trace, lines and time, the first Space's current epoch, a plan's clear. */
    type Beside = {
        readonly masked: ToolMaskAnswer; readonly traceId?: string; readonly lines?: RequestLines; readonly timeLeft: () => number; readonly currentEpoch: number;
        readonly clear?: PlanClear; readonly onReleased?: (id: string) => void;
    };
    type Run = (call: ToolMaskAnswer['call'], read: StoreRead & ClassRead, db: ReturnType<DatabaseHandle['forRequest']>, project: { readonly id: string; readonly incarnation: string },
        signal: AbortSignal, beside: Beside) => Promise<Ran>;
    /**
     * Each opened tool as its route runs it on a masked call under the request's read -- its reply, data or its refusal by name, or the
     * route's own answer --: `record_search` on the vector of the masked words. A tool the table does not open has none.
     */
    const door: ToolOptions = { now, opened: true };
    const runs: { readonly [K in OpenedToolName]: Run } = {
        records: async (call, read, db) => ({ reply: await TOOLS.records(db, read, call, door) }),
        unit_history: async (call, read, db) => ({ reply: await TOOLS.unit_history(db, read, call, door) }),
        entity: async (call, read, db) => ({ reply: await TOOLS.entity(db, read, call, door) }),
        read: async (call, read, db) => ({ reply: await TOOLS.read(db, read, call, door) }),
        record_search: async (call, read, db, project, signal, beside) => {
            const query = call.query;
            if (typeof query !== 'string' || query.trim() === '') return { reply: toolRefusal('record_search takes "query", the words to search for', 'invalid_request', true) };
            // The masked words no row could hold, a NUL or a lone surrogate, refused as a search's question is.
            if (holdsUnstorableCharacter(query)) return { answer: refused('unstorable_text') };
            const vector = await options.embed(query, project, signal, beside.lines);
            if (!isVector(vector)) return { answer: noVector(vector) };
            return { reply: await recordSearch(db, read, { vector, embeddingModel: options.embeddingModel }, door) };
        },
        // A plan, its steps that depend on a value computed in one call under the continuation its opening minted, none of its results kept.
        private: async (call, read, db, project, signal, beside) => {
            const computation = beside.masked.computation;
            if (computation === undefined) return { answer: readFailure(new MaskerUnavailable(), now, tool) };
            const ran = await planTool({
                db, read, workspace: project.id, computation, currentEpoch: beside.currentEpoch, masker, signal, ...(beside.traceId === undefined ? {} : { traceId: beside.traceId }),
                budgetMs: () => beside.timeLeft() - AFTER_THE_PLAN_MS, now, ...(beside.clear === undefined ? {} : { clear: beside.clear }),
                ...(beside.onReleased === undefined ? {} : { onReleased: beside.onReleased }),
            }, call);
            return { reply: ran.reply, maskerCalls: ran.maskerCalls, ...(ran.sealed === undefined ? {} : { sealed: ran.sealed }) };
        },
    };
    const run: Run = runs[tool];

    return Object.freeze({
        ...entry.door,
        async handle(request): Promise<RouteAnswer> {
            const { signal, traceId, lines, timeLeft } = request;
            const entered = await entry.enter(request);
            if (!entered.ok) return entered.answer;
            const { read } = entered;
            const { call } = read;
            let masked: ToolMaskAnswer;
            try {
                masked = await masker.toolMask({ ...call, vocabulary: read.vocabulary, catalog: names ? read.catalog ?? [] : null }, signal, traceId, read.budgetMs);
            } catch (error) {
                return readFailure(error, now, tool);
            }
            const decided = read.spacesOf(masked.spaces);
            if (!decided.admitted) return decided.answer;
            const { scope } = decided;
            const { presentation } = masked;
            // A plan asked in clear and let out: released in the statement that reads its writes, its handles rendered as they are computed.
            const clear: PlanClear | undefined = toolComputes(tool) && presentation.effective === SEALED_CLEAR ? {
                read: {
                    subject: read.recipient.subject, recipient: read.recipient.via, want: 'private', clear: EXIT_FAMILIES.filter((family) => presentation.families[family].exit === 'on_request'),
                },
                policy: read.policy, replyKey: read.replyKey, proof: call.proof,
            } : undefined;
            // The call's filters narrow its read, conditions more in the tool's statements, and the tool reads the rest of its call. Off the
            // grammars the masker held them to, the masker failed.
            const { writers, source, ...asked } = masked.call;
            if ((writers !== undefined && !isWriters(writers)) || (source !== undefined && !isSource(source))) return readFailure(new MaskerUnavailable(), now, tool);
            const filters = filtersOf({ writers: writers ?? null, source: source ?? null });
            let ran: Ran;
            // The audit line a plan in clear wrote, which names it where its computation fails after it.
            let released: string | undefined;
            if (masked.unknown.length > 0) {
                // A name the catalog does not hold, marked by its member: the tool's refusal from the catalog the first statement read, and
                // no statement more. A mark of no member this tool names the catalog by is the masker's failure, never a refusal.
                if (masked.unknown.some((member) => !toolNameMembers(tool).includes(member))) return readFailure(new MaskerUnavailable(), now, tool);
                ran = { reply: await unknownNames(masked.unknown, masked.call.type, read.catalog ?? []) };
            } else {
                try {
                    ran = await run(asked, { reader: read.reader, scope, filters, generation: call.registryGeneration }, read.db, read.project, signal, {
                        masked, traceId, lines, timeLeft, currentEpoch: call.context.currentEpoch,
                        ...(clear === undefined ? {} : { clear, onReleased: (id: string) => { released = id; } }),
                    });
                } catch (error) {
                    if (error instanceof CredentialWithdrawn) return withdrawn(error);
                    return error instanceof MaskerRefused || error instanceof MaskerUnavailable ? withReleased(readFailure(error, now, tool), released) : toolFailure(error);
                }
            }
            if ('answer' in ran) return ran.answer;
            // What the reply says of its consent is the masker's answer, each family by the policy the first statement read, narrowed for a plan
            // in clear by the levels read again; its text the one the rendering's head binds, which the core relays and cannot open.
            const told = ran.sealed?.told ?? presentation;
            const reply = read.reply(ran.sealed?.text ?? JSON.stringify({ data: ran.reply, presentation: told }));
            const refusedByTool = ran.reply !== null && typeof ran.reply === 'object' && 'error' in ran.reply;
            const rendered = ran.sealed?.rendered;
            return {
                status: 200, headers: { 'cache-control': 'no-store' }, body: rendered === undefined ? { reply } : { reply, rendered },
                outcome: {
                    spaces: scope.clusterIds.length, maskerCalls: 1 + (ran.maskerCalls ?? 0), maskings: masked.counts.texts, ...(refusedByTool ? { toolRefused: true } : {}),
                    ...('degradedReason' in told ? { degraded: told.degradedReason } : {}),
                    // The audit line a plan in clear wrote, whether the tool answered or refused after it: as a failure's line names it.
                    ...((ran.sealed?.released ?? released) === undefined ? {} : { released: ran.sealed?.released ?? released }),
                },
            };
        },
    });
}
