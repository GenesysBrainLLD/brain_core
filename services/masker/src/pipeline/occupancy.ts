// Which stretches of a text are taken, asked of every span a stage considers: the precedence's greedy pass (pipeline/readings.ts) and the
// propagation, where asking every span taken so far would cost the square of a text's spans. A span [s, e) overlaps a span taken exactly
// when s stands inside one, or one starts in [s, e): the first one read of an array written once per position a span takes, the second a
// count over a Fenwick tree of the starts, each read and each write the logarithm of the text's length. So a pass costs its spans, the
// positions they take and that logarithm, whatever order it takes them in, which the greedy's is not: by length, never by position. A span
// here is never empty (entities.ts, Span): an empty one overlaps nothing at its own edges, and this reads its start. The propagation asks
// whether every span taken that a stretch overlaps lies inside it, so that a name the model read whole elsewhere is carried over an
// occurrence where it read only a shorter name inside (pipeline/propagation.ts): none runs through either edge, a position it holds with
// the one before it, and none is the stretch, the longest from its start -- an array each, written only where asked (`edges`), as the
// precedence and the URLs' scan ask neither and every text would pay five bytes a unit for them.

import type { Span } from '../entities.ts';

const NO_EDGES = 'an occupancy built without its edges';

export class Occupancy {
    readonly #covered: Uint8Array;
    readonly #starts: Int32Array;
    /** A position a span holds with the one before it: a span runs through it. Only with `edges`. */
    readonly #through: Uint8Array | undefined;
    /** The farthest end of a span taken from each start. Only with `edges`. */
    readonly #longestFrom: Int32Array | undefined;

    /** Spans within [0, size); with `edges`, what runsThrough, longestFrom and holdsOnlyInside read. */
    constructor(size: number, options: { readonly edges?: boolean } = {}) {
        this.#covered = new Uint8Array(size + 1);
        this.#starts = new Int32Array(size + 2);
        if (options.edges === true) {
            this.#through = new Uint8Array(size + 1);
            this.#longestFrom = new Int32Array(size + 1);
        }
    }

    /** How many spans taken start before `at`. */
    #startsBefore(at: number): number {
        let count = 0;
        for (let i = at; i > 0; i -= i & -i) count += this.#starts[i]!;
        return count;
    }

    add(span: Span): void {
        this.#covered.fill(1, span.start, span.end);
        if (this.#through !== undefined && this.#longestFrom !== undefined) {
            this.#through.fill(1, span.start + 1, span.end);
            if (span.end > this.#longestFrom[span.start]!) this.#longestFrom[span.start] = span.end;
        }
        for (let i = span.start + 1; i < this.#starts.length; i += i & -i) this.#starts[i]! += 1;
    }

    /** Whether a span taken runs through this position: it holds the position and the one before it. */
    runsThrough(position: number): boolean {
        if (this.#through === undefined) throw new Error(NO_EDGES);
        return this.#through[position] === 1;
    }

    /** The farthest end of a span taken from this position, the position itself where none starts there. */
    longestFrom(position: number): number {
        if (this.#longestFrom === undefined) throw new Error(NO_EDGES);
        return Math.max(position, this.#longestFrom[position]!);
    }

    /** Whether every span taken that overlaps this one lies inside it, shorter: none runs through either of its edges, none is it. */
    holdsOnlyInside(span: Span): boolean {
        if (this.#through === undefined || this.#longestFrom === undefined) throw new Error(NO_EDGES);
        return this.#through[span.start] !== 1 && this.#through[span.end] !== 1 && this.#longestFrom[span.start] !== span.end;
    }

    /** Whether a span taken holds this position. */
    covers(position: number): boolean {
        return this.#covered[position] === 1;
    }

    overlaps(span: Span): boolean {
        return this.covers(span.start) || this.#startsBefore(span.end) > this.#startsBefore(span.start);
    }
}
Object.freeze(Occupancy.prototype);
Object.freeze(Occupancy);

/** The size an Occupancy needs for these spans. */
export function reachOf(spans: readonly Span[]): number {
    let reach = 0;
    for (const span of spans) if (span.end > reach) reach = span.end;
    return reach;
}
