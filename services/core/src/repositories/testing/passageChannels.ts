// Each channel of the search's one statement read alone, for the lessons that hold a channel's rows apart from the fusion
// (passageSearch.test.ts): the statement's own common table expressions (passageSearch.ts, channels), ranked as it ranks them.

import { and } from 'drizzle-orm';
import type { Executor } from '../../../../../packages/db/src/index.ts';
import { channels, type PassageSearch } from '../passageSearch.ts';

/** The lexical channel's K rows as the statement ranks them, each with its BM25 score (lower is better). */
export async function lexicalChannel(db: Executor, search: PassageSearch) {
    const { expansionCtes, held, lexical } = channels(db, search);
    return db.with(...expansionCtes, lexical).select({ documentId: lexical.documentId, ordinal: lexical.ordinal, value: lexical.value, r: lexical.r }).from(lexical)
        .where(and(...held)).orderBy(lexical.r);
}

/** The vector channel's K rows as the statement ranks them, each with its cosine distance. */
export async function vectorChannel(db: Executor, search: PassageSearch) {
    const { vectorCtes, dense } = channels(db, search);
    return db.with(...vectorCtes, dense).select({ documentId: dense.documentId, ordinal: dense.ordinal, value: dense.value, r: dense.r }).from(dense).orderBy(dense.r);
}
