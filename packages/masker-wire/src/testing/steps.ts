// What the chat model writes under the completion's strict schemas (completion.ts), as the suites' doubles of it write it: the direct
// answer, and an agent's step -- a tool's call, its keys one JSON object written as a text, or the answer --, each answer saying where it
// comes from.

import type { AnswerFrom } from '../answer.ts';

/** The direct answer as the model writes it: its text, the numbers of the rows it rests on, where it comes from, what it leaves unanswered. */
export const directWritten = (text: string, rows: readonly number[] = [], from: AnswerFrom = 'memory', unanswered: readonly string[] = []) => ({ text, rows, from, unanswered });

/** A fact as the model writes it: its words, the runs of its speaker's words it rests on, and the memory it replaces, none unless given. */
export type WrittenFact = { readonly fact: string; readonly said: readonly string[]; readonly replaces?: { readonly document: string; readonly because: string } | null };

/** Each fact as the strict schema has the model write it, every member there: none replaced where it names none. */
export const factsWritten = (remember: readonly WrittenFact[]) => remember.map((f) => ({ fact: f.fact, said: f.said, replaces: f.replaces ?? null }));

/**
 * A chat's turn's direct answer as the model writes it, the remember tool's members beside the direct answer's: each fact with the runs of
 * its speaker's words it rests on and the memory it replaces, and the ids asked forgotten.
 */
export const chatWritten = (text: string, rows: readonly number[] = [], remember: readonly WrittenFact[] = [],
    forget: readonly string[] = [], from: AnswerFrom = 'memory', unanswered: readonly string[] = []) => ({ ...directWritten(text, rows, from, unanswered), remember: factsWritten(remember), forget });

/** An agent's answer as the model writes it: its text, its rows each of a row's forms, where it comes from. */
export const answerWritten = (text: string, rows: readonly unknown[] = [], from: AnswerFrom = 'memory') => ({ tool: 'answer', call: null, answer: { text, rows, from } });

/** An agent's call of a tool as the model writes it: the tool, and its keys as one JSON object written as a text. */
export const callWritten = (tool: string, keys: Readonly<Record<string, unknown>> = {}) => ({ tool, call: JSON.stringify(keys), answer: null });

/** An agent's step that asks for its last answer with its request's marked names shown (completion.ts, ANSWER_WITH_VALUES). */
export const valuesWritten = () => ({ tool: 'answer_with_values', call: null, answer: null });

/** The agent's last answer as the model writes it, its marked names shown: the answer alone, its rows each of a row's forms. */
export const releaseWritten = (text: string, rows: readonly unknown[] = [], from: AnswerFrom = 'memory') => ({ text, rows, from });
