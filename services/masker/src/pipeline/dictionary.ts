// The whole occurrences of a dictionary of strings in a text, in one pass over it: an automaton of the strings (Aho and Corasick's), read
// over the text's code units, so that the cost is the text's length and the dictionary's, whatever the strings share. Looked up one by
// one -- by their first word, then by each length the strings of that word have -- strings that share a first word and differ in length
// would cost each occurrence of the word as many readings as there are lengths: the known rests of addresses "Flat A1", "Flat AA1" and
// on, and the values a released reading may hold.
//
// WHOLE: an occurrence starts where no word's character stands right before it and ends where none stands right after it. That is read
// by two marks written into the text and into each string, at every place a string may start and every place it may end, so that the
// automaton finds the whole occurrences alone and gives, at each place, the longest first: a string's own characters decide the marks
// inside it, as the text's do inside an occurrence. Which characters a word holds is the caller's to say, for a start and for an end.

/** The two marks, past every UTF-16 code unit: an occurrence may end here, an occurrence may start here. */
const MAY_END = 0x10000;
const MAY_START = 0x10001;
/** What a blocked unit of the text is read as: no string holds it, so no occurrence runs through it. */
const BLOCKED = 0x10002;
const SYMBOLS = 0x10003;

/** Which characters are a word's, for where an occurrence may start and where it may end. */
export type Edges = { readonly startsAfterNo: RegExp; readonly endsBeforeNo: RegExp };

/** For each code unit of a text, whether the character it is part of is one of `word`'s: one pass over the text. */
function wordUnits(text: string, word: RegExp): Uint8Array {
    const out = new Uint8Array(text.length);
    const runs = new RegExp(`${word.source}+`, 'gu');
    for (const m of text.matchAll(runs)) out.fill(1, m.index, m.index + m[0].length);
    return out;
}

/** A text read for the automaton: where an occurrence may start and where it may end. */
export type Marked = { readonly text: string; readonly startWord: Uint8Array; readonly endWord: Uint8Array };

export function marked(text: string, edges: Edges): Marked {
    return { text, startWord: wordUnits(text, edges.startsAfterNo), endWord: wordUnits(text, edges.endsBeforeNo) };
}

/** The symbols of a string as the automaton reads it: its units, and before each the marks its own characters make there. */
function symbolsOf(s: Marked): number[] {
    const out: number[] = [];
    for (let i = 0; i < s.text.length; i++) {
        if (i === 0) {
            if (s.endWord[0] === 0) out.push(MAY_END);
            out.push(MAY_START);
        } else {
            if (s.endWord[i] === 0) out.push(MAY_END);
            if (s.startWord[i - 1] === 0) out.push(MAY_START);
        }
        out.push(s.text.charCodeAt(i));
    }
    out.push(MAY_END);
    return out;
}

export class Dictionary {
    readonly #goto = new Map<number, number>();
    readonly #fail: number[] = [0];
    /** The longest string that ends at a node, or -1; and the next node down its failures where one ends. */
    readonly #out: number[] = [-1];
    readonly #next: number[] = [-1];
    readonly #lengths: number[];

    /** `strings` read with `edges`; each found by its index. An empty string, which would end everywhere, is refused. */
    constructor(strings: readonly string[], edges: Edges) {
        if (strings.some((s) => s === '')) throw new RangeError('an empty string is no occurrence');
        this.#lengths = strings.map((s) => s.length);
        const children: Array<Array<readonly [number, number]>> = [[]];
        strings.forEach((s, index) => {
            let node = 0;
            for (const symbol of symbolsOf(marked(s, edges))) {
                const key = node * SYMBOLS + symbol;
                let child = this.#goto.get(key);
                if (child === undefined) {
                    child = this.#fail.length;
                    this.#goto.set(key, child);
                    this.#fail.push(0);
                    this.#out.push(-1);
                    this.#next.push(-1);
                    children.push([]);
                    children[node]!.push([symbol, child]);
                }
                node = child;
            }
            const had = this.#out[node]!;
            if (had === -1 || this.#lengths[index]! > this.#lengths[had]!) this.#out[node] = index;
        });
        // Breadth first: each node's failure, the longest proper suffix of its path that is a path too, and the next node where a string ends.
        const queue: number[] = [];
        for (const [, child] of children[0]!) queue.push(child);
        for (let k = 0; k < queue.length; k++) {
            const node = queue[k]!;
            const failure = this.#fail[node]!;
            this.#next[node] = this.#out[failure]! !== -1 ? failure : this.#next[failure]!;
            for (const [symbol, child] of children[node]!) {
                let f = failure;
                let target = this.#goto.get(f * SYMBOLS + symbol);
                while (target === undefined && f !== 0) {
                    f = this.#fail[f]!;
                    target = this.#goto.get(f * SYMBOLS + symbol);
                }
                this.#fail[child] = target !== undefined && target !== child ? target : 0;
                queue.push(child);
            }
        }
    }

    /**
     * The whole occurrences in [from, to) of a marked text, by their end: at each end, the strings that end there, the longest first, until
     * `take` answers false. An occurrence starts at `from` or after and ends at `to` or before; whether it is whole is read on the whole text.
     * No occurrence holds a unit `blocked` marks.
     */
    find(text: Marked, from: number, to: number, take: (start: number, end: number, index: number) => boolean, blocked?: Uint8Array): void {
        let node = 0;
        const step = (symbol: number) => {
            let target = this.#goto.get(node * SYMBOLS + symbol);
            while (target === undefined && node !== 0) {
                node = this.#fail[node]!;
                target = this.#goto.get(node * SYMBOLS + symbol);
            }
            node = target ?? 0;
        };
        for (let p = from; p <= to; p++) {
            if (p === text.text.length || text.endWord[p] === 0) {
                step(MAY_END);
                for (let at = this.#out[node]! !== -1 ? node : this.#next[node]!; at !== -1; at = this.#next[at]!) {
                    const index = this.#out[at]!;
                    if (!take(p - this.#lengths[index]!, p, index)) break;
                }
            }
            if (p === to) break;
            if (p === 0 || text.startWord[p - 1] === 0) step(MAY_START);
            step(blocked !== undefined && blocked[p] === 1 ? BLOCKED : text.text.charCodeAt(p));
        }
    }
}
Object.freeze(Dictionary.prototype);
Object.freeze(Dictionary);
