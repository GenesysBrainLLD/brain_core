// The non-interference instrument of the computation: two worlds whose writes hold the same tags
// with different values take the same calls -- a list, or one chosen at each step from the last reply's bytes by a seeded requester --,
// and every reply's bytes are compared. A requester that reads the bytes makes its next call depend on them, so that a reply that differs
// once makes the two sequences part from there on.

import { createHash } from 'node:crypto';

/** The tool as a requester calls it: a call in, a reply out, or a throw. */
export type Tool = (call: unknown) => Promise<unknown>;

/** A seeded generator of 32 bits (mulberry32): the same seed, the same draws, in [0, 1). */
export function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A reply's bytes as a requester reads them: its JSON text, or what was thrown, by its name alone. */
export async function replyBytes(tool: Tool, call: unknown): Promise<string> {
    try {
        return JSON.stringify(await tool(call));
    } catch (error) {
        return `thrown ${error instanceof Error ? error.name : typeof error}`;
    }
}

/** The bytes of the replies to each call, in order. */
export async function repliesOf(tool: Tool, calls: readonly unknown[]): Promise<string[]> {
    const replies: string[] = [];
    for (const call of calls) replies.push(await replyBytes(tool, call));
    return replies;
}

/** The handles the replies so far gave, each once, in the order they came: what a requester may name in its next call. */
function handlesIn(replies: readonly string[]): string[] {
    const handles = new Set<string>();
    for (const bytes of replies) {
        try {
            const reply = JSON.parse(bytes) as { result?: unknown };
            if (typeof reply.result === 'string') handles.add(reply.result);
        } catch {
            // A throw's bytes name no handle.
        }
    }
    return [...handles];
}

/**
 * A requester that chooses each call from the last reply's bytes: its generator seeded anew at each step with a digest of the seed, the
 * step and those bytes, the call drawn from `menu`, which may name the handles the replies so far gave. The calls and the replies' bytes.
 */
export async function chosenReplies(tool: Tool, menu: (draw: () => number, handles: readonly string[]) => unknown, steps: number, seed: number) {
    const calls: unknown[] = [];
    const replies: string[] = [];
    for (let step = 0; step < steps; step++) {
        const digest = createHash('sha256').update(`${seed}\u0000${step}\u0000${replies.at(-1) ?? ''}`).digest();
        const call = menu(seeded(digest.readUInt32BE(0)), handlesIn(replies));
        calls.push(call);
        replies.push(await replyBytes(tool, call));
    }
    return { calls, replies };
}

/** The first place two lists of replies differ, or -1. */
export function firstDifference(a: readonly string[], b: readonly string[]): number {
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return i;
    return -1;
}
