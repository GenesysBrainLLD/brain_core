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

/** An answer that is not the one asked for, in a line; and that of an edge which an address asked too often: an answer still, and no silence. */
const answering = (status: number | undefined): string => `it answers ${status}`;
const TOO_OFTEN = answering(429);

/** An address asked once, on a connection of its own as a new client's is, for two seconds at the most: null where it answers 200, else what it does instead. */
export const askedOnce = (url: string, options: RequestOptions = {}): Promise<string | null> => new Promise((resolve) => {
    const asked = request(url, { ...options, agent: false, signal: AbortSignal.timeout(2000) }, (answer) => {
        answer.resume();
        answer.on('end', () => resolve(answer.statusCode === 200 ? null : answering(answer.statusCode)));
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
 * How long a silence was, in milliseconds, by the askings about it. The shortest it may have been: from the end of the first one in vain to
 * the start of the last. The longest: from the start of the last one answered before it to the end of the first answered after it, since an
 * asking is answered at some moment between its start and its end; null where the watch began or ended in it.
 */
type Silence = { readonly shortest: number; readonly longest: number | null };

/** What silences come to, each of their bounds by `of`: the shortest rounded down to a tenth of a second and the longest up, so that both hold. */
function told(silences: readonly Silence[], of: (...ms: number[]) => number): string {
    const shortest = (Math.floor(of(...silences.map((silence) => silence.shortest)) / 100) / 10).toFixed(1);
    const longest = silences.map((silence) => silence.longest);
    return longest.includes(null) ? `at least ${shortest} s` : `${shortest} to ${upTo(of(...longest as number[]))}`;
}
const upTo = (ms: number): string => `${(Math.ceil(ms / 100) / 10).toFixed(1)} s`;
const sum = (...ms: number[]): number => ms.reduce((all, one) => all + one, 0);

/**
 * Each address asked again and again until the watch is told to end: a line when it stops answering, with why, and when it answers again,
 * with how long that was; then each one's silences, their sum and the longest, how often it was asked in fact, and how long a silence that
 * no asking met may have been.
 */
export async function outage({ asked, ask, now, pause, over }: Watching, say: Say): Promise<void> {
    const at = (ms: number): string => new Date(ms).toISOString().slice(11, 23);
    say(`asking ${asked.map(({ name, every }) => `${name} every ${every} ms`).join(', ')}: start the upgrade in another shell, and end this with Ctrl-C once it is over`);
    const totals = await Promise.all(asked.map(async ({ name, url, every }) => {
        const [from, silences]: [number, Silence[]] = [now(), []];
        let [times, tooOften, missed] = [0, 0, 0];
        /** When the last asking answered began; and, of those in vain since, the end of the first and the start of the last. */
        let answered: number | null = null;
        let inVain = null as { readonly since: number; readonly last: number } | null;
        while (!over.aborted) {
            const start = now();
            const wrong = await ask(url);
            const end = now();
            times += 1;
            if (wrong === TOO_OFTEN) {
                tooOften += 1;
                if (tooOften === 1) say(`${at(start)} ${name} answers that it is asked too often (429), which is no silence and is counted apart`);
            }
            if (wrong !== null && wrong !== TOO_OFTEN) {
                if (inVain === null) say(`${at(start)} ${name} does not answer: ${wrong}`);
                inVain = { since: inVain?.since ?? end, last: start };
            } else {
                if (inVain !== null) {
                    silences.push({ shortest: Math.max(0, inVain.last - inVain.since), longest: answered === null ? null : end - answered });
                    say(`${at(start)} ${name} answers again, after ${told(silences.slice(-1), sum)}`);
                } else if (answered === null) say(`${at(start)} ${name} answers`);
                else missed = Math.max(missed, end - answered);
                answered = start;
                inVain = null;
            }
            await pause(every);
        }
        if (inVain !== null) silences.push({ shortest: Math.max(0, inVain.last - inVain.since), longest: null });
        else if (answered !== null) missed = Math.max(missed, now() - answered);
        const silent = silences.length === 0 ? 'answered every time' : `${silences.length} time${silences.length === 1 ? '' : 's'} without an answer, ${told(silences, sum)} in all, the longest ${told(silences, Math.max)}`;
        return `${name}: ${silent}${inVain === null ? '' : ', and does not answer now'}; asked ${times} time${times === 1 ? '' : 's'} in ${upTo(now() - from)}${
            tooOften === 0 ? '' : `, ${tooOften} of them too often (429)`}${missed === 0 ? '' : `: a silence of up to ${upTo(missed)} may have been missed`}`;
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
