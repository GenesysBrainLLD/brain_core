// The processes the run starts -- the CLI, the Python door, the local MCP, the operator's reader of the audits --, each with an end: one that
// does not start, or that has not answered in its time, is a failure said by what it is for, never by its command line, and is stopped, so
// that neither a step nor the clean-up nor the report waits on it. What one says on its stderr is kept for its own end alone, and cut.

import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';

/** How long a process asked to stop is given before it is killed, and its streams before they are let go. */
const GRACE_MS = 2_000;
/** What is kept of a stderr: its last words, where a program says why it ended. */
const KEPT = 2_000;

export class ChildFailed extends Error {}

/** How a child ended: its exit status, or the signal that ended it; or the system's code of why it did not start. */
type End = { readonly code: number | null; readonly signal: string | null; readonly unstarted: string | null };

/** A child's end: its exit, its streams read to their own, or let go past the grace where a process of its own still holds them. */
function ended(child: ChildProcess): Promise<End> {
    return new Promise((resolve) => {
        child.once('error', (e: NodeJS.ErrnoException) => resolve({ code: null, signal: null, unstarted: String(e.code) }));
        child.once('close', (code, signal) => resolve({ code, signal, unstarted: null }));
        child.once('exit', () => { setTimeout(() => child.stdio.forEach((stream) => stream?.destroy()), GRACE_MS).unref(); });
    });
}

/** A child stopped: asked to, then killed past the grace, and its end waited for. One that ended is left as it is. */
async function stopped(child: ChildProcess, end: Promise<End>): Promise<void> {
    child.kill('SIGTERM');
    setTimeout(() => child.kill('SIGKILL'), GRACE_MS).unref();
    await end;
}

export type ChildOptions = { readonly env: Readonly<NodeJS.ProcessEnv>; readonly cwd?: string };

/** A child and its end, listened for before anything else is done with it: one the system had no descriptor left for has no stream at all. */
function started(command: string, args: readonly string[], { cwd, env }: ChildOptions): { readonly child: ChildProcess; readonly end: Promise<End> } {
    const child: ChildProcess = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    const end = ended(child);
    // One that ends with its input unread says so by its own end.
    child.stdin?.on('error', () => {});
    return { child, end };
}

/** How long a child is waited for, and a signal that ends the wait sooner. */
export type Wait = { readonly ms: number; readonly signal?: AbortSignal };
export type Ran = { readonly status: number; readonly stdout: string; readonly stderr: string };

/** What comes first, `end` or the end of its wait: null for the one, why it is waited for no more for the other. */
async function lateOf(wait: Wait, end: Promise<unknown>): Promise<string | null> {
    const came = new AbortController();
    const over = sleep(wait.ms, `within ${wait.ms} ms`, { signal: AbortSignal.any([came.signal, ...(wait.signal === undefined ? [] : [wait.signal])]) });
    try {
        return await Promise.race([end.then(() => null), over.catch(() => 'before the run was stopped')]);
    } finally {
        came.abort();
    }
}

/** A process run to its end within its wait: its exit status, 128 where a signal ended it, and what it wrote. `what` names it in a failure. */
export async function ran(what: string, command: string, args: readonly string[], options: ChildOptions & Wait & { readonly stdin?: string }): Promise<Ran> {
    const { child, end } = started(command, args, options);
    const written = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr'] as const) child[stream]?.setEncoding('utf8').on('data', (chunk: string) => { written[stream] += chunk; });
    child.stdin?.end(options.stdin);
    const late = await lateOf(options, end);
    if (late !== null) {
        await stopped(child, end);
        throw new ChildFailed(`${what} did not end ${late}`);
    }
    const { code, unstarted } = await end;
    if (unstarted !== null) throw new ChildFailed(`${what} did not start: ${unstarted}`);
    return { ...written, status: code ?? 128 };
}

/** A process that answers a line with a line, in the order asked: each answer within its time, or the process stopped and every line after it refused. */
export class Exchange {
    readonly #what: string;
    readonly #child: ChildProcess;
    readonly #end: Promise<End>;
    readonly #waiting: Array<{ readonly answer: (line: string) => void; readonly fail: (e: Error) => void }> = [];
    #stderr = '';
    #gone: string | null = null;

    constructor(what: string, command: string, args: readonly string[], options: ChildOptions) {
        this.#what = what;
        ({ child: this.#child, end: this.#end } = started(command, args, options));
        const { stdout, stderr } = this.#child;
        stderr?.setEncoding('utf8').on('data', (chunk: string) => { this.#stderr = (this.#stderr + chunk).slice(-KEPT); });
        if (stdout) createInterface({ input: stdout }).on('line', (line) => this.#waiting.shift()?.answer(line));
        void this.#end.then(({ code, signal, unstarted }) => this.#over(unstarted === null ? `ended, ${signal ?? `exit ${String(code)}`}; ${this.#stderr.trim()}` : `did not start: ${unstarted}`));
    }

    #over(why: string): void {
        this.#gone ??= why;
        for (const { fail } of this.#waiting.splice(0)) fail(new ChildFailed(`${this.#what} ${this.#gone}`));
    }

    /** A line written that no answer follows, as a first line of settings. */
    tell(line: string): void { this.#child.stdin?.write(`${line}\n`); }

    async ask(line: string, wait: Wait): Promise<string> {
        if (this.#gone !== null) throw new ChildFailed(`${this.#what} ${this.#gone}`);
        const answered = new Promise<string>((answer, fail) => { this.#waiting.push({ answer, fail }); });
        this.tell(line);
        const late = await lateOf(wait, answered);
        if (late !== null) {
            // An answer late is an answer to no one: the lines after it would each read the one before.
            this.#over(`did not answer ${late}`);
            void stopped(this.#child, this.#end);
        }
        return answered;
    }

    /** The process stopped, whatever it was doing, and gone. */
    close(): Promise<void> { return stopped(this.#child, this.#end); }
}
