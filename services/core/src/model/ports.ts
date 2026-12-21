// The model port: what the core's model calls reach outside it -- the ingest by document's brief, schema step and records
// (services/core/src/ingest/document/), the worker's stages. Its implementation is the client's JSON completion (packages/model-client,
// json.ts), which sends each call to the client of OpenAI's API, OpenAI's address or a gateway's in front of it; a search's answer is
// the masker's (services/masker/src/calls/completion.ts), and the core calls no chat model for it. The callers' tests drive it through doubles.

import type { JsonCall } from '../../../../packages/model-client/src/index.ts';

/** The purposes of the core's calls: the ingest by document's three, each with a model of its own in the settings (MODEL_SETTINGS). */
export const CORE_PURPOSES = Object.freeze(['extraction', 'brief', 'schema'] as const);
export type CorePurpose = (typeof CORE_PURPOSES)[number];

/** One JSON completion of the core's, for one of its purposes (packages/model-client, JsonCall). */
export type ModelCall = JsonCall & { readonly purpose: CorePurpose };

export interface ExtractionModel {
    /**
     * The answer parsed as JSON, `{}` for none; a content filter or a refusal is ModelCallRefused, and lasts. Text that is not
     * JSON is asked for once more, then UnusableModelOutput; a model the address does not serve is NamedModelNotServed. Any
     * other rejection is the call's own failure (packages/model-client, outcomes.ts), never asked again here.
     */
    completeJson(call: ModelCall): Promise<unknown>;
}
