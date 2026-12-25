// The client of a model provider's API, one copy for every process that calls a model: the core's stages and vectors, and the masker's
// completion and release, which two modules of the masker reach (masker-reaches-no-model-client). Its settings (settings.ts), its two surfaces
// (client.ts), a JSON completion on the chat's (json.ts), what a call that does not answer comes to (outcomes.ts), how a retry waits
// (retry.ts) and the usage an answer reports (usage.ts). Node's own modules alone: no package.

export {
    ANSWER_LIMIT_BYTES, EmbeddingModelSwapped, ModelClient, cacheKeyOf, surfaceUrl,
    type CallOptions, type ChatAnswer, type ChatMessage, type ChatRequest, type ChatTextPart,
    type EmbeddingsAnswer, type EmbeddingsRequest, type ModelClientOptions, type ProjectRef, type ResponseFormat,
} from './client.ts';
export {
    BINDING, ModelCallDeferred, ModelCallFailure, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelCallTimedOut,
    ModelNotServed, OUTCOMES, PROVIDER_CODES, bindsMore, failureOfAnswer, identifierOf, isCredentialRefused, isFinalReplay, paramOf, systemCodeOf,
    type FailureFacts, type Outcome,
} from './outcomes.ts';
export {
    JSON_ASKS, JsonCompletion, NamedModelNotServed, UnusableModelOutput, lineupOf, parseJsonAnswer, requestsOf,
    type AnswerSchema, type ChatCallOptions, type ChatTransport, type JsonCall, type JsonLineup, type JsonRequests, type UsageObserver,
} from './json.ts';
export { LONGEST_WAIT_MS, backoffMs, retryAfterMs, waitBeforeRetry } from './retry.ts';
export {
    ApiKey, CHAT_PURPOSES, DEFAULTS, KNOWN_MODELS, MODEL_SETTINGS, RELEASE_CACHE_POLICIES, RELEASE_SETTINGS, SETTING_REASONS, SettingRefused, baseUrlOf, knownModel,
    modelSettingNames, readModelSettings, readReleaseSettings, type ChatPurpose, type ChatSettings, type HeaderNames, type ModelSettings, type ModelSettingsOf,
    type ReleaseCachePolicy, type ReleaseSettings, type SettingReason, type Surface,
} from './settings.ts';
export { reportedModel, usageOf, type Usage } from './usage.ts';
