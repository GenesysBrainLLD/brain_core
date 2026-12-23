// A reporter for Node's test runner that says when each test file starts and ends, every test a file queues, every test Node counts
// and each summary, one JSON line each, to the file tools/tests/run.ts names and reads while the run goes. Node 24 runs each file in a
// process of its own under a test of the runner's, the one at nesting 0 with a `file` and no `entryFile`, which each test inside a file
// carries: dequeued when the process starts, completed when it has ended, so a start with no end is a file still going. A test is
// counted for the file its process runs, its `entryFile`, whatever module declared it, by Node's own rules, so the files' counts add up
// to the run's. Node leaves out a test that never completed -- a process.exit(0) inside one passes its file --, so each test queued is
// written too, with its identity, Node's `testId` or its place and name: every test queued must be reported, not the other way, as a
// failing hook is reported unqueued. A test declared after the process's first turn and ended in sends no enqueue; but a process whose
// harness reaches its end sends a summary whose `file` is its `entryFile`, so a file that passed must have one, a worker's or a child's
// summary being its own module's. It shows that end once, no more: a test declared after it, or a summary by hand, is out of its reach.

import type { TestEvent } from 'node:test/reporters';

type Data = {
    nesting?: number;
    name?: string;
    testId?: number;
    line?: number;
    column?: number;
    file?: string;
    entryFile?: string;
    skip?: unknown;
    todo?: unknown;
    details?: { duration_ms?: number; passed?: boolean; type?: string; error?: { failureType?: string } };
};

/** The runner's own test of a file, as told apart above. */
function isFile(data: Data): boolean {
    return data.nesting === 0 && data.file !== undefined && data.entryFile === undefined;
}

/** A test's identity in its file's process, as above: its `testId`, or its place and name where Node gives none. */
function identity(data: Data): string {
    return data.testId === undefined ? `${data.nesting}:${data.line}:${data.column}:${data.name}` : String(data.testId);
}

/** The failure types Node counts as a cancellation rather than a failure. */
const CANCELLED = new Set(['cancelledByParent', 'testAborted', 'testTimeoutFailure']);

/**
 * What Node counts a reported test as, in the order it decides. A suite is counted apart: skipped or a todo, its own or
 * its parent's, it fails nothing, as such a test does; else its failure fails its file.
 */
export function kind(type: 'test:pass' | 'test:fail', data: Data): string {
    if (data.details?.type === 'suite') {
        if (data.skip !== undefined) return 'suite-skipped';
        if (data.todo !== undefined) return 'suite-todo';
        return type === 'test:fail' ? 'suite-failed' : 'suite';
    }
    if (data.skip !== undefined) return 'skipped';
    if (data.todo !== undefined) return 'todo';
    if (CANCELLED.has(data.details?.error?.failureType ?? '')) return 'cancelled';
    return type === 'test:fail' ? 'fail' : 'pass';
}

export default async function* fileEvents(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
    for await (const event of source) {
        const data = event.data as Data & { counts?: unknown; duration_ms?: number };
        if (event.type === 'test:dequeue' && isFile(data)) {
            yield `${JSON.stringify({ ev: 'start', file: data.file })}\n`;
        } else if (event.type === 'test:complete' && isFile(data)) {
            yield `${JSON.stringify({ ev: 'end', file: data.file, ms: data.details?.duration_ms, passed: data.details?.passed })}\n`;
        } else if (event.type === 'test:enqueue' && data.entryFile !== undefined) {
            yield `${JSON.stringify({ ev: 'queued', file: data.entryFile, id: identity(data), name: data.name })}\n`;
        } else if ((event.type === 'test:pass' || event.type === 'test:fail') && (data.entryFile ?? data.file) !== undefined) {
            // The runner's own test of a file has no entryFile: its file is the one it runs.
            const file = data.entryFile ?? data.file;
            yield `${JSON.stringify({ ev: 'test', file, kind: kind(event.type, data), runner: data.entryFile === undefined, id: identity(data) })}\n`;
        } else if (event.type === 'test:summary' && data.file !== undefined) {
            if (data.file === data.entryFile) yield `${JSON.stringify({ ev: 'summed', file: data.file })}\n`;
        } else if (event.type === 'test:summary' && data.file === undefined) {
            yield `${JSON.stringify({ ev: 'total', counts: data.counts, ms: data.duration_ms })}\n`;
        }
    }
}
