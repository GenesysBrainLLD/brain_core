// The workflows, as the suites that hold them read them: each file, its events, and its jobs, each with its lines.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FOLDER = join(import.meta.dirname, '../../../.github/workflows');

/** Every workflow of the repository, its text by its file's name. */
export const WORKFLOWS: ReadonlyMap<string, string> = new Map(readdirSync(FOLDER).sort().map((file) => [file, readFileSync(join(FOLDER, file), 'utf8')]));

/**
 * The workflow's jobs, each with its lines, read by indentation: a job is a key two spaces in under `jobs:`, bare or quoted, a comment after it
 * or none; a comment or a blank line holds none, and the jobs end at the first line at the margin that is neither; a line two spaces in that is
 * neither a key nor a comment throws, a job this cannot read being one the test does not hold.
 */
export function workflowJobs(text: string): Map<string, string[]> {
    const lines = text.split('\n');
    const jobs = new Map<string, string[]>();
    let current: string[] | undefined;
    for (const line of lines.slice(lines.indexOf('jobs:') + 1)) {
        if (/^\s*(#.*)?$/.test(line)) {
            current?.push(line);
            continue;
        }
        if (/^\S/.test(line)) break;
        if (/^ {2}\S/.test(line)) {
            const job = /^ {2}(["']?)([A-Za-z0-9_-]+)\1:\s*(#.*)?$/.exec(line);
            if (job === null) throw new Error(`a line of the workflow's jobs this does not read as a job: ${line}`);
            jobs.set(job[2], (current = []));
        } else current?.push(line);
    }
    return jobs;
}

/** The events a workflow's `on:` block names at its margin, each with its lines, a comment at any column skipped; another form of `on`,
 * or a line of the block this does not read, is refused, never judged on a guess. */
export function workflowEvents(text: string): Map<string, string[]> {
    const lines = text.split('\n');
    const at = lines.indexOf('on:');
    if (at < 0) throw new Error('the workflow has no on: block at the margin');
    const events = new Map<string, string[]>();
    let current: string[] | undefined;
    for (const line of lines.slice(at + 1)) {
        if (/^\s*(#.*)?$/.test(line)) continue;
        if (/^\S/.test(line)) break;
        const event = /^ {2}([\w-]+):\s*(.*)$/.exec(line);
        if (event !== null) {
            current = event[2] === '' ? [] : [event[2]!];
            events.set(event[1]!, current);
        } else if (current === undefined || !/^ {4}/.test(line)) {
            throw new Error(`a line of the on: block this does not read: ${line}`);
        } else {
            current.push(line.trim());
        }
    }
    return events;
}
