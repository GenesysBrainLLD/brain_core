// The corpus's own pseudo-random generator: xoshiro128** (Blackman and Vigna), seeded from the SHA-256 of a string.
//
// The corpus is the yardstick the masker is measured with, so the same seed must give the same bytes on every machine
// and every Node: Math.random has no seed and differs between runs, so it is never used here. One generator per
// document, seeded by the corpus's seed, the document's kind and its index (generate.ts), so that a document depends on
// those three alone, and a template changed in one kind moves no document of another.

import { createHash } from 'node:crypto';

/** A seeded stream of 32-bit words, and the draws the generator makes from it. */
export class Prng {
    #s0: number;
    #s1: number;
    #s2: number;
    #s3: number;

    /** From a seed, the first 16 bytes of SHA-256("gb-corpus/1", NUL, seed) as four big-endian words; or from those four words. */
    constructor(seed: string | readonly [number, number, number, number]) {
        if (typeof seed === 'string') {
            const digest = createHash('sha256').update(`gb-corpus/1\u0000${seed}`, 'utf8').digest();
            seed = [digest.readUInt32BE(0), digest.readUInt32BE(4), digest.readUInt32BE(8), digest.readUInt32BE(12)];
        }
        [this.#s0, this.#s1, this.#s2, this.#s3] = seed.map((w) => w >>> 0);
        // xoshiro's one forbidden state; a SHA-256 prefix of 128 zero bits is not a case anyone will meet, but it is cheap to refuse.
        if ((this.#s0 | this.#s1 | this.#s2 | this.#s3) === 0) throw new Error('prng: the all-zero state');
    }

    /** The next word, an unsigned 32-bit integer. */
    next(): number {
        const result = Math.imul(rotl(Math.imul(this.#s1, 5), 7), 9) >>> 0;
        const t = (this.#s1 << 9) >>> 0;
        this.#s2 = (this.#s2 ^ this.#s0) >>> 0;
        this.#s3 = (this.#s3 ^ this.#s1) >>> 0;
        this.#s1 = (this.#s1 ^ this.#s2) >>> 0;
        this.#s0 = (this.#s0 ^ this.#s3) >>> 0;
        this.#s2 = (this.#s2 ^ t) >>> 0;
        this.#s3 = rotl(this.#s3, 11);
        return result;
    }

    /** An integer in [0, n), unbiased: the words past the largest multiple of n are drawn again. */
    int(n: number): number {
        if (!Number.isInteger(n) || n < 1 || n > 2 ** 32) throw new RangeError(`prng: no integer below ${n}`);
        const limit = 2 ** 32 - (2 ** 32 % n);
        for (;;) {
            const word = this.next();
            if (word < limit) return word % n;
        }
    }

    /** An integer in [min, max], both included. */
    between(min: number, max: number): number {
        return min + this.int(max - min + 1);
    }

    /** True with probability p, in steps of 2^-32. */
    chance(p: number): boolean {
        return this.next() < p * 2 ** 32;
    }

    pick<T>(items: readonly T[]): T {
        if (items.length === 0) throw new RangeError('prng: a pick from nothing');
        return items[this.int(items.length)];
    }

    /** One item, drawn with the weight beside it. */
    weighted<T>(items: readonly (readonly [T, number])[]): T {
        const total = items.reduce((sum, [, w]) => sum + w, 0);
        let point = this.int(total);
        for (const [item, w] of items) {
            if (point < w) return item;
            point -= w;
        }
        throw new RangeError('prng: weights that sum to nothing');
    }

    /** A copy of `items` in a random order (Fisher and Yates). */
    shuffle<T>(items: readonly T[]): T[] {
        const out = [...items];
        for (let i = out.length - 1; i > 0; i--) {
            const j = this.int(i + 1);
            [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
    }

    /** `count` distinct items, in a random order. */
    sample<T>(items: readonly T[], count: number): T[] {
        if (count > items.length) throw new RangeError(`prng: ${count} distinct items from ${items.length}`);
        return this.shuffle(items).slice(0, count);
    }

    /** A string of `length` decimal digits. */
    digits(length: number): string {
        let out = '';
        for (let i = 0; i < length; i++) out += String(this.int(10));
        return out;
    }
}

function rotl(x: number, k: number): number {
    return ((x << k) | (x >>> (32 - k))) >>> 0;
}
