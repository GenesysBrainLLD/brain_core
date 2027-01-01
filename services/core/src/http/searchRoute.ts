// POST /v1/projects/{projectId}/search, search: the sealed search, entered as an opened tool's call is (sealedRead.ts). The client
// seals its question, and what it asks beside it, for the masker; the core, which cannot open it, is handed back the question masked and the
// options the payload asked, its Spaces among them, which the read gate decides, in memory, on the candidates the first statement read
// (readGate.ts): one the reader may not read refuses the search, by its position. Then the question's vector and the search's one statement
// (passageSearch.ts), which reads the rows' source too for a request to be answered. An answer or its reason takes its own bucket and the
// request's longer deadline once the masker said so, then answers from the rows found, the masker making every completion
// (services/core/src/answer/serve.ts). The reply goes back masked, encrypted for the reply key (gbcrep/1), and says each
// family's exit as the masker answered it, narrowed by the levels read again: asked in clear and let out, the masker's rendering sealed for
// that key beside it (gbreply/1), which the core relays and cannot open. The outcome names codes and counts.

import {
    ANSWER_REQUEST_MS, EXIT_FAMILIES, MODEL_REFUSALS, SEALED_CLEAR, exitsOf, narrowedPolicy, type QuestionMaskAnswer, type ReplyRenderAnswer, type VocabularySummary,
} from '../../../../packages/masker-wire/src/index.ts';
import { isVector, type QuestionVector } from '../embedding/queryEmbedder.ts';
import type { RequestLines } from '../log/coreLogger.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { refusalAnswer, refusalKind } from '../masker/refusals.ts';
import { CredentialWithdrawn, type ClearMaterial } from '../repositories/clearMaterial.ts';
import { ANSWER_K, searchPassages, searchPassagesAnswering, searchPassagesInClear, type FoundInClear, type FoundSource } from '../repositories/passageSearch.ts';
import { dayAt } from '../repositories/storeReads.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { filtersOf } from '../repositories/readRule.ts';
import { PassageSearchFailure } from '../repositories/statementFailures.ts';
import { PROMPT_DIGEST, type Classes } from '../answer/prompts.ts';
import { serveAnswer, type ComputationTool, type ServedAnswer } from '../answer/serve.ts';
import { rowOf, type FoundPassage } from '../search/rows.ts';
import { internal, maskerDeadline, maskerUnavailable, noVector, rateLimited, statementFailure, thrown, withdrawn } from './answers.ts';
import { problem, refused } from './problem.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import { answerRenderingOf, renderingOf, stillRead } from './clearRendering.ts';
import { createSealedRead, type SealedReadOptions } from './sealedRead.ts';
import { RETRY_AFTER_SECONDS, type Handler, type RouteAnswer } from './server.ts';
import { ANSWER_DOWN, ANSWER_MODEL_WAIT } from '../../../../packages/surface/src/index.ts';
import type { PayloadName } from '../../../../packages/surface/src/payloadForms.ts';

/** What a sealed search keeps of its request's time after a rendering: the reply's encryption. */
export const AFTER_THE_RENDERING_MS = 500;

export type SearchRouteOptions = SealedReadOptions & {
    readonly masker: Pick<MaskerChannel, 'questionMask' | 'completion' | 'compute' | 'replyRender' | 'releaseAdmit' | 'release'>;
    /** What an answer and its reason call beside the masker: the computation, the core's own unless a suite gives its own. */
    readonly answers?: { readonly computation?: ComputationTool };
    /** The masked question's vector in the embedding space the passages are stored in, `embeddingModel`, told the request's lines; or why none came back. */
    readonly embed: (masked: string, project: { readonly id: string; readonly incarnation: string }, signal: AbortSignal, lines: RequestLines | undefined) => Promise<QuestionVector>;
    readonly embeddingModel: string;
};

