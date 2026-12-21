// When the final proof's corpus is in: each document's stages ended at its newest version, as the worker's lines say them. A document sent
// whole is admitted a page at a time, each page a version whose stages run on what it holds, so a version before the last can end its
// stages while the last's pages are still read: the newest version's own end is what says the document is whole in the store.

/** The worker's attempts as its lines say them, each a document's version, a stage and how it ended. */
export function attemptsIn(lines: readonly string[]): Array<{ readonly documentId: string; readonly version: number; readonly stage: number; readonly state: string }> {
    return lines.filter((line) => line.startsWith('worker ') && line.includes('"message":"job_attempt_ended"'))
        .map((line) => JSON.parse(line.slice('worker '.length)) as { documentId: string; version: number; stage: number; state: string });
}

/** How an attempt ends a stage for good where it does not succeed: no attempt follows it. */
const FINAL = new Set(['refused', 'failed', 'abandoned']);

/**
 * The documents whose newest version (`newest`, by document) ended its stages -- its third succeeded, or a stage of it ended for good --,
 * each with how; and those still to end.
 */
export function stagesEnded(lines: readonly string[], newest: ReadonlyMap<string, number>): { readonly ended: ReadonlyMap<string, string>; readonly left: readonly string[] } {
    const ended = new Map<string, string>();
    for (const a of attemptsIn(lines)) {
        if (newest.get(a.documentId) !== a.version) continue;
        if (a.stage === 3 && a.state === 'succeeded') ended.set(a.documentId, 'succeeded');
        else if (FINAL.has(a.state)) ended.set(a.documentId, `${a.state} at stage ${a.stage}`);
    }
    return { ended, left: [...newest.keys()].filter((id) => !ended.has(id)) };
}
