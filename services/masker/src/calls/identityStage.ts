// identity.stage: a slice's lease registered before the core reads its inputs and the erasure's mark (a part 0), then the parts of those
// inputs the core hands over before the slice's call (packages/masker-wire, STEP_PART_BYTES), held in this process's memory for that
// lease alone until identity.step takes it, or identity.classes an operation's identities past what its call carries: a part or a call
// of a lease not held is refused step_parts_missing. A workspace holds one lease; another registered puts it down. Every lease's parts
// together no more than STAGED_MOST_BYTES, past which a part is refused masker_busy; none past STAGED_MS after its registration or its
// last part, a timer's. A person's erasure puts her project's lease down and aborts the slice in flight there, waiting for its end, so
// that nothing read before it is held after it; a masker started again holds no lease.

import { STEP_INPUTS_MOST_BYTES, STEP_LISTS } from '../../../../packages/masker-wire/src/index.ts';
import type { IdentityStepCall } from './identityStep.ts';
import { MalformedCall, refused } from './refusal.ts';

/** A part as the server's reader made it: its slice's lease, its place from 1 (0 the lease's registration), and some of each of the slice's lists. */
export type IdentityStageCall = Omit<IdentityStepCall, 'roots' | 'budgetMs' | 'generation' | 'staged'> & { readonly slice: string; readonly part: number };

/** How long a lease and its parts are held after its registration or its last part: past a call's deadline, its core gone or its slice let go. */
export const STAGED_MS = 60_000;

/** The most bytes of parts held, every slice's together: two slices of the most inputs a step reads. */
export const STAGED_MOST_BYTES = 2 * STEP_INPUTS_MOST_BYTES;

/** What a part holds, in units of a string's length: its texts and blobs, and a word for each item. */
function sizeOf(part: IdentityStageCall): number {
    let size = 0;
    for (const list of STEP_LISTS) size += 64 * part[list].length;
    for (const p of part.passages) size += p.text.length;
    for (const w of part.writes) for (const piece of w.dictionary) size += piece.length;
    for (const i of part.identities) size += i.value.length;
    for (const rows of [part.keys, part.judgments, part.proposals]) for (const r of rows) size += r.sealed.length;
    return size;
}

type Held = {
    readonly slice: string;
    /** The parts read into the slice's lists, from 1 in their order; those come ahead of their turn wait in `ahead`. */
    read: number;
    readonly ahead: Map<number, IdentityStageCall>;
    readonly lists: { [L in typeof STEP_LISTS[number]]: unknown[] };
    readonly keys: { readonly keys: Set<string>; readonly judgments: Set<string>; readonly proposals: Set<string> };
    size: number;
    at: number;
    timer: ReturnType<typeof setTimeout> | null;
};

/** A call taken: its lists whole, a signal a person's erasure aborts while it runs, and `done`, which tells its end. */
export type Taken = { readonly call: IdentityStepCall; readonly forgotten: AbortSignal; readonly done: () => void };

export type Staging = {
    /**
     * A part 0 registers its lease, putting down another of the workspace: 0. A part of the lease held is held, its items put after those
     * of the parts before it as it comes in turn, one held already taken as held: how many of its slice's parts are held; masker_busy where
     * it would pass the bound; a key of an archive a part before it holds a malformed call.
     */
    stage(part: IdentityStageCall): number;
    /** The call of the lease held, its parts' lists put before its own and put down, copying none; step_parts_missing where it is not held. */
    take(call: IdentityStepCall): Taken;
    /** An operation's identities its parts hold under its lease, put down; step_parts_missing where the lease or its parts are not held. */
    takeIdentities(workspace: string, staged: { readonly slice: string; readonly parts: number }): IdentityStepCall['identities'];
    /** A workspace's lease and parts put down and its slices in flight aborted, as a person's erasure forgets what the masker holds of its project: whether it held any. */
    forget(workspace: string): boolean;
    /** Once every slice of the workspace in flight when it is asked has told its end: what a person's erasure waits for before it answers. */
    ended(workspace: string): Promise<void>;
};

const ARCHIVES = ['keys', 'judgments', 'proposals'] as const;

