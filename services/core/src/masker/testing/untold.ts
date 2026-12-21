// The masker of a deletions' runner, as a double. Its keeping answers each name asked a row of the width every kept canonical has, which opens
// nowhere: what a suite needs that purges a Space, its parts held by their operation and answered once, as the masker holds them (keptBy). Its
// forgetting is told of nothing in a lesson that deletes no end user, the one whose documents the runner tells it of: the lesson red if it is
// told, by an error of its own, since the runner takes a tell that fails for none.

import { KEPT_CANONICAL_BYTES, type ErasureIdentity, type ErasureKeepAnswer, type ErasureKeepPartRequest, type WireWrap } from '../../../../../packages/masker-wire/src/index.ts';
import type { KeepNames } from '../../repositories/erasureMaterial.ts';
import type { DeletionRunnerOptions } from '../../worker/deletionRunner.ts';
import { MaskerRefused } from '../channel.ts';

/** A row of a kept canonical's width, made of the id alone: the same for one name, whoever asks. */
export const keptRow = (id: string): string => Buffer.alloc(KEPT_CANONICAL_BYTES, id).toString('base64url');

/** What a keeping's operation was handed, as one call would carry it: its names and its roots, and every key and text its parts carried, each once, in their order. */
export type KeepAsked = {
    readonly workspace: string; readonly roots: readonly WireWrap[]; readonly identities: readonly ErasureIdentity[]; readonly keys: readonly string[];
    readonly texts: readonly string[];
};

/**
 * The masker's keeping as a double that decides once an operation's parts are all handed, as the masker does: `decide` given what they carried (KeepAsked); each part
 * held by its operation's id once, every part handed kept in `parts`; a part or a last call of an operation not held whole refused step_parts_missing, as the masker does.
 */
export function keptBy(decide: (asked: KeepAsked) => Promise<ErasureKeepAnswer> | ErasureKeepAnswer): KeepNames & { readonly parts: ErasureKeepPartRequest[] } {
    const books = new Map<string, { readonly registration: ErasureKeepPartRequest; readonly parts: Map<number, ErasureKeepPartRequest> }>();
    const parts: ErasureKeepPartRequest[] = [];
    return {
        parts,
        async part(request) {
            parts.push(request);
            if (request.part === 0) {
                if (!books.has(request.operation)) books.set(request.operation, { registration: request, parts: new Map() });
                return { held: 0 };
            }
            const book = books.get(request.operation);
            if (book === undefined) throw new MaskerRefused('step_parts_missing');
            book.parts.set(request.part, request);
            return { held: book.parts.size };
        },
        async kept(request) {
            const book = books.get(request.operation);
            books.delete(request.operation);
            if (book === undefined || book.parts.size !== request.parts) throw new MaskerRefused('step_parts_missing');
            const handed = [...book.parts.entries()].sort(([a], [b]) => a - b).map(([, part]) => part);
            const { workspace, roots, identities } = book.registration;
            return decide({ workspace, roots, identities, keys: [...new Set(handed.flatMap((part) => part.keys))], texts: [...new Set(handed.flatMap((part) => part.texts))] });
        },
    };
}

/** The keeping's decision that seals every name asked, each a row of its id (keptRow). */
export const everyKept = ({ identities }: KeepAsked): ErasureKeepAnswer => ({ identities: identities.map(({ id }) => ({ id, sealed: keptRow(id) })) });

export const KEEPS: KeepNames = keptBy(everyKept);

/** A call a lesson that retires no identity never makes: the lesson red if it is made, by an error of its own. */
const UNASKED = async (): Promise<never> => { throw new Error('TEST the masker is asked to retire no identity here'); };

export const UNTOLD: DeletionRunnerOptions['masker'] = {
    erasureKeepPart: (request) => KEEPS.part(request),
    erasureKeep: (request) => KEEPS.kept(request),
    erasureForget: async () => {
        queueMicrotask(() => { throw new Error('TEST the masker is told of no deletion here'); });
        return { sessions: 0 };
    },
    erasureHandles: UNASKED, identityClasses: UNASKED, identityStage: UNASKED, identityArchives: UNASKED,
};
