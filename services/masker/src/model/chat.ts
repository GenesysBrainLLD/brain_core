// Of the masker's two modules that reach the client of a model provider's API (packages/model-client), the one for masked prompts alone,
// the release's the other (release.ts): the completion's (calls/completion.ts), whose prompt the core composed of masked text. Its settings are the client's for a search's answer
// and its agent's reasoning, read at the start, the key a secret's file the composer read; the address, its headers, the gateway's, the
// cache's switch and the Fast tier pass as the client takes them. A call that did not answer is the masker's refusal by its outcome:
// the model's own lasting refusal model_refused, which the agent reads as a step declined, and no configuration nor stop ever that.

import {
    JsonCompletion, MODEL_SETTINGS, ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelClient, ModelNotServed,
    NamedModelNotServed, SETTING_REASONS, SettingRefused, UnusableModelOutput, lineupOf, modelSettingNames, readModelSettings, requestsOf, type ChatSettings, type ChatTransport,
    type JsonLineup, type JsonRequests, type SettingReason,
} from '../../../../packages/model-client/src/index.ts';
import { MaskerRefused } from '../calls/refusal.ts';
import type { ChatAnswered, ChatCall, ChatPort, ChatPurposeOfCompletion } from './port.ts';

/** The label of a completion's call, by its purpose, handed back with its usage: never sent. */
const CALLERS: Readonly<Record<ChatPurposeOfCompletion, string>> = Object.freeze({ answer: 'SearchAnswer', reason: 'SearchAgent' });

/** A model's setting the start refuses: its name and why, never its value; the key's, `key`, by the file the composer read it of. */
export class ChatSettingsRefused extends Error {
    readonly setting: string;
    readonly reason: SettingReason;
    readonly key: boolean;
    constructor(setting: string, reason: SettingReason) {
        super(`the setting ${setting} is refused: ${reason}`);
        this.name = 'ChatSettingsRefused';
        this.setting = setting;
        this.reason = reason;
        this.key = setting === MODEL_SETTINGS.apiKey;
    }
}

/** Why a model's setting is refused, as the masker's start line says it: the client's closed list. */
export const CHAT_SETTING_REASONS = SETTING_REASONS;

/** What the masker reads of the models' settings: its completion's chat purposes, no embeddings. */
const READS = Object.freeze({ purposes: ['answer', 'reason'] as const, dimensions: null });

/** The settings' names the masker reads of its environment for the chat model, its key's aside, which a file holds: no other. */
export const CHAT_SETTING_NAMES = modelSettingNames(READS);

/** The chat model's settings as the masker's start reads them, its key the file's text the composer read: ChatSettingsRefused by name. */
export function readChatSettings(environment: Readonly<Record<string, string | undefined>>, key: string): ChatSettings {
    const named = Object.fromEntries(CHAT_SETTING_NAMES.map((name) => [name, environment[name]]));
    try {
        return readModelSettings({ ...named, [MODEL_SETTINGS.apiKey]: key }, READS);
    } catch (error) {
        if (error instanceof SettingRefused) throw new ChatSettingsRefused(error.setting, error.reason);
        throw error;
    }
}

/** A failure of the model's call as the completion answers it: the masker's refusal of its outcome, with the requests sent; an abort or a defect as it came. */
function refusalOf(error: unknown, signal: AbortSignal, asks: number): never {
    if (signal.aborted) throw error;
    const code = error instanceof ModelNotServed || error instanceof NamedModelNotServed || error instanceof ModelCallMisconfigured ? 'model_misconfigured'
        : error instanceof ModelCallStopped ? 'model_stopped' : error instanceof ModelCallRefused ? 'model_refused'
            : error instanceof ModelCallDeferred ? 'model_deferred' : error instanceof ModelCallRetryable ? 'model_unavailable' : null;
    if (code === null) throw error;
    throw new MaskerRefused(code, asks);
}

/** The completion's chat model on a transport -- the client, or a suite's double of it -- with the lineup and how its settings send a call. */
export function chatOn(transport: ChatTransport, lineup: JsonLineup, requests: JsonRequests): ChatPort {
    const model = new JsonCompletion(transport, lineup, requests);
    return {
        async complete(call: ChatCall): Promise<ChatAnswered> {
            let asks = 0;
            try {
                const answer = await model.completeJson({
                    caller: CALLERS[call.purpose], purpose: call.purpose, prompt: call.prompt, cacheBreaks: call.cacheBreaks, model: null, temperature: null,
                    timeoutMs: call.timeoutMs, project: call.project, signal: call.signal, onAsk: () => { asks += 1; }, schema: call.schema,
                });
                return { answer, json: true, asks };
            } catch (error) {
                if (error instanceof UnusableModelOutput) return { answer: null, json: false, asks };
                return refusalOf(error, call.signal, asks);
            }
        },
    };
}

/** The completion's chat model on the client its settings build. */
export const chatModel = (settings: ChatSettings): ChatPort => chatOn(new ModelClient({ settings }), lineupOf(settings), requestsOf(settings));
