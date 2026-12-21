// The one embedding space this deployment writes and searches: OpenAI's `text-embedding-3-large`, asked for at the vector
// columns' width (services/core/src/schema/columns.ts, EMBEDDING_DIMENSIONS), 1,536, which pgvector indexes. Recorded here, in
// code, as the stamp every row carries (`provider:model:dimensions`): the embedder is built for this space or refused
// (factEmbedder.ts), and the stages write it on every vector they store (services/core/src/ingest/document/), since a vector of
// another model, or of another width, is in a space no query vector is compared with. Another space is a decision, and a
// re-embedding, of its own.

import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';

export const EMBEDDING_SPACE = Object.freeze({ provider: 'openai', model: 'text-embedding-3-large', dimensions: EMBEDDING_DIMENSIONS });

/** The space as a row carries it. */
export const EMBEDDING_SPACE_STAMP = `${EMBEDDING_SPACE.provider}:${EMBEDDING_SPACE.model}:${EMBEDDING_SPACE.dimensions}`;

/**
 * Whether a model's name, as the settings give it (packages/model-client, GENESYSBRAIN_EMBEDDING_MODEL), names the space's model:
 * its own name, or the name a gateway gives it, `provider/model`.
 */
export function namesTheSpaceModel(name: string): boolean {
    return name === EMBEDDING_SPACE.model || name === `${EMBEDDING_SPACE.provider}/${EMBEDDING_SPACE.model}`;
}
