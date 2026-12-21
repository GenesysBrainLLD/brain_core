// The race of a lesson's work against a timer, which every suite and testing module of the tree runs through here
// (tools/tests/testing/within.test.ts holds them to it): what the work came to within a bound, or the value the lesson names for
// its not having come. The timer is cleared whichever comes first, for one left armed once its lesson is over holds its file's
// process, and its shard's time, until it fires.

/** What `work` came to within `ms` milliseconds, else `late`: its timer cleared whichever came first, and a rejection of `work` its own. */
export async function within<T, const L>(work: Promise<T>, ms: number, late: L): Promise<T | L> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([work, new Promise<L>((resolve) => { timer = setTimeout(() => resolve(late), ms); })]);
    } finally {
        clearTimeout(timer);
    }
}
