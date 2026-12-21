// The identifiers a released reading holds by their characters, whatever separates their groups (pipeline/spans.ts, the scan of a released
// reading): one number written "40308669" and "4030 8669" is one identity, and a profile that releases the reading that holds the second
// leaves neither in clear. From each word of the reading the walk takes the next words while a separator alone stands between them, and
// abandons the walk at a prefix no masked identifier has, never going on to the longest one's length whatever the word: that would be
// n(n+1)/2 steps on a reading of n words beside an account of n digits. And no masked identifier past BODY_MOST letters and digits is
// walked for: the walk from a word is bounded by it whatever the words, so the walk is linear in the reading's words.

/** The most letters and digits of an identifier looked up by its characters: none the masker reads is as long (an IBAN is 34 at most). */
export const BODY_MOST = 64;

/** The separators an identifier's groups are written with: "4030 8669", "20-00-00", "12.34". */
const SEPARATORS = /^[\s\-./]*$/u;
const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{N}]/gu;

/** A stretch of the text a masked identifier stands at, and the index its source is given by. */
export type Stretch = { readonly start: number; readonly end: number; readonly source: number };

export class Bodies {
    readonly #bodies = new Map<string, number>();
    readonly #prefixes = new Set<string>();
    #longest = 0;

    /** The masked identifiers' characters, each with its source, the first given of each kept; one past BODY_MOST is not walked for. */
    constructor(bodies: Iterable<readonly [string, number]>) {
        for (const [body, source] of bodies) {
            if (body === '' || body.length > BODY_MOST || this.#bodies.has(body)) continue;
            this.#bodies.set(body, source);
            for (let k = 1; k <= body.length; k++) this.#prefixes.add(body.slice(0, k));
            this.#longest = Math.max(this.#longest, body.length);
        }
    }

    /**
     * In [from, to) of a text folded but for case and compatibility forms (pipeline/fold.ts): from each word, the longest stretch of it and the
     * words after it, a separator alone between two, whose letters and digits are a masked identifier's.
     */
    within(text: string, from: number, to: number): Stretch[] {
        const out: Stretch[] = [];
        if (this.#bodies.size === 0) return out;
        const words = [...text.slice(from, to).matchAll(WORD)].map((m) => ({ start: from + m.index, end: from + m.index + m[0].length, body: m[0].replace(NOT_LETTER_OR_DIGIT, '') }));
        for (let w = 0; w < words.length; w++) {
            let body = '';
            let longest: Stretch | undefined;
            for (let n = w; n < words.length; n++) {
                if (n > w && !SEPARATORS.test(text.slice(words[n - 1]!.end, words[n]!.start))) break;
                body += words[n]!.body;
                if (body.length > this.#longest || !this.#prefixes.has(body)) break;
                const source = this.#bodies.get(body);
                if (source !== undefined) longest = { start: words[w]!.start, end: words[n]!.end, source };
            }
            if (longest !== undefined) out.push(longest);
        }
        return out;
    }
}
Object.freeze(Bodies.prototype);
Object.freeze(Bodies);
