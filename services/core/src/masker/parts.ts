// A call's lists cut into parts the masker reads each in a short stretch of its event loop (packages/masker-wire, STEP_PART_BYTES): the
// items of each list in their order, list after list, a part closed before the item that would take it past its bound, so that the parts'
// lists put end to end are the call's. The identity step's slice, an erasure's archives and an operation's identities send their lists so
// -- the step on no request's path, the archives an erasure's step, the identities an administrator's operation --: a project's inputs are
// then bounded by what the masker holds, not by one call.

/** Each list's items as JSON, its bytes in UTF-8 and the comma after it. */
const bytesOf = (item: unknown): number => Buffer.byteLength(JSON.stringify(item), 'utf8') + 1;

/**
 * The lists cut into parts of at most `bound` bytes each, `beside` of them a part's other members; an item past it alone in a part of its
 * own. Null where one item and `beside` pass `most`, what one call carries: no part could carry it.
 */
export function partsOf<L extends Record<string, readonly unknown[]>>(lists: L, bound: number, beside: number, most: number): Array<{ [K in keyof L]: Array<L[K][number]> }> | null {
    const names = Object.keys(lists) as Array<keyof L & string>;
    const empty = () => Object.fromEntries(names.map((name) => [name, []])) as unknown as { [K in keyof L]: Array<L[K][number]> };
    const parts: Array<{ [K in keyof L]: Array<L[K][number]> }> = [];
    let part = empty();
    let size = beside;
    let held = 0;
    for (const name of names) {
        for (const item of lists[name]!) {
            const bytes = bytesOf(item);
            if (beside + bytes > most) return null;
            if (held > 0 && size + bytes > bound) {
                parts.push(part);
                [part, size, held] = [empty(), beside, 0];
            }
            part[name].push(item);
            [size, held] = [size + bytes, held + 1];
        }
    }
    if (held > 0 || parts.length === 0) parts.push(part);
    return parts;
}