/** A refusal of the masker's, or its absence, which `away` answers, as the route of a payload `of` answers it, as the ingest's does (sealedIngestRoute.ts). */
function maskerFailure(error: unknown, now: () => number, of: PayloadName, away: (refusal: string) => RouteAnswer = maskerUnavailable): RouteAnswer {
    if (error instanceof MaskerUnavailable) return away('masker_unavailable');
    if (error instanceof MaskerRefused) {
        const answer = refusalAnswer(error, of);
        if (answer.kind === 'unavailable') return away(error.refusal);
        if (answer.kind === 'deadline') return maskerDeadline(error.refusal);
        if (answer.kind === 'defect') return internal({ maskerRefusal: error.refusal });
        if (answer.code === 'envelope_not_yet_valid' || answer.code === 'envelope_expired') {
            return { ...problem(answer.code, {}, { date: new Date(now()).toUTCString() }), outcome: { refusal: error.refusal } };
        }
        return refused(answer.code, answer.issues === undefined ? {} : { issues: answer.issues }, { refusal: error.refusal, ...(answer.place === undefined ? {} : { place: answer.place }) });
    }
    return thrown(error);
}

/** An answer whose request was released to be rendered in clear, its line naming the audit line written before the failure. */
export const withReleased = (answer: RouteAnswer, released: string | undefined): RouteAnswer =>
    (released === undefined ? answer : { ...answer, outcome: { ...answer.outcome, released } });

/**
 * A failure of a path that reads, a search's answer or an opened tool's, as the route of a payload `of` answers it: the masker's as the
 * question's are; a statement's by its code; anything else by its name. `away`, how the masker's absence is answered where a write came
 * before it.
 */
export function readFailure(error: unknown, now: () => number, of: PayloadName, away?: (refusal: string) => RouteAnswer): RouteAnswer {
    if (error instanceof CredentialWithdrawn) return withdrawn(error);
    if (error instanceof MaskerUnavailable || error instanceof MaskerRefused) return maskerFailure(error, now, of, away);
    if (error instanceof PassageSearchFailure) return statementFailure(error.name, error.code);
    const code = failureCode(error);
    return code !== null && /^[0-9A-Z]{5}$|^[A-Z_]+$/.test(code) ? statementFailure('AnswerReadFailure', code) : thrown(error);
}

/**
 * A failure of a search's answer as the route answers it: its chat model's wait, as the masker's completion met it, 503 with its wait; its
 * model not configured or stopped, or a check of the masker's between it and the core refused -- the continuation's among them, its reason
 * on the line alone --, answer_unavailable, the rows alone the next step; any other as readFailure. The edge's search answers its own so.
 */
export function answerFailure(error: unknown, now: () => number, of: PayloadName = 'search'): RouteAnswer {
    if (error instanceof MaskerRefused && (error.refusal === 'model_unavailable' || error.refusal === 'model_deferred')) {
        return { ...problem('unavailable', { detail: ANSWER_MODEL_WAIT }, { 'retry-after': String(RETRY_AFTER_SECONDS) }), outcome: { refusal: error.refusal } };
    }
    if (error instanceof MaskerRefused && ((MODEL_REFUSALS as readonly string[]).includes(error.refusal) || refusalKind(error.refusal).kind === 'defect')) {
        return { ...problem('answer_unavailable', { detail: ANSWER_DOWN }), outcome: { maskerRefusal: error.refusal } };
    }
    return readFailure(error, now, of);
}

/**
 * An answer's counts as its line holds them: what it wanted, the models' and the masker's calls, the agent's steps and tools, the refusal a
 * step's model ended the agent with, a remember completion's failure after a release, and its prompts' digest. The route's own masker calls
 * (`routeCalls`): the question's masking and a rendering here, none at the edge's search, where the masker masked it before.
 */
export function countsOf(served: ServedAnswer, routeCalls: number) {
    const { member, counts } = served;
    return {
        want: member.want, modelCalls: 1 + counts.vectors + counts.chat, steps: counts.steps, toolCalls: counts.toolCalls,
        handles: 'released' in member ? member.released.handles.length : member.handles.length,
        maskerCalls: routeCalls + counts.masker, ...(served.declined === undefined ? {} : { declined: served.declined }), prompt: PROMPT_DIGEST,
        ...(served.rememberFailed === undefined ? {} : { rememberFailed: served.rememberFailed }),
    };
}

