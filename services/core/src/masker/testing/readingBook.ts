// The masker's reading of the other names as a double (erasure.others, then erasure.rewrite staged): what each part of an operation finds held
// by its id, as the masker's book holds it (services/masker/src/calls/erasureBook.ts), and handed to the rewrite that takes it; a part, or a
// rewrite, of an operation not held whole refused step_parts_missing, as the masker refuses it. What a suite's erasure doubles rewrite beside.

import type { ErasureOthersRequest, ErasurePartAnswer, ErasureRewriteRequest, TextInPlace } from '../../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused } from '../channel.ts';

/** A reading's book: its texts, and for each the keys its parts found a stretch of it reads. */
type Book = { readonly texts: readonly TextInPlace[]; readonly found: Array<Set<string>>; readonly parts: Set<number> };

/**
 * The reading's double, `read` saying which of a part's keys a stretch of a text reads, none unless given: `others` serves erasure.others, `rewriting` what a rewrite
 * reads -- the texts it was given and their others, or an operation's book, taken.
 */
export function readingBook(read: (place: TextInPlace, among: ReadonlySet<string>) => readonly string[] = () => []) {
    const books = new Map<string, Book>();
    return {
        async others(request: ErasureOthersRequest): Promise<ErasurePartAnswer> {
            if (request.part === 0) {
                if (!books.has(request.operation)) books.set(request.operation, { texts: request.texts, found: request.texts.map(() => new Set<string>()), parts: new Set() });
                return { held: 0 };
            }
            const book = books.get(request.operation);
            if (book === undefined) throw new MaskerRefused('step_parts_missing');
            const among = new Set(request.keys);
            book.texts.forEach((place, i) => { for (const key of read(place, among)) book.found[i]!.add(key); });
            book.parts.add(request.part);
            return { held: book.parts.size };
        },
        rewriting(request: ErasureRewriteRequest): { readonly texts: readonly TextInPlace[]; readonly others: (at: number) => ReadonlySet<string> } {
            if (request.staged === null) return { texts: request.texts, others: () => new Set(request.others) };
            const book = books.get(request.staged.operation);
            books.delete(request.staged.operation);
            if (book === undefined || book.parts.size !== request.staged.parts) throw new MaskerRefused('step_parts_missing');
            return { texts: book.texts, others: (at) => book.found[at]! };
        },
    };
}
