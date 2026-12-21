// The one seam between the fact embedder and what carries its embedding requests: the embeddings surface of the client of
// OpenAI's API (packages/model-client, ModelClient), whose own options a request's label rides beside. The client is the one
// implementation; the suites' double stands in for it (services/core/src/embedding/testing/transport.ts) and answers with
// what the client hands back: each text's vector by the answer's index, or the outcome of a request that did not answer,
// after the client's attempts. The embedder reads the vectors, and refuses what the index cannot compare.

import type { CallOptions, EmbeddingsAnswer, EmbeddingsRequest } from '../../../../packages/model-client/src/index.ts';

/** A request's options, and its label: the client ignores the label, a double reads it. */
export type EmbeddingCallOptions = CallOptions & { readonly caller: string };

export interface EmbeddingTransport {
    /** One request: the vectors of its texts, or the outcome it came to. Aborted by its signal, it rejects with the signal's reason. */
    embeddings(request: EmbeddingsRequest, options: EmbeddingCallOptions): Promise<EmbeddingsAnswer>;
}
