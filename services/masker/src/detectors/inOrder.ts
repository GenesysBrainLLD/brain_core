// The spans a detector has kept, asked of every span it goes on to find. The amount and the address read a text in passes, each pass a
// regular expression whose matches come in the text's order; each match asked of every span kept would cost the square of a text's sums or
// addresses, where the patterns themselves cost their length. No bound stands on a text but the route's 10 MiB, and a call's detection
// holds the masker's one thread, where its deadline's timer cannot fire: one member's export would delay every other client. So what is
// kept stands in the text's order, its spans apart, split where the reading stands: a span starts at or after everything behind that place
// and can overlap, there, the last of them alone, and of those ahead the stretch that starts before its end. A pass moves the place forward
// once over what is kept, however many spans it finds, and a span that starts before the place opens another pass, which puts it back at
// the head: one pass costs what is kept and what it finds, whichever spans it finds first. A pass is what a pattern's matches are, so a
// detector's few patterns cost that few readings; were one ever to come back on itself, each time would cost a reading of what is kept and
// no span would be read wrong. A span is never empty (entities.ts, Span), as a pattern of a detector gives none: these rules read its ends.

import type { Span } from '../entities.ts';

export class SpansInOrder<S extends Span> {
    /** The kept spans that start at or before where the reading stands, by start. */
    #behind: S[] = [];
    /** The others, by start, from #next on. */
    #ahead: readonly S[] = [];
    #next = 0;

    /**
     * Keeps `span` where each kept span it overlaps lets it in, `yields` asked of each, and those spans go; else nothing
     * changes.
     */
    add(span: S, yields: (kept: S) => boolean): void {
        const last = this.#behind.at(-1);
        if (last !== undefined && span.start < last.start) {
            this.#ahead = this.inOrder();
            this.#behind = [];
            this.#next = 0;
        }
        while (this.#next < this.#ahead.length && this.#ahead[this.#next]!.start < span.start) this.#behind.push(this.#ahead[this.#next++]!);
        const before = this.#behind.at(-1);
        const overBefore = before !== undefined && span.start < before.end;
        if (overBefore && !yields(before)) return;
        let past = this.#next;
        for (; past < this.#ahead.length && this.#ahead[past]!.start < span.end; past++) {
            if (!yields(this.#ahead[past]!)) return;
        }
        if (overBefore) this.#behind.pop();
        this.#next = past;
        this.#behind.push(span);
    }

    /** What is kept, by start. */
    inOrder(): S[] {
        return [...this.#behind, ...this.#ahead.slice(this.#next)];
    }
}
Object.freeze(SpansInOrder.prototype);
Object.freeze(SpansInOrder);