export function createStaging(clock: () => number, mostBytes = STAGED_MOST_BYTES, heldMs = STAGED_MS): Staging {
    const held = new Map<string, Held>();
    // The slices in flight in each workspace, which a person's erasure aborts, and the erasures that wait for some of them to end.
    const flying = new Map<string, Set<AbortController>>();
    const awaited = new Map<string, Array<{ readonly slices: Set<AbortController>; readonly resolve: () => void }>>();
    let size = 0;
    const putDown = (workspace: string) => {
        const h = held.get(workspace);
        if (h === undefined) return;
        if (h.timer !== null) clearTimeout(h.timer);
        size -= h.size;
        held.delete(workspace);
    };
    const expired = (now: number) => {
        for (const [workspace, h] of held) if (now - h.at > heldMs) putDown(workspace);
    };
    /** The lease's time counted again from `now`: past heldMs with no part more, it is put down. */
    const armed = (workspace: string, h: Held, now: number) => {
        h.at = now;
        if (h.timer !== null) clearTimeout(h.timer);
        h.timer = setTimeout(() => { if (held.get(workspace) === h) putDown(workspace); }, heldMs);
        h.timer.unref();
    };
    // A part's items read into its slice's lists, each archive's key checked once there: the work a part brings, done as it comes, so that a
    // call takes its lists whole, whatever the parts its slice took.
    const readIn = (workspace: string, h: Held, part: IdentityStageCall) => {
        for (const list of ARCHIVES) {
            for (const row of part[list]) {
                if (h.keys[list].has(row.key)) { putDown(workspace); throw new MalformedCall(); }
                h.keys[list].add(row.key);
            }
        }
        for (const list of STEP_LISTS) for (const item of part[list] as readonly unknown[]) h.lists[list].push(item);
    };
    return Object.freeze({
        stage(part: IdentityStageCall): number {
            const now = clock();
            expired(now);
            if (part.part === 0) {
                // A registration delivered twice is held once; another lease of the workspace is put down with whatever it held.
                if (held.get(part.workspace)?.slice === part.slice) return 0;
                putDown(part.workspace);
                const h: Held = {
                    slice: part.slice, read: 0, ahead: new Map(), size: 0, at: now, timer: null,
                    lists: Object.fromEntries(STEP_LISTS.map((list) => [list, []])) as unknown as Held['lists'], keys: { keys: new Set(), judgments: new Set(), proposals: new Set() },
                };
                held.set(part.workspace, h);
                armed(part.workspace, h, now);
                return 0;
            }
            const h = held.get(part.workspace);
            if (h === undefined || h.slice !== part.slice) refused('step_parts_missing');
            // A part sent twice, as a channel may deliver it: held once.
            if (part.part <= h.read || h.ahead.has(part.part)) return h.read + h.ahead.size;
            const grows = sizeOf(part);
            if (size + grows > mostBytes) refused('masker_busy');
            h.size += grows;
            size += grows;
            armed(part.workspace, h, now);
            h.ahead.set(part.part, part);
            for (let next = h.ahead.get(h.read + 1); next !== undefined; next = h.ahead.get(h.read + 1)) {
                h.ahead.delete(h.read + 1);
                readIn(part.workspace, h, next);
                h.read += 1;
            }
            return h.read + h.ahead.size;
        },
        take(call: IdentityStepCall): Taken {
            expired(clock());
            const h = held.get(call.workspace);
            putDown(call.workspace);
            const staged = call.staged;
            if (staged === null || h === undefined || h.slice !== staged.slice || h.ahead.size > 0 || h.read !== staged.parts) refused('step_parts_missing');
            // A key of an archive once across the parts and the call too, as the reader holds it within one list.
            for (const list of ARCHIVES) {
                for (const row of call[list]) {
                    if (h.keys[list].has(row.key)) throw new MalformedCall();
                    h.keys[list].add(row.key);
                }
            }
            const lists = Object.fromEntries(STEP_LISTS.map((list) => [list, call[list].length === 0 ? h.lists[list] : [...h.lists[list], ...call[list]]]));
            const own = new AbortController();
            const mine = flying.get(call.workspace) ?? new Set<AbortController>();
            mine.add(own);
            flying.set(call.workspace, mine);
            const done = () => {
                mine.delete(own);
                if (mine.size === 0 && flying.get(call.workspace) === mine) flying.delete(call.workspace);
                const left = (awaited.get(call.workspace) ?? []).filter((w) => { w.slices.delete(own); if (w.slices.size > 0) return true; w.resolve(); return false; });
                if (left.length === 0) awaited.delete(call.workspace); else awaited.set(call.workspace, left);
            };
            return { call: { ...call, ...(lists as unknown as Pick<IdentityStepCall, typeof STEP_LISTS[number]>), staged: null }, forgotten: own.signal, done };
        },
        takeIdentities(workspace: string, staged: { readonly slice: string; readonly parts: number }): IdentityStepCall['identities'] {
            expired(clock());
            const h = held.get(workspace);
            putDown(workspace);
            if (h === undefined || h.slice !== staged.slice || h.ahead.size > 0 || h.read !== staged.parts) refused('step_parts_missing');
            return h.lists.identities as IdentityStepCall['identities'];
        },
        forget(workspace: string): boolean {
            const h = held.get(workspace);
            const mine = flying.get(workspace);
            putDown(workspace);
            for (const own of mine ?? []) own.abort();
            return h !== undefined || (mine?.size ?? 0) > 0;
        },
        ended(workspace: string): Promise<void> {
            const mine = flying.get(workspace);
            if (mine === undefined || mine.size === 0) return Promise.resolve();
            return new Promise<void>((resolve) => { awaited.set(workspace, [...(awaited.get(workspace) ?? []), { slices: new Set(mine), resolve }]); });
        },
    });
}
