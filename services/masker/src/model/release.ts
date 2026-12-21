// The release's destination (the selective clear): the masker's second module that reaches a model provider's client, beside the
// completion's (chat.ts), for the one prompt that shows a search's marked names in clear, at its last step. Its settings are its own
// (packages/model-client, readReleaseSettings), its address and its key the chat's or another's: one account's keys share one cache, so
// what holds a release's text apart is the random value its one message opens with, drawn for it alone and held by nothing after, so
// that no text another composes shares its first bytes in a provider's cache. One request, one attempt: a single message of text, its
// answer bounded, held to the strict schema of the step and read as JSON once; no breakpoint, no cache key, no header of ours, the
// cache's control sent only where its policy says the request carries it, and a refusal of it the call's end.

import { randomBytes } from 'node:crypto';
import { RELEASE_DESTINATION } from '../../../../packages/masker-wire/src/index.ts';
import {
    DEFAULTS, ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelClient, ModelNotServed, RELEASE_SETTINGS,
    SettingRefused, UnusableModelOutput, parseJsonAnswer, readReleaseSettings, type ReleaseSettings, type SettingReason,
} from '../../../../packages/model-client/src/index.ts';
import type { ReleasePort } from './port.ts';

/** The most tokens a release's answer is asked for: its text's bytes (packages/masker-wire, RELEASED_TEXT_BYTES) at about four a token, which the masker holds after. */
export const RELEASE_OUTPUT_TOKENS = 2_048;

/** The random bytes a release's one message opens with, written as base64url on a line of their own: 256 bits no one else draws. */
export const RELEASE_OPENING_BYTES = 32;


/** A transport of the client's chat, the client itself or a suite's double: what the release sends through. */
export type ReleaseTransport = Pick<ModelClient, 'chat'>;

/** The release on a transport -- the client its settings build, or a suite's double of it. */
export function releaseOn(transport: ReleaseTransport, settings: Pick<ReleaseSettings, 'destination' | 'model' | 'cache' | 'retentionDays'>): ReleasePort {
    return {
        destination: settings.destination, model: settings.model, cache: settings.cache, retentionDays: settings.retentionDays,
        async complete(call) {
            try {
                const opening = randomBytes(RELEASE_OPENING_BYTES).toString('base64url');
                const answer = await transport.chat({
                    model: settings.model, messages: [{ role: 'user', content: `${opening}\n${call.prompt}` }],
                    responseFormat: { type: 'json_schema', json_schema: { name: call.schema.name, strict: true, schema: call.schema.schema } },
                    maxOutputTokens: RELEASE_OUTPUT_TOKENS, ...(settings.cache === 'in_request' ? { promptCacheMode: 'explicit' as const } : {}),
                }, { purpose: 'release', project: null, signal: call.signal, timeoutMs: call.timeoutMs });
                return answer.content === null ? { answer: null, json: false } : { answer: parseJsonAnswer(answer.content), json: true };
            } catch (error) {
                if (call.signal.aborted) throw error;
                if (error instanceof UnusableModelOutput) return { answer: null, json: false };
                if (error instanceof ModelNotServed || error instanceof ModelCallMisconfigured || error instanceof ModelCallStopped) return { failed: 'misconfigured' };
                if (error instanceof ModelCallRefused) return { failed: 'refused' };
                if (error instanceof ModelCallDeferred || error instanceof ModelCallRetryable) return { failed: 'unavailable' };
                throw error;
            }
        },
    };
}

/** A release's setting the start refuses: its name and why, never its value; the key's by the file a process read it of. */
export class ReleaseSettingsRefused extends Error {
    readonly setting: string;
    readonly reason: SettingReason;
    constructor(setting: string, reason: SettingReason) {
        super(`the setting ${setting} is refused: ${reason}`);
        this.name = 'ReleaseSettingsRefused';
        this.setting = setting;
        this.reason = reason;
    }
}

/** The release's settings' names a start reads, its key's file's aside: no other. */
export const RELEASE_SETTING_NAMES: readonly string[] = Object.freeze(Object.values(RELEASE_SETTINGS));

/**
 * The release's destination as a start reads it, or null where none is configured: its settings, its key the text of `keyFile`'s file, its
 * name a destination's (`not_a_name`).
 */
export function readRelease(environment: Readonly<Record<string, string | undefined>>, key: string | null, keyFile: string): ReleasePort | null {
    let settings: ReleaseSettings | null;
    try {
        settings = readReleaseSettings(environment, key, keyFile);
    } catch (error) {
        if (error instanceof SettingRefused) throw new ReleaseSettingsRefused(error.setting, error.reason);
        throw error;
    }
    if (settings === null) return null;
    if (!RELEASE_DESTINATION.test(settings.destination)) throw new ReleaseSettingsRefused(RELEASE_SETTINGS.destination, 'not_a_name');
    return releaseModel(settings);
}

/** The release on the client its settings build: one attempt, no header of ours. */
export const releaseModel = (settings: ReleaseSettings): ReleasePort => releaseOn(new ModelClient({
    settings: { baseUrl: settings.baseUrl, apiKey: settings.apiKey, timeoutMs: DEFAULTS.timeoutMs, attempts: 1, gatewayHeaders: false, headers: DEFAULTS.headers },
}), settings);
