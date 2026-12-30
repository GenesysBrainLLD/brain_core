// The next line of a stdin, for what runs until its stdin ends: a shell, the local MCP server. Whoever holds the other end open may write
// nothing and close nothing, so a signal is waited for beside the line, and ends the wait.

/** The end of a run by its signal, as what a read is raced against: null once `signal` aborts, at once where it has. */
export const interruption = (signal: AbortSignal): Promise<null> => new Promise((resolve) => {
    if (signal.aborted) resolve(null);
    signal.addEventListener('abort', () => resolve(null), { once: true });
});

/** The next of `lines`, or null where the run is interrupted first: a read so overtaken ends with the process (gb.ts), its outcome no one's. */
export function nextLine<T>(lines: AsyncIterator<T>, interrupted: Promise<null>): Promise<IteratorResult<T> | null> {
    const next = lines.next();
    next.catch(() => undefined);
    return Promise.race([next, interrupted]);
}
