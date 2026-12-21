// The embedders' hook wired to its lines (services/core/src/embedding/factEmbedder.ts, `onTruncated`): a vector kept though its text
// was cut to what one input holds. The worker's embedder's are lines of its process (services/core/src/worker/ingestWorker.ts): a
// job's attempt is no request's, and its own line names its job. A question's call's are lines of the request that made it, with
// that request's trace id: one embedder serves every request of its process, so the call is handed its request's lines
// (embedding/queryEmbedder.ts, QueryCallOptions) and the embedder tells the call's observer, never a line of the process.

import type { FactEmbedderOptions } from '../embedding/factEmbedder.ts';
import type { QueryCallOptions } from '../embedding/queryEmbedder.ts';
import type { CoreLogger, RequestLines } from './coreLogger.ts';

/** The worker's embedder's hook, writing its line of the process; none without a logger. */
export function factEmbedderLines(logger: CoreLogger | undefined): Pick<FactEmbedderOptions, 'onTruncated'> {
    if (logger === undefined) return {};
    return { onTruncated: () => logger.process('NOTICE', 'embedding_truncated', { purpose: 'document' }) };
}

/** A query's call's hook, writing its line of the request whose lines it is handed; none without them. */
export function queryEmbedderLines(lines: RequestLines | undefined): Pick<QueryCallOptions, 'onTruncated'> {
    if (lines === undefined) return {};
    return { onTruncated: () => lines.line('NOTICE', 'embedding_truncated', { purpose: 'query' }) };
}
