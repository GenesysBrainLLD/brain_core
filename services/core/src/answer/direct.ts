// A search's direct answer: one completion of the purpose `answer`, the masker's (packages/masker-wire, completion.ts), held to its schema,
// that reads the masked question and the first search's rows, numbered, each document's brief beside its first row (prompts.ts), and
// answers the text masked, the rows it rests on by their numbers, where it comes from and what it leaves unanswered. It is the memory's
// where the model says so and the rows it lists resolve to rows shown; none otherwise -- an answer the model's own or of no row, one whose
// words write a form of a handle, which no computation of a direct answer returned, or of a tag neither the question nor a row writes the
// same way but one the masker wrote for words the sources hold, one it wrote REDACTED among them, and a call its model declines --, and the
// agent reads further (serve.ts). Its words are never read for it, nor are what it leaves but as parts that stand.

import type { CompletionAnswer, CompletionModelCall } from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused } from '../masker/channel.ts';
import type { RestingRow } from './contract.ts';
import { callOf, tagFormsIn, tagsIn, type AnswerPrompt, type PromptRow } from './prompts.ts';

/** One attempt's budget: a call that reads the first search's rows and writes a short answer. Provisional, as the deadline is. */
export const ANSWER_CALL_MS = 20_000;

/**
 * The direct answer as the request keeps it, the memory's: its text, the rows it rests on, one at least, and their numbers; and each part of
 * its question it leaves unanswered, masked, none where it answers the whole question.
 */
export type DirectAnswer = { readonly text: string; readonly restsOn: readonly RestingRow[]; readonly rows: readonly number[]; readonly unanswered: readonly string[] };

/** A completion of the request's, its source the rows shown so far (serve.ts): the prompt and how it is sent, within a budget. */
export type Complete = (model: Omit<CompletionModelCall, 'project'>, budgetMs: number) => Promise<CompletionAnswer>;

export type DirectInput = {
    readonly complete: Complete;
    readonly question: string;
    readonly rows: readonly PromptRow[];
    /** A turn's conversation's last messages' texts, whose tags its prompt shows as the rows' are. */
    readonly thread?: readonly string[];
    /** Their prompt, as the request built it (serve.ts): directPrompt's of the question, the rows, the day read at and a turn's conversation. */
    readonly prompt: AnswerPrompt;
    /** The call's budget: ANSWER_CALL_MS, or less where the request has less left. */
    readonly timeoutMs: number;
};

/**
 * The direct answer, one completion: its text masked, the rows it rests on, a number of no row dropped, what it leaves; null, the agent
 * reading on, where the model says it is not the memory's, where none of its numbers is a row's, where it is no answer of the schema's,
 * where its words write a handle's form or a tag no row nor the question writes, and where the model declines the call.
 */
export async function directAnswer(input: DirectInput): Promise<DirectAnswer | null> {
    let answered: CompletionAnswer;
    try {
        answered = await input.complete({ purpose: 'answer', ...callOf(input.prompt), cacheBreaks: [] }, input.timeoutMs);
    } catch (error) {
        // A declined call says nothing of the rows, so the request is not failed: the agent reads on the same rows.
        if (error instanceof MaskerRefused && error.refusal === 'model_refused') return null;
        throw error;
    }
    const { step } = answered;
    if (step.kind !== 'answer' || step.from !== 'memory' || step.text.trim() === '') return null;
    if (step.faults.handles.length + step.faults.tags.length + step.faults.forms > 0) return null;
    // Every tag its prompt showed: the question's, each row's words and brief, what displaces it, what stands beside it and what of it no longer
    // holds with what holds now, the thread's.
    const shown = new Set([...tagsIn(input.question), ...input.rows.flatMap((row) => [...tagsIn(row.text), ...tagsIn(JSON.stringify([row.brief ?? null, row.moved])),
        ...(row.displaced === null ? [] : tagsIn(row.displaced.now)), ...row.beside.flatMap((b) => (b.value === null ? [] : tagsIn(b.value)))]),
        ...(input.thread ?? []).flatMap(tagsIn)]);
    // Its text and what it leaves, both its model's words, held alike; a tag the masker wrote for the model's words in clear that the request's
    // sources hold is the sources', no tag of the model's.
    const unanswered = step.unanswered ?? [];
    const sourced = new Set(step.sourced ?? []);
    const forms = [step.text, ...unanswered].map(tagFormsIn);
    if (forms.some((f) => f.handles.length > 0 || f.tags.some((tag) => !shown.has(tag) && !sourced.has(tag)))) return null;
    const numbers = [...new Set(step.rows.filter((n): n is number => typeof n === 'number' && n <= input.rows.length))];
    if (numbers.length === 0) return null;
    return { text: step.text, restsOn: numbers.map((n) => ({ documentId: input.rows[n - 1]!.documentId, ordinal: input.rows[n - 1]!.ordinal })), rows: numbers, unanswered };
}
