// GATE 2's run of dependency-cruiser's own command line, with a status of 0 or 1. The command line exits with the
// number of violations, and a process's status keeps that number modulo 256: a change with 256 violations, or 512,
// would print them all and pass. So the command line is imported here, not started: its count is read in this
// process, before any status truncates it, and any count but 0 is a status of 1.
//
// Usage, from the repository's root: tools/node tools/boundaries/cruise.ts <dependency-cruiser's arguments>

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { invokedAsScript } from '../script.ts';

/** The status of a run that found this many violations. */
export function statusOf(violations: number): 0 | 1 {
    return violations === 0 ? 0 : 1;
}

if (invokedAsScript(import.meta.filename)) {
    const bin = join(import.meta.dirname, '..', '..', 'node_modules', 'dependency-cruiser', 'bin', 'dependency-cruiser.mjs');
    process.argv = [process.argv[0]!, bin, ...process.argv.slice(2)];
    // The command line sets process.exitCode to its count when its cruise ends; its top-level await ends with it.
    await import(pathToFileURL(bin).href);
    process.exitCode = statusOf(Number(process.exitCode ?? 0));
}
