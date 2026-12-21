// The workflow's jobs, each with its lines, as the suites that hold the workflow read them (summary.test.ts, shards.test.ts).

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
