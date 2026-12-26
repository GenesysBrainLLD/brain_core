// kubectl for the commands of the check on a server (run.ts): run as the person's shell finds it, on the cluster it is set to; what it
// answers, or why the command stops, in kubectl's own last line, with what to do then. And whose an object is: the check's, by its label,
// or somebody's, which no command of the check changes or takes away.

import { spawnSync } from 'node:child_process';
import { LABEL } from './names.ts';

/** A command that cannot go on: why, and what whoever runs it does then. */
export class Stopped extends Error {
    readonly next: string;
    constructor(why: string, next: string) {
        super(why);
        this.next = next;
    }
}

/** What `kubectl` prints for `args`; a failure stops the command, `next` what to do about it. */
export function kubectl(args: readonly string[], next: string): string {
    const { status, stdout, stderr, error } = spawnSync('kubectl', args, { encoding: 'utf8', maxBuffer: 64 << 20 });
    if (error !== undefined) throw new Stopped(`kubectl does not start: ${error.message}`, 'run this where kubectl is on the PATH and reaches the cluster: k3s brings one (deploy/README.md, section 2)');
    if (status !== 0) throw new Stopped(`kubectl ${args.join(' ')}: ${stderr.trim().split('\n').at(-1)}`, next);
    return stdout;
}

/** An object as the cluster holds it; null where it is not there. */
export function objectOf(kind: string, name: string, namespace?: string): Record<string, any> | null {
    const held = kubectl([...(namespace === undefined ? [] : ['--namespace', namespace]), 'get', kind, name, '--ignore-not-found', '--output=json'], 'see that kubectl reaches the cluster: kubectl get nodes');
    return held.trim() === '' ? null : JSON.parse(held) as Record<string, any>;
}

/** Whose an object is: nobody's where it is not there, the check's where it has its label, somebody's otherwise. */
export function whose(kind: string, name: string, namespace?: string): 'nobody' | 'the check' | 'somebody' {
    const held = objectOf(kind, name, namespace);
    return held === null ? 'nobody' : held.metadata?.labels?.[LABEL] === 'true' ? 'the check' : 'somebody';
}
