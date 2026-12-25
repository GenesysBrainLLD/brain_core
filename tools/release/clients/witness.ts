// What a lesson starts, seen from outside it: preloaded into each suite's process (way.ts), this writes to the file SEEN_FILE names a line for
// each listener the process opens -- the modules it was opened by, where their links end, and the lesson it was opened in --, and one for the
// process itself, whose number its scratch databases carry (testing/cluster.ts). So a lesson that passed on a server is told from one that
// passed on none, or on a double's, whose listener a module of a testing/ folder opens. What a suite starts in a process of its own is not
// watched, and a server there is not seen. It keeps that process a while past its end, too, for the suites beside it (STAYS).

import diagnostics from 'node:diagnostics_channel';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The variable that names the file. Not of the product's prefix, which the lessons take out of what they start. */
export const SEEN_FILE = 'GENESYSBRAIN_RELEASE_SEEN';

/**
 * The variable that says how long a suite's process stays once it has ended, in milliseconds. The suites know whose a scratch database is by
 * its process (createScratchDatabase): one that read which there are before another dropped its own looks for that one's process a moment
 * after, and finds it gone. This tree's then read the cluster once more; 1.0.0's refuse it, and a release that is out cannot change. What a
 * suite starts makes none, and ends as it does by itself.
 */
export const STAYS = 'GENESYSBRAIN_RELEASE_STAYS';

/** A line of that file. */
export type Seen = {
    readonly pid: number;
    /** The process's program: a suite, where it is a suite's. */
    readonly program: string;
    /** In a line of a listener, the modules on the way to its opening, the nearest first: a library's are none. */
    readonly opened?: readonly string[];
    /** The lesson it was opened in, by its name and those above it; null outside any, as the suite loads or before and after all of it. */
    readonly lesson?: string | null;
};

const to = process.env[SEEN_FILE];

/** A line written to that file, where one is named. */
export function written(seen: Seen): void {
    if (to !== undefined && to !== '') appendFileSync(to, `${JSON.stringify(seen)}\n`);
}

/** The whole lines of such a file, none where it is not there: a process killed as it writes one, or a disk that is full, leaves a part of it. */
export function seenIn(file: string): readonly Seen[] {
    return (existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').flatMap((line) => {
        try { return [JSON.parse(line) as Seen]; } catch { return []; }
    });
}

/** Frames enough to pass the listener's own, Node's and a library's, up to a module of the repository. */
const FRAMES = 40;
/** What Node calls the whole of a suite, whose hooks run in no lesson. */
const WHOLE = '<root>';

/** The modules on the way here, the nearest first, those that wait for it among them: a server that is opened after a wait has its caller there. */
function callers(): readonly string[] {
    const { prepareStackTrace, stackTraceLimit } = Error;
    try {
        Error.stackTraceLimit = FRAMES;
        Error.prepareStackTrace = (_, sites) => sites.map((site) => site.getFileName() ?? '');
        return new Error().stack as unknown as readonly string[];
    } finally {
        Object.assign(Error, { prepareStackTrace, stackTraceLimit });
    }
}

if (to !== undefined && to !== '') {
    // The program this process runs, by its path as Node holds it; none, as under -e, is empty.
    const [, program = ''] = process.argv;
    const say = (seen: Omit<Seen, 'pid' | 'program'>): void => written({ pid: process.pid, program, ...seen });
    say({});
    if (/\.test\.ts$/.test(program)) process.on('exit', () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env[STAYS] ?? 0)); });
    diagnostics.subscribe('tracing:net.server.listen:asyncStart', () => {
        const opened = callers().flatMap((name) => (name.startsWith('file:') ? [fileURLToPath(name)] : [])).filter((file) => file !== import.meta.filename && !file.includes('/node_modules/'));
        // Asked here and not imported above: a program that is no suite never loads the test runner.
        const { getTestContext } = process.getBuiltinModule('node:test') as unknown as { readonly getTestContext?: () => { readonly fullName?: string } | undefined };
        const { fullName = WHOLE } = getTestContext?.() ?? {};
        say({ opened, lesson: fullName === WHOLE ? null : fullName });
    });
}
