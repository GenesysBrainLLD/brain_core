// TEST MATERIAL ONLY. Preloaded by the lesson of the product's daily notice (tools/product/up.ends.test.ts) into the processes of a run: in its
// keeper, which says it, an hour of a timer that waits one passes in a millisecond, on that process's own clock too. Any other timer waits as
// long as it is told, and any other process has its own time.

import { basename } from 'node:path';

const HOUR_MS = 3_600_000;

if (basename(process.argv[1] ?? '') === 'keeper.ts') {
    const { setInterval: every } = globalThis;
    const { now } = Date;
    let passed = 0;
    Date.now = () => now() + passed;
    globalThis.setInterval = ((done: (...given: unknown[]) => void, ms?: number, ...given: unknown[]) => (ms === HOUR_MS
        ? every(() => { passed += HOUR_MS; done(...given); }, 1) : every(done, ms, ...given))) as typeof setInterval;
}
