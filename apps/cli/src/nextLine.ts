// The next line of a stdin, for what runs until its stdin ends: a shell, the local MCP server. Whoever holds the other end open may write
// nothing and close nothing, so a signal is waited for beside the line, and ends the wait.

/** The end of a run by its signal: null once `signal` aborts, at once where it has. */
export const interruption = (signal: AbortSignal): Promise<null> => new Promise((resolve) => {
    if (signal.aborted) resolve(null);
    signal.addEventListener('abort', () => resolve(null), { once: true });
});

/**
 * The next of `lines`, or null where the run is interrupted first: a read so overtaken ends with the process (gb.ts), its outcome no one's. The
 * signal is listened to for this line alone: a wait that outlived it, one for the whole run, would keep every line that a server was ever sent.
 */
export function nextLine<T>(lines: AsyncIterator<T>, signal: AbortSignal): Promise<IteratorResult<T> | null> {
    return new Promise((resolve, reject) => {
        const interrupted = () => resolve(null);
        if (signal.aborted) interrupted();
        signal.addEventListener('abort', interrupted, { once: true });
        void lines.next().then(resolve, reject).finally(() => signal.removeEventListener('abort', interrupted));
    });
}
