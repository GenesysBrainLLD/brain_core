// The chat model as the masker's completion reaches it (calls/completion.ts): one call of a prompt the core composed of masked text, its
// answer read as JSON, and how many requests it sent. Its one implementation is chat.ts, of the masker's two modules that reach a model's
// client the one for masked text, the release's the other (masker-reaches-no-model-client); a suite stands a double of the client's in its
// place. A call that did not answer comes back as a refusal of the masker's closed set: the model's own refusal, model_refused, apart from
// a configuration's, a stop's and a retry's.

import type { AnswerSchemaWire } from '../../../../packages/masker-wire/src/index.ts';

/** The purposes of the completion's chat model, each its model of the client's lineup: a release's last answer that shows no name is the agent's. */
export type ChatPurposeOfCompletion = 'answer' | 'reason';

export type ChatCall = {
    readonly purpose: ChatPurposeOfCompletion;
    readonly prompt: string;
    readonly cacheBreaks: readonly number[];
    /** The strict schema the answer is held to: the direct answer's, or a step's of the agent. */
    readonly schema: AnswerSchemaWire;
    readonly project: { readonly id: string; readonly incarnation: string };
    /** One attempt's budget: the call's whole, whose deadline ends every attempt. */
    readonly timeoutMs: number;
    readonly signal: AbortSignal;
};

/** What the model answered, read as JSON, or none where it answered no JSON once more; and the requests the call sent. */
export type ChatAnswered = { readonly answer: unknown; readonly json: boolean; readonly asks: number };

export interface ChatPort {
    complete(call: ChatCall): Promise<ChatAnswered>;
}

/** What a release's model answered, read as JSON once, or none; or why it did not answer, a model's outcome by its class. */
export type ReleaseAnswered = { readonly answer: unknown; readonly json: boolean } | { readonly failed: 'refused' | 'unavailable' | 'misconfigured' };

/**
 * The release's destination as the completion reaches it (release.ts, its one implementation): its declared name, its model, its cache's
 * policy and how long it may keep what it is sent; one call of a prompt that shows a request's marked names, no tool.
 */
export type ReleasePort = {
    readonly destination: string;
    readonly model: string;
    readonly cache: 'in_request' | 'off_for_project' | 'none_declared' | 'kept_by_terms';
    readonly retentionDays: number;
    complete(call: { readonly prompt: string; readonly schema: AnswerSchemaWire; readonly timeoutMs: number; readonly signal: AbortSignal }): Promise<ReleaseAnswered>;
};
