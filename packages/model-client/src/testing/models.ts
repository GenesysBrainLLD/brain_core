// The models the suites name, one for each setting that names a model: any names a deployment could give, since no model is the
// repository's own (settings.ts). A suite that reads the settings spreads EVERY_MODEL into its environment; one that builds the
// model port takes TEST_MODELS as its lineup.

import { MODEL_SETTINGS, type ChatPurpose } from '../settings.ts';

export const TEST_MODELS: Readonly<Record<ChatPurpose, string>> = Object.freeze({
    extraction: 'gpt-5.6-luna', brief: 'gpt-5.6-luna', schema: 'gpt-5.6-terra', answer: 'gpt-5.6-luna', reason: 'gpt-5.6-luna',
});

/** The embeddings' model in the suites: the one space's the rows are written in. */
export const TEST_EMBEDDING_MODEL = 'text-embedding-3-large';

export const EVERY_MODEL: Readonly<Record<string, string>> = Object.freeze({
    ...Object.fromEntries(Object.entries(TEST_MODELS).map(([purpose, model]) => [MODEL_SETTINGS[purpose as ChatPurpose], model])),
    [MODEL_SETTINGS.embeddingModel]: TEST_EMBEDDING_MODEL,
});
