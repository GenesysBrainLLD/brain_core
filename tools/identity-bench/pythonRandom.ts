// Python's random.Random for an integer seed, its random() and its choices(): the paired intervals are drawn by Python's generator,
// so that an interval computed here and one computed there from the same projects are the same numbers. MT19937, seeded as
// init_by_array seeds it from the seed's one 32-bit word; random() is the 53-bit float of two outputs.

const N = 624;
const M = 397;

/** Python's `random.Random(seed)` for a seed from 0 below 2^32: the same stream of `random()` and of `choices()`. */
export class PythonRandom {
    private readonly mt = new Uint32Array(N);
    private index = N;

    constructor(seed: number) {
        if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 32) throw new RangeError('the seed is an integer from 0 below 2^32');
        this.seedBy([seed >>> 0]);
    }

    private seedBy(key: readonly number[]): void {
        const mt = this.mt;
        mt[0] = 19650218;
        for (let i = 1; i < N; i++) {
            const prev = mt[i - 1]!;
            mt[i] = (Math.imul(1812433253, prev ^ (prev >>> 30)) + i) >>> 0;
        }
        let i = 1;
        let j = 0;
        for (let k = Math.max(N, key.length); k > 0; k--) {
            const prev = mt[i - 1]!;
            mt[i] = (((mt[i]! ^ Math.imul(prev ^ (prev >>> 30), 1664525)) >>> 0) + key[j]! + j) >>> 0;
            i++;
            j++;
            if (i >= N) { mt[0] = mt[N - 1]!; i = 1; }
            if (j >= key.length) j = 0;
        }
        for (let k = N - 1; k > 0; k--) {
            const prev = mt[i - 1]!;
            mt[i] = (((mt[i]! ^ Math.imul(prev ^ (prev >>> 30), 1566083941)) >>> 0) - i) >>> 0;
            i++;
            if (i >= N) { mt[0] = mt[N - 1]!; i = 1; }
        }
        mt[0] = 0x80000000;
        this.index = N;
    }

    private next32(): number {
        const mt = this.mt;
        if (this.index >= N) {
            for (let k = 0; k < N; k++) {
                const y = (mt[k]! & 0x80000000) | (mt[(k + 1) % N]! & 0x7fffffff);
                mt[k] = (mt[(k + M) % N]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0)) >>> 0;
            }
            this.index = 0;
        }
        let y = mt[this.index++]!;
        y ^= y >>> 11;
        y = (y ^ ((y << 7) & 0x9d2c5680)) >>> 0;
        y = (y ^ ((y << 15) & 0xefc60000)) >>> 0;
        y ^= y >>> 18;
        return y >>> 0;
    }

    /** A float in [0, 1): 27 and 26 bits of two outputs, as Python's random() makes it. */
    random(): number {
        const a = this.next32() >>> 5;
        const b = this.next32() >>> 6;
        return (a * 67108864 + b) * (1 / 9007199254740992);
    }

    /** `k` items drawn with replacement, each `population[floor(random() * n)]`, as Python's choices() draws them without weights. */
    choices<T>(population: readonly T[], k: number): T[] {
        const n = population.length;
        const out: T[] = [];
        for (let i = 0; i < k; i++) out.push(population[Math.floor(this.random() * n)]!);
        return out;
    }
}
