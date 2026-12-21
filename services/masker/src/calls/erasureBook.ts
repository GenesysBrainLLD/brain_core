// The books of a person's erasure's operations -- a keeping's (erasure.keep) and a reading's of the other names (erasure.others) --: what each
// part of an operation found, held in this process's memory under the operation's id, which the core mints, until its last call takes it, so that
// the masker answers once and the core learns no part, and no text, that held what it found. A workspace holds as many operations as its core
// sends at once; a part is held once, one sent twice counted once; the last call of an operation not held whole, or put down, is refused
// step_parts_missing, and the core begins it again under another id. Every book together no more than BOOKS_MOST_BYTES, past which a part is
// refused masker_busy; none past HELD_MS after its registration or its last part, a timer's. A person's erasure puts her project's books down
// with its sessions; a masker started again holds none.

import { STAGED_MOST_BYTES, STAGED_MS } from './identityStage.ts';
import { refused } from './refusal.ts';

/** The bytes every book holds together at the most: the identity step's staging's, the same memory's bound for what a core hands in parts. */
export const BOOKS_MOST_BYTES = STAGED_MOST_BYTES;

/** How long a book is held after its registration or its last part: the staging's, past a call's deadline, its core gone or its operation let go. */
export const HELD_MS = STAGED_MS;

/** What an operation's book is of: a keeping's names, or a reading's texts. */
export type BookKind = 'keep' | 'others';

type Held = {
    readonly kind: BookKind;
    readonly book: unknown;
    /** The parts from 1 held, each once. */
    readonly parts: Set<number>;
    size: number;
    at: number;
    timer: ReturnType<typeof setTimeout> | null;
};

export type Books = {
    /** An operation registered with its book of `size` bytes: one of its id held already, a registration sent twice, held once. */
    open(workspace: string, operation: string, kind: BookKind, book: unknown, size: number): void;
    /**
     * The book of an operation held for its part `part` from 1 to be read into, `size` bytes more: null where that part is held already; step_parts_missing
     * where the operation is not held, of this kind; masker_busy where the part would pass the bound. The part is held once read (`read`), never before.
     */
    part<T>(workspace: string, operation: string, kind: BookKind, part: number, size: number): T | null;
    /** The part `part` of an operation read into its book, held: how many of its parts it holds; none where the operation is put down meanwhile. */
    read(workspace: string, operation: string, part: number): number;
    /** The book an operation's last call takes, put down: step_parts_missing where it is not held of this kind, or holds not every part from 1 to `parts`, and no other. */
    take<T>(workspace: string, operation: string, kind: BookKind, parts: number): T;
    /** Every book of the workspace put down, as a person's erasure forgets what the masker holds of its project: how many. */
    forget(workspace: string): number;
};

export function createBooks(clock: () => number, mostBytes = BOOKS_MOST_BYTES, heldMs = HELD_MS): Books {
    // By workspace, then by operation: a forgetting reaches a workspace's books at once.
    const held = new Map<string, Map<string, Held>>();
    let size = 0;
    const putDown = (workspace: string, operation: string) => {
        const ofWorkspace = held.get(workspace);
        const h = ofWorkspace?.get(operation);
        if (ofWorkspace === undefined || h === undefined) return;
        if (h.timer !== null) clearTimeout(h.timer);
        size -= h.size;
        ofWorkspace.delete(operation);
        if (ofWorkspace.size === 0) held.delete(workspace);
    };
    const expired = (now: number) => {
        for (const [workspace, ofWorkspace] of held) for (const [operation, h] of ofWorkspace) if (now - h.at > heldMs) putDown(workspace, operation);
    };
    /** The book's time counted again from `now`: past heldMs with no part more, it is put down. */
    const armed = (workspace: string, operation: string, h: Held, now: number) => {
        h.at = now;
        if (h.timer !== null) clearTimeout(h.timer);
        h.timer = setTimeout(() => { if (held.get(workspace)?.get(operation) === h) putDown(workspace, operation); }, heldMs);
        h.timer.unref();
    };
    const grown = (h: Held, more: number) => {
        if (size + more > mostBytes) refused('masker_busy');
        h.size += more;
        size += more;
    };
    const found = (workspace: string, operation: string, kind: BookKind): Held => {
        const h = held.get(workspace)?.get(operation);
        if (h === undefined || h.kind !== kind) return refused('step_parts_missing');
        return h;
    };
    return Object.freeze({
        open(workspace: string, operation: string, kind: BookKind, book: unknown, bytes: number): void {
            const now = clock();
            expired(now);
            if (held.get(workspace)?.has(operation) === true) return;
            const h: Held = { kind, book, parts: new Set(), size: 0, at: now, timer: null };
            grown(h, bytes);
            held.set(workspace, (held.get(workspace) ?? new Map<string, Held>()).set(operation, h));
            armed(workspace, operation, h, now);
        },
        part<T>(workspace: string, operation: string, kind: BookKind, part: number, bytes: number): T | null {
            const now = clock();
            expired(now);
            const h = found(workspace, operation, kind);
            if (h.parts.has(part)) return null;
            grown(h, bytes);
            armed(workspace, operation, h, now);
            return h.book as T;
        },
        read(workspace: string, operation: string, part: number): number {
            const h = held.get(workspace)?.get(operation);
            h?.parts.add(part);
            return h?.parts.size ?? 0;
        },
        take<T>(workspace: string, operation: string, kind: BookKind, parts: number): T {
            expired(clock());
            const h = held.get(workspace)?.get(operation);
            putDown(workspace, operation);
            if (h === undefined || h.kind !== kind || h.parts.size !== parts || [...h.parts].some((part) => part > parts)) refused('step_parts_missing');
            return h.book as T;
        },
        forget(workspace: string): number {
            const ofWorkspace = held.get(workspace);
            const n = ofWorkspace?.size ?? 0;
            for (const operation of [...ofWorkspace?.keys() ?? []]) putDown(workspace, operation);
            return n;
        },
    });
}