export function createSearchRoute(options: SearchRouteOptions): Handler {
    const { masker, limiter } = options;
    const now = options.now ?? Date.now;
    const entry = createSealedRead(options, { operation: 'search', operationId: 'search', masks: true, catalog: false });

    return Object.freeze({
        ...entry.door,
        // A search for an answer or its reason, once the masker said so: the rows' 20 s are no agent's.
        extendedDeadlineMs: ANSWER_REQUEST_MS,
        async handle(request): Promise<RouteAnswer> {
            const { signal, traceId, lines, timeLeft, extendDeadline } = request;
            const entered = await entry.enter(request);
            if (!entered.ok) return entered.answer;
            const { read } = entered;
            const { db, reader, project, call } = read;
            let asked: QuestionMaskAnswer;
            try {
                asked = await masker.questionMask({ ...call, vocabulary: read.vocabulary as VocabularySummary }, signal, traceId, read.budgetMs);
            } catch (error) {
                return maskerFailure(error, now, 'search');
            }
            // Its fields of the search's closed list, as the masker read them before it answered and the channel's reader holds them.
            const { options: asks } = asked;
            // An answer or its reason, before any of its work: its own bucket, then the deadline its agent works within.
            const want = asks.want;
            if (want !== 'rows') {
                const answering = limiter?.take(read.credential, 'answer');
                if (answering !== undefined && !answering.ok) return rateLimited(answering.retryAfterSeconds);
                if (extendDeadline?.() !== true) return internal({ failure: 'deadline_exceeded' });
            }
            const decided = read.spacesOf(asks.spaces);
            if (!decided.admitted) return decided.answer;
            const { scope } = decided;
            // The masked question no row could hold, a NUL or a lone surrogate, as the edge's body is refused before its handler.
            if (holdsUnstorableCharacter(asked.masked)) return refused('unstorable_text');
            let vector: QuestionVector;
            try {
                vector = await options.embed(asked.masked, project, signal, lines);
            } catch (error) {
                return thrown(error);
            }
            if (!isVector(vector)) return noVector(vector);
            // Asked in clear and let out: rows, the search's one statement reads what their rendering reads too, the levels again, and writes the
            // request's audit line, released to be rendered (clearMaterial.ts); an answer or its reason, one statement after its model (serve.ts).
            const { presentation } = asked;
            const clear = presentation.effective === SEALED_CLEAR ? {
                subject: read.recipient.subject, recipient: read.recipient.via, want, clear: EXIT_FAMILIES.filter((family) => presentation.families[family].exit === 'on_request'),
                at: now(),
            } : null;
            const search = { reader, scope, filters: filtersOf(asks), ...(clear === null ? {} : { leaves: clear.clear }), question: asked.masked, vector, embeddingModel: options.embeddingModel, generation: call.registryGeneration,
                nameKeys: [...new Set(asked.nameKeys.map((k) => k.key))], day: dayAt(now()) };
            const limit = Math.min(asks.limit ?? ANSWER_K, ANSWER_K);
            let rows: readonly FoundPassage[];
            let material: ClearMaterial | null = null;
            let source: FoundSource | null = null;
            let classes: Classes = new Map();
            try {
                if (want === 'rows' && clear !== null) {
                    const inClear = await searchPassagesInClear(db, search, { ...clear, limit });
                    rows = inClear.rows.slice(0, limit);
                    material = inClear.material;
                } else if (want === 'rows') {
                    rows = (await searchPassages(db, search)).slice(0, limit);
                } else {
                    const answering = await searchPassagesAnswering(db, search);
                    rows = answering.rows.slice(0, limit);
                    source = answering.source;
                    classes = answering.classes;
                }
            } catch (error) {
                if (error instanceof CredentialWithdrawn) return withdrawn(error);
                return error instanceof PassageSearchFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            // The reply's plaintext, of the answer it holds or none, as the material `held` read: what it says of its consent is the masker's
            // answer, each family by the policy the first statement read, narrowed by the levels read again where they were; an answer in clear
            // shows the rows its statement after the model still reads, and nothing of the others.
            const composed = (answer: ServedAnswer | null, held: ClearMaterial | null) => {
                const told = held === null ? presentation : exitsOf('clear', narrowedPolicy(read.policy, held.policy), SEALED_CLEAR, true).presentation;
                const data = (answer?.rendering === undefined ? rows : stillRead(rows, answer.rendering)).map((row) => rowOf(row, asks.fields));
                return { told, data, plaintext: JSON.stringify({ data, partial: false, presentation: told, ...(answer === null ? {} : { answer: answer.member }) }) };
            };
            /** What an answer in clear is rendered by: the reply's rows, the rows it rests on and what its statement read. */
            const answerRendering = (answer: ServedAnswer, second: NonNullable<ServedAnswer['rendering']>) =>
                answerRenderingOf(rows, 'released' in answer.member ? answer.member.released.restsOn : answer.member.restsOn, second, scope.clusterIds[0]!);
            // The line a release's statement wrote, which a failure after it names.
            const releasing: { line: string | undefined } = { line: undefined };
            let answered: ServedAnswer | null = null;
            if (want !== 'rows' && source !== null) {
                try {
                    answered = await serveAnswer({ ...options.answers, masker, embed: options.embed, embeddingModel: options.embeddingModel }, {
                        want, db, read: { reader, scope, filters: search.filters }, question: asked, found: rows, classes, day: search.day, source, project, roots: call.roots,
                        knownIdentities: call.knownIdentities, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile, signal, timeLeft, now, marks: asked.marks,
                        ...(traceId === undefined ? {} : { traceId }), ...(lines === undefined ? {} : { lines }), ...(clear === null ? {} : { clear }),
                        // The reply a release completes, composed before it is sent as it is composed below.
                        completes: (answer) => {
                            const second = answer.rendering!;
                            releasing.line = second.material.released ?? undefined;
                            return { replyKey: read.replyKey, proof: call.proof, operationId: 'search', result: composed(answer, second.material).plaintext,
                                rendering: answerRendering(answer, second), handles: second.handles };
                        },
                    });
                } catch (error) {
                    return withReleased(answerFailure(error, now), releasing.line);
                }
                material = answered.rendering?.material ?? null;
            }
            const { told, data, plaintext } = composed(answered, material);
            const released = material?.released ?? undefined;
            // A release that answered rendered the reply it completes, sealed for its reader: the core relays it as composed and reads none of it.
            let rendered: ReplyRenderAnswer | null = answered?.released !== undefined && 'rendered' in answered.released ? answered.released.rendered : null;
            let renderings = 0;
            if (rendered === null && material !== null && told.effective === SEALED_CLEAR) {
                const budget = Math.floor(timeLeft() - AFTER_THE_RENDERING_MS);
                if (budget < 1) return withReleased(maskerDeadline('deadline_passed'), released);
                const second = answered?.rendering;
                const rendering = second === undefined || answered === null ? renderingOf(rows as readonly FoundInClear[], material) : answerRendering(answered, second);
                renderings = 1;
                try {
                    rendered = await masker.replyRender({
                        continuation: asked.continuation, replyKey: read.replyKey, proof: call.proof, operationId: 'search', result: plaintext, rendering,
                        ...(second === undefined ? {} : { handles: second.handles }),
                    }, signal, traceId, budget);
                } catch (error) {
                    return withReleased(maskerFailure(error, now, 'search'), released);
                }
            }
            const reply = read.reply(plaintext);
            return {
                status: 200, headers: { 'cache-control': 'no-store' }, body: rendered === null ? { reply } : { reply, rendered },
                outcome: {
                    rows: data.length, spaces: scope.clusterIds.length, ...('degradedReason' in told ? { degraded: told.degradedReason } : {}),
                    ...(answered === null ? {} : countsOf(answered, 1 + renderings)), ...(answered !== null || renderings === 0 ? {} : { maskerCalls: 2 }),
                    ...(released === undefined ? {} : { released }),
                },
            };
        },
    });
}
