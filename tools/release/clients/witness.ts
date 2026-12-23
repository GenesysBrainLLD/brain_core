// What a lesson starts, seen from outside it: preloaded into each suite's process (way.ts), this writes to the file SEEN_FILE names a line for
// each listener the process opens -- the module that opened it, where its links end, and the lesson it was opened in --, and one for the
// process itself, whose number its scratch databases carry (testing/cluster.ts). So a lesson that passed on a server is told from one that
// passed on none, or on a double's, whose listener a module of a testing/ folder opens. What a suite starts in a process of its own is not
// watched, and a server there is not seen.

import diagnostics from 'node:diagnostics_channel';
import { appendFileSync } from 'node:fs';
import { getCallSites } from 'node:util';

/** The variable that names the file. Not of the product's prefix, which the lessons take out of what they start. */
export const SEEN_FILE = 'GENESYSBRAIN_RELEASE_SEEN';

/** A line of that file. */
export type Seen = {
    readonly pid: number;
    /** The process's program: a suite, where it is a suite's. */
    readonly program: string;
    /** The module that opened a listener, in a line of one. */
    readonly opened?: string;
    /** The lesson it was opened in, by its name and those above it; null outside any. */
    readonly lesson?: string | null;
};

const to = process.env[SEEN_FILE];
/** Frames enough to pass the listener's own, Node's and a library's, up to a module of the repository. */
const FRAMES = 40;

if (to !== undefined && to !== '') {
    const say = (seen: Omit<Seen, 'pid' | 'program'>): void => appendFileSync(to, `${JSON.stringify({ pid: process.pid, program: process.argv[1] ?? '', ...seen })}\n`);
    say({});
    diagnostics.subscribe('tracing:net.server.listen:asyncStart', () => {
        const opened = getCallSites(FRAMES).map(({ scriptName }) => scriptName).find((name) => name.startsWith('file:') && name !== import.meta.url && !name.includes('/node_modules/'));
        // Asked here and not imported above: a program that is no suite never loads the test runner.
        const { getTestContext } = process.getBuiltinModule('node:test') as unknown as { readonly getTestContext?: () => { readonly fullName?: string } | undefined };
        const context = getTestContext?.();
        say({ opened: opened ?? '', lesson: context?.fullName ?? null });
    });
}
