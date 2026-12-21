// The spans of a reading, searched for those a stretch overlaps. Kept in a tree of the furthest end over each range of them by start, a
// search visits only the ranges that start before the stretch ends and reach past its start: the spans it overlaps and the ranges above
// them, whatever the spans' lengths -- a long span before many short ones never makes each search walk them all.

/** A span: its place in the text. */
type Placed = { readonly start: number; readonly end: number };

/** A search's work as the lessons read it, never a time: a step for each halving and each range visited. The product reads none of it. */
export type OverlapWork = { steps: number };

export class Overlapping<S extends Placed> {
    /** The spans by start. */
    readonly #spans: readonly S[];
    /** The leaves' count, a power of two: the tree's leaves are #reach's second half. */
    readonly #width: number;
    /** The furthest end in each node's range of spans; -1 where it holds none. */
    readonly #reach: Float64Array;

    /** Over spans sorted by start. */
    constructor(byStart: readonly S[]) {
        let width = 1;
        while (width < byStart.length) width *= 2;
        const reach = new Float64Array(2 * width).fill(-1);
        byStart.forEach((s, k) => {
            reach[width + k] = s.end;
        });
        for (let node = width - 1; node >= 1; node--) reach[node] = Math.max(reach[2 * node]!, reach[2 * node + 1]!);
        this.#spans = byStart;
        this.#width = width;
        this.#reach = reach;
    }

    /** The spans that overlap a stretch, by start. */
    of(stretch: Placed, work?: OverlapWork): S[] {
        const out: S[] = [];
        // The spans that start before the stretch ends, found by halves: no range past them is visited.
        let lo = 0;
        let hi = this.#spans.length;
        while (lo < hi) {
            if (work !== undefined) work.steps += 1;
            const mid = (lo + hi) >> 1;
            if (this.#spans[mid]!.start < stretch.end) lo = mid + 1;
            else hi = mid;
        }
        const before = lo;
        const visit = (node: number, first: number, width: number): void => {
            if (work !== undefined) work.steps += 1;
            if (first >= before || this.#reach[node]! <= stretch.start) return;
            if (width === 1) {
                out.push(this.#spans[first]!);
                return;
            }
            visit(2 * node, first, width / 2);
            visit(2 * node + 1, first + width / 2, width / 2);
        };
        if (before > 0) visit(1, 0, this.#width);
        return out;
    }
}
Object.freeze(Overlapping.prototype);
Object.freeze(Overlapping);
