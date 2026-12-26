// What the check of a release on a server times of an installation while it is upgraded, taken back or started again: for how long it does
// not answer, seen from outside its cluster (`outage`), and when each container of a pod ends once the pod is asked to (`ends`). Both only
// ask, each in a shell of its own, from before the upgrade to its end, and say at their own what their times are held to.

import { spawn } from 'node:child_process';
import { request, type RequestOptions } from 'node:https';
import { createInterface } from 'node:readline';
import { Stopped } from './cluster.ts';
import { INSTALLATION, NAMES } from './names.ts';

type Say = (line: string) => void;
/** What follows from a time that is not the guide's. */
const OTHERWISE = 'where they say otherwise, the guide is corrected';
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/**
 * What is asked, by its name in a line, and how often: the core four times a second, for the document by which the front itself knows that it
 * answers (deploy/kubernetes/front.cfg); the hosted MCP every two, since its edge gives an address 120 requests a minute.
 */
export const ASKED = Object.freeze([
    { name: 'the core', url: `https://${NAMES.core}/v1/masker/certificates`, every: 250 },
    { name: 'the hosted MCP', url: `https://${NAMES.mcp}/.well-known/oauth-protected-resource/mcp`, every: 2000 },
]);

/** Why a request had no answer, in the words of what refused it: `fetch` gives its cause apart, and a name refused at each of its addresses a code alone. */
export function whyNot(error: unknown): string {
    const held = ((error as { cause?: unknown }).cause ?? error) as { message?: string; code?: string };
    return held.message || held.code || String(held);
}

/** An address asked once, on a connection of its own as a new client's is, for two seconds at the most: null where it answers 200, else what it does instead. */
export const askedOnce = (url: string, options: RequestOptions = {}): Promise<string | null> => new Promise((resolve) => {
    const asked = request(url, { ...options, agent: false, signal: AbortSignal.timeout(2000) }, (answer) => {
        answer.resume();
        answer.on('end', () => resolve(answer.statusCode === 200 ? null : `it answers ${answer.statusCode}`));
        answer.on('error', (error) => resolve(whyNot(error)));
    });
    asked.on('error', (error) => resolve(error.name === 'AbortError' ? 'no answer in 2 s' : whyNot(error)));
    asked.end();
});

export type Watching = {
    readonly asked: ReadonlyArray<{ readonly name: string; readonly url: string; readonly every: number }>;
    ask(url: string): Promise<string | null>;
    now(): number;
    /** Resolves after `ms`, or at once where the watch is told to end. */
    pause(ms: number): Promise<void>;
    readonly over: { readonly aborted: boolean };
};

/**
 * Each address asked again and again until the watch is told to end: a line when it stops answering, with why, and when it answers again,
 * with how long that was, from the first asking it did not answer to the first it did; then each one's times, their sum and the longest.
 */
export async function outage({ asked, ask, now, pause, over }: Watching, say: Say): Promise<void> {
    const at = (ms: number): string => new Date(ms).toISOString().slice(11, 23);
    say(`asking ${asked.map(({ name, every }) => `${name} every ${every} ms`).join(', ')}: start the upgrade in another shell, and end this with Ctrl-C once it is over`);
    const totals = await Promise.all(asked.map(async ({ name, url, every }) => {
        let silentSince: number | null = null;
        const silences: number[] = [];
        for (let first = true; !over.aborted; first = false) {
            const askedAt = now();
            const wrong = await ask(url);
            if (wrong !== null && silentSince === null) {
                silentSince = askedAt;
                say(`${at(askedAt)} ${name} does not answer: ${wrong}`);
            } else if (wrong === null && silentSince !== null) {
                silences.push(askedAt - silentSince);
                silentSince = null;
                say(`${at(askedAt)} ${name} answers again, after ${seconds(silences.at(-1)!)}`);
            } else if (first) say(`${at(askedAt)} ${name} answers`);
            await pause(every);
        }
        if (silentSince !== null) silences.push(now() - silentSince);
        return `${name}: ${silences.length === 0 ? 'answered every time' : `${silences.length} time${silences.length === 1 ? '' : 's'} without an answer, ${seconds(silences.reduce((sum, ms) => sum + ms, 0))} in all, the longest ${seconds(Math.max(...silences))}`}${silentSince === null ? '' : ', and does not answer now'}`;
    }));
    for (const line of totals) say(line);
    say(`next: hold these to what the guide says of how long an upgrade takes (deploy/README.md, section 6); ${OTHERWISE}`);
}

/**
 * The containers of a pod as each ends, from when the pod is asked to: the seconds since, its exit code and why; until the pod is gone, and
 * then those whose end was not told. When it was asked is its deletion's time less its grace; the cluster keeps every time to the second.
 * A watch of kubectl's says each change of the pod on a line, whole, as JSON.
 */
export async function ends(pod: string, say: Say): Promise<void> {
    const watch = spawn('kubectl', ['--namespace', INSTALLATION, 'get', 'pod', pod, '--watch', '--output-watch-events', '--output=json'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let refused = '';
    watch.stderr.on('data', (chunk: Buffer) => { refused += chunk.toString('utf8'); });
    const over = new Promise<string>((resolve) => {
        watch.once('error', (error) => resolve(error.message));
        watch.once('close', () => resolve(refused.trim().split('\n').at(-1) || 'its watch ended'));
    });
    const [running, ended] = [new Set<string>(), new Set<string>()];
    let asked: number | null = null;
    try {
        for await (const line of createInterface({ input: watch.stdout })) {
            const { type, object } = JSON.parse(line) as { type: string; object: Record<string, any> };
            const { deletionTimestamp, deletionGracePeriodSeconds } = object.metadata;
            if (asked === null && deletionTimestamp !== undefined) {
                asked = Date.parse(deletionTimestamp) - deletionGracePeriodSeconds * 1000;
                say(`${new Date(asked).toISOString().slice(11, 19)} ${pod} asked to end, with ${deletionGracePeriodSeconds} s of grace`);
            } else if (asked === null && running.size === 0) say(`${pod} is watched, asked nothing yet: end it in another shell, by the upgrade or by kubectl -n ${INSTALLATION} delete pod ${pod}`);
            for (const { name, state } of [...(object.status.initContainerStatuses ?? []), ...(object.status.containerStatuses ?? [])]) {
                if (state.running !== undefined) running.add(name);
                const end = state.terminated;
                if (asked === null || end === undefined || ended.has(name) || Date.parse(end.finishedAt) < asked) continue;
                ended.add(name);
                say(`${name} ended ${(Date.parse(end.finishedAt) - asked) / 1000} s after, exit code ${end.exitCode}${end.reason === undefined ? '' : `, ${end.reason}`}`);
            }
            if (type !== 'DELETED') continue;
            const untold = [...running].filter((name) => !ended.has(name));
            say(`${pod} is gone${untold.length === 0 ? ', every container of it that ran ended' : `; no end was told of ${untold.join(', ')}: see the kubelet's log, journalctl -u k3s`}`);
            say(`next: hold these to what the guide says of how a pod ends (deploy/README.md, section 7); ${OTHERWISE}`);
            return;
        }
        throw new Stopped(`the pod ${pod}: ${await over}`, `see its name and its state: kubectl -n ${INSTALLATION} get pods; then run this again`);
    } finally {
        watch.kill();
    }
}
