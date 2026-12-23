// The watch's command, run in the database's image (deploy/watch): each round it reads every part's health,
// the certificates' ends, the host's memory, disks and GPU, the copies, and what the worker owes, decides each check against its bound, and
// says each change on one JSON line -- an alert, its reminder, its return -- and to whoever its `tell` reaches. Nothing it reads is on a
// request's path: what a part already exposes, a handshake, a read-only statement straight to the database.
//   main.ts run          the watch, its checks served at GET /status on its port
//   main.ts once         one round, each check on a line; exit 0 none past its bound, 1 some
//   main.ts runtimes     beside the masker, in its pod: the health of its two runtimes on their sockets, served on its port
//   main.ts fill         beside the database, in its pod: its volume's fill, served on its port
//   main.ts mail-test    one mail through the alerts' settings, to see that it arrives

import { lookup } from 'node:dns/promises';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { invokedAsScript } from '../script.ts';
import { SettingRefused } from '../../packages/masker-wire/src/settingFiles.ts';
import { COPY_FAILURES, said, whyOf, type CopiesStatus, type CopyFailure } from '../copies/main.ts';
import { ALERT_NAMES, alertSettingsOf, mailTell } from './alerts.ts';
import { isInstant, readRound } from './database.ts';
import {
    certificatesFileExpiry, failureOf, fillOf, keyCertificatesExpiry, memoryOf, PROBE_FAILURES, probeHttp, probePostgres, probeRuntime, readGpus,
    type Answer, type Failure, type Fill, type ProbeFailure,
} from './probes.ts';
import { watchSettingsOf, type WatchSettings } from './settings.ts';
import { evaluate, Watcher, type Change, type Readings } from './states.ts';

/** The path the core's readiness probe asks (deploy/kubernetes/core.yaml): the masker's certificates, the same for every client. */
export const CORE_PATH = '/v1/masker/certificates';
/** The path the masker's edge's readiness probe asks (deploy/kubernetes/masker.yaml). */
export const EDGE_PATH = '/.well-known/oauth-protected-resource/mcp';
/**
 * The most of the certificates' document read, 256 KiB: a few certificates, a few kilobytes each; a prudent bound of our own, fixed in the
 * code.
 */
const DOCUMENT_MOST = 262_144;

/** The addresses a name resolves to, each a process behind a Service of no address of its own: none where it resolves to none. */
async function addressesOf(name: string): Promise<string[]> {
    try {
        return (await lookup(name, { all: true })).map((a) => (a.family === 6 ? `[${a.address}]` : a.address));
    } catch {
        return [];
    }
}

/** A failed answer's failure: its code, a status with its number. */
const failed = (a: Answer): Failure => (a.why === 'status' ? { why: 'status', status: a.status ?? 0 } : { why: a.why ?? 'other' });
/** A code a sidecar answers, one of the probes' list; any other word `other`. */
const probeFailure = (why: unknown): ProbeFailure => ((PROBE_FAILURES as readonly unknown[]).includes(why) ? why as ProbeFailure : 'other');
/** A body a probe kept, read as JSON: its failure where it failed, too large past its bound, malformed where it is not JSON. */
function jsonOf(a: Answer): { value: unknown } | Failure {
    if (!a.ok) return failed(a);
    if (a.body === null || a.body === undefined) return { why: 'too_large' };
    try {
        return { value: JSON.parse(a.body) as unknown };
    } catch {
        return { why: 'malformed' };
    }
}
/** A handshake's certificate, where the URL is over TLS: its end, why a client refuses it, or why the handshake failed; none over plain HTTP. */
const handshakeOf = (url: string, a: Answer): Answer | undefined => (!url.startsWith('https:') ? undefined : a.expiresAt !== undefined ? a : { ok: false, ...failed(a) });

/**
 * One round's readings, every probe at once; `psql` the program the database's statement runs, the image's own on its PATH. A sidecar's
 * answer is read to 4 KiB at most and the copies' status to 64 KiB, prudent bounds of our own, fixed in the code: an answer past its bound
 * is too large.
 */
export async function readAll(s: WatchSettings, psql = 'psql'): Promise<Readings> {
    const health: Record<string, Answer | Answer[]> = {};
    const certificates: Record<string, Answer | null> = {};
    const volumes: Record<string, Fill | Failure> = {};
    const copies: Record<string, { status: CopiesStatus } | Failure> = {};
    const tasks: Array<Promise<void>> = [];
    if (s.corePods !== null) {
        const pods = s.corePods;
        tasks.push((async () => {
            const answers = await Promise.all((await addressesOf(pods)).map((address) => probeHttp({ url: `http://${address}:${s.corePort}${CORE_PATH}`, keep: DOCUMENT_MOST })));
            // A process the installation runs and the name does not resolve to, gone or never started, is one down.
            const missing = Array.from({ length: Math.max(0, s.coreProcesses - answers.length) }, (): Answer => ({ ok: false, why: 'unresolved' }));
            health['core'] = [...answers, ...missing];
            // The key certificates from the first process that answers: unknown where none does, never left unsaid.
            const served = answers.find((a) => a.ok);
            certificates['masker-keys'] = served === undefined ? null : typeof served.body === 'string' ? keyCertificatesExpiry(served.body) : { ok: false, why: 'too_large' };
        })());
    }
    if (s.maskerEdge !== null) {
        const edge = s.maskerEdge;
        tasks.push(probeHttp({ url: edge, ...(s.edgeHost === null ? {} : { name: s.edgeHost }) }).then((a) => {
            health['masker'] = a;
            const certificate = handshakeOf(edge, a);
            if (certificate !== undefined) certificates['edge'] = certificate;
        }));
    }
    if (s.runtimes !== null) {
        const runtimes = s.runtimes;
        tasks.push(probeHttp({ url: runtimes, keep: 4_096 }).then((a) => { Object.assign(health, runtimesAnswered(a)); }));
    }
    if (s.pooler !== null) {
        const pooler = s.pooler;
        tasks.push(probePostgres(pooler.host, pooler.port).then((a) => { health['pooler'] = a; }));
    }
    if (s.front !== null) {
        const front = s.front.replace(/\/$/, '');
        tasks.push((async () => {
            const routes = await Promise.all([
                ...(s.coreHost === null ? [] : [probeHttp({ url: `${front}${CORE_PATH}`, name: s.coreHost })]),
                ...(s.edgeHost === null ? [] : [probeHttp({ url: `${front}${EDGE_PATH}`, name: s.edgeHost })]),
            ]);
            health['front'] = routes;
            const certificate = s.coreHost === null ? undefined : handshakeOf(front, routes[0] as Answer);
            if (certificate !== undefined) certificates['front'] = certificate;
        })());
    }
    if (s.issuer !== null) {
        const issuer = s.issuer.replace(/\/$/, '');
        tasks.push(probeHttp({ url: `${issuer}/.well-known/openid-configuration` }).then((a) => {
            health['issuer'] = a;
            const certificate = handshakeOf(issuer, a);
            if (certificate !== undefined) certificates['issuer'] = certificate;
        }));
    }
    for (const [name, url] of s.copies) tasks.push(probeHttp({ url, keep: 65_536 }).then((a) => { copies[name] = copiesAnswered(a); }));
    for (const [name, path] of s.certificateFiles) certificates[name] = certificatesFileExpiry(path);
    for (const [name, path] of s.volumes) {
        try {
            volumes[name] = fillOf(path);
        } catch (error) {
            volumes[name] = failureOf(error);
        }
    }
    for (const [name, url] of s.fills) {
        tasks.push(probeHttp({ url, keep: 4_096 }).then((a) => {
            const answer = jsonOf(a);
            volumes[name] = 'why' in answer ? answer : fillAnswered(answer.value);
        }));
    }
    let memory: Fill | null = null;
    try {
        memory = memoryOf(readFileSync('/proc/meminfo', 'utf8'));
    } catch {
        memory = null;
    }
    const gpusRead = s.gpu ? readGpus() : Promise.resolve(null);
    const roundRead = readRound(s.database, psql);
    await Promise.all(tasks);
    return { health, certificates, memory, volumes, gpus: await gpusRead, round: await roundRead, copies };
}

/**
 * A runtime's answer as its sidecar serves it: its ok, and where it failed its code, one not of the probes' list `other`, a status's number,
 * one of HTTP's, 100 to 599.
 */
function runtimeOf(value: unknown): Answer {
    const r = value as { ok?: unknown; status?: unknown; why?: unknown } | null;
    if (typeof r !== 'object' || r === null || typeof r.ok !== 'boolean') return { ok: false, why: 'malformed' };
    if (r.ok) return { ok: true };
    const status = Number.isInteger(r.status) && (r.status as number) >= 100 && (r.status as number) <= 599 ? r.status as number : undefined;
    const why = r.why === undefined && status !== undefined ? 'status' : probeFailure(r.why);
    return why === 'status' ? { ok: false, why, status: status ?? 0 } : { ok: false, why };
}

/** Both runtimes' health from their sidecar's answer: each its own, or both the sidecar's failure where it did not answer of its form. */
function runtimesAnswered(a: Answer): { ner: Answer; judge: Answer } {
    const answer = jsonOf(a);
    if ('why' in answer) return { ner: { ok: false, ...answer }, judge: { ok: false, ...answer } };
    const runtimes = answer.value as Record<string, unknown> | null;
    return { ner: runtimeOf(runtimes?.['ner']), judge: runtimeOf(runtimes?.['judge']) };
}

/** A version as the database image's tag names it (Docker's tag grammar). */
const VERSION = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;

/**
 * The copies' status of its form (tools/copies/main.ts, CopiesStatus), or none: each count a whole number, each instant one, each version
 * a tag, each state one of its own; a failure one of the sidecar's codes, any other word `other`.
 */
export function copiesStatusOf(value: unknown): CopiesStatus | null {
    const object = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null);
    const instant = (v: unknown) => (v === null || isInstant(v) ? v : undefined);
    const count = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? v : undefined);
    const version = (v: unknown) => (v === null || (typeof v === 'string' && VERSION.test(v)) ? v : undefined);
    const failure = (v: unknown) => (v === null ? null : typeof v === 'string' ? ((COPY_FAILURES as readonly string[]).includes(v) ? v as CopyFailure : 'other') : undefined);
    const one = <T extends string>(v: unknown, states: readonly T[]) => ((states as readonly unknown[]).includes(v) ? v : undefined);
    const s = object(value);
    const [whole, folder, prune, archive, unprotected] = ['whole', 'folder', 'prune', 'archive', 'unprotected'].map((k) => object(s?.[k]));
    if (s === null || whole === null || folder === null || prune === null || archive === null || unprotected === null) return null;
    const volume = object(s['volume']);
    const read = {
        series: s['series'] === null || typeof s['series'] === 'string' ? s['series'] : undefined,
        version: version(s['version']), checkedAt: instant(s['checkedAt']),
        whole: { doneAt: instant(whole['doneAt']), bytes: whole['bytes'] === null ? null : count(whole['bytes']), failedAt: instant(whole['failedAt']),
            failure: failure(whole['failure']), orphans: count(whole['orphans']) },
        folder: { doneAt: instant(folder['doneAt']), version: version(folder['version']), failedAt: instant(folder['failedAt']), failure: failure(folder['failure']),
            orphans: count(folder['orphans']) },
        prune: { doneAt: instant(prune['doneAt']), failedAt: instant(prune['failedAt']), failure: failure(prune['failure']),
            heldBack: typeof prune['heldBack'] === 'boolean' ? prune['heldBack'] : undefined },
        archive: { state: one(archive['state'], ['archiving', 'off', 'unread']), waiting: count(archive['waiting']), oldestAt: instant(archive['oldestAt']) },
        unprotected: { state: one(unprotected['state'], ['measured', 'unknown']), since: instant(unprotected['since']),
            seconds: unprotected['seconds'] === null || (typeof unprotected['seconds'] === 'number' && unprotected['seconds'] >= 0 && Number.isFinite(unprotected['seconds'])) ? unprotected['seconds'] : undefined,
            atLeast: typeof unprotected['atLeast'] === 'boolean' ? unprotected['atLeast'] : undefined },
        volume: s['volume'] === null ? null : volume === null ? undefined : { bytes: count(volume['bytes']), free: count(volume['free']) },
    };
    const complete = (v: unknown): boolean => v !== undefined && (typeof v !== 'object' || v === null || Object.values(v).every(complete));
    return complete(read) ? read as CopiesStatus : null;
}

/** A copies' sidecar's answer: its status of its form, or why there is none. */
export function copiesAnswered(a: Answer): { status: CopiesStatus } | Failure {
    const answer = jsonOf(a);
    if ('why' in answer) return answer;
    const status = copiesStatusOf(answer.value);
    return status === null ? { why: 'malformed' } : { status };
}

/** Where a round's changes go besides their lines, at its instant: nowhere unless the alerts are on (deploy/alerts), which keep them for their mail. */
export type Tell = (changes: readonly Change[], now: number) => Promise<void>;

/** Each change on its line: an alert or its reminder a warning, a return a notice. */
export function sayChanges(changes: readonly Change[]): void {
    for (const change of changes) {
        const { key, part, value, bound } = change.check;
        said(change.kind === 'recovered' ? 'INFO' : 'WARNING', `watch_${change.kind}`, { key, part, value, bound, since: change.since });
    }
}

/** One round: read, decide, say, tell -- the tell each round, of changes or none, so that what it keeps goes once its mail may. */
export async function round(s: WatchSettings, watcher: Watcher, tell: Tell, now: () => number = Date.now): Promise<void> {
    const readings = await readAll(s);
    const at = now();
    const changes = watcher.observe(evaluate(readings, s.bounds, at), at);
    sayChanges(changes);
    await tell(changes, at).catch((error: unknown) => said('ERROR', 'watch_tell_failed', { why: whyOf(error) }));
}

/**
 * The rounds, each begun a period after the last began, however long that one took, and a second at least after it ended: a pause of our
 * own, fixed in the code.
 */
export async function every(everyMs: number, run: () => Promise<void>): Promise<never> {
    for (;;) {
        const started = Date.now();
        await run();
        await new Promise((resolve) => setTimeout(resolve, Math.max(1_000, everyMs - (Date.now() - started))));
    }
}

/**
 * How late the last completed round may have ended for the watch to call itself well: a period, and a minute more for a round's own
 * longest wait -- its database's read bounded at 10 s, a mail at 30 s (smtp.ts), one a round while its recipients owe the same -- with its
 * margin; a prudent bound of our own, fixed in the code.
 */
export const ROUND_LATE_MS = 60_000;

/** The watch's health, its `/health`: its last completed round ended within its period and ROUND_LATE_MS; none yet, not well. */
export const healthy = (endedAt: number | null, now: number, everyMs: number): boolean => endedAt !== null && now - endedAt <= everyMs + ROUND_LATE_MS;

/**
 * The runtimes' sidecar: their health on their sockets at each ask, as the kubelet's own probes read it; nothing else served. Its port
 * GENESYSBRAIN_WATCH_RUNTIMES_PORT, 9188 unless named, a port of our own beside the masker's 8443 and 9443 (deploy/kubernetes/masker.yaml).
 */
function runtimesMain(env: NodeJS.ProcessEnv): void {
    const port = Number(env['GENESYSBRAIN_WATCH_RUNTIMES_PORT'] ?? '9188');
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new SettingRefused('GENESYSBRAIN_WATCH_RUNTIMES_PORT', 'malformed');
    const sockets = { ner: env['GENESYSBRAIN_MASKER_NER_SOCKET'], judge: env['GENESYSBRAIN_MASKER_JUDGE_SOCKET'] };
    for (const [name, path] of Object.entries(sockets)) if (path === undefined || path === '') throw new SettingRefused(`GENESYSBRAIN_MASKER_${name.toUpperCase()}_SOCKET`, 'missing');
    createServer((request, response) => {
        if (request.url !== '/') {
            response.writeHead(404).end();
            return;
        }
        void Promise.all([probeRuntime(sockets.ner as string), probeRuntime(sockets.judge as string)]).then(([ner, judge]) => {
            response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ner, judge }));
        });
    }).listen(port);
    said('INFO', 'watch_runtimes_started', { port });
}

/** A fill sidecar's answer, `{bytes, free}` of whole numbers, or why it is none: the sidecar's code, any other word `other`. */
export function fillAnswered(value: unknown): Fill | Failure {
    const fill = value as Record<string, unknown> | null;
    if (typeof fill !== 'object' || fill === null) return { why: 'malformed' };
    if (fill['why'] !== undefined) return { why: probeFailure(fill['why']) };
    const { bytes, free } = fill;
    if (Number.isSafeInteger(bytes) && Number.isSafeInteger(free) && (bytes as number) > 0 && (free as number) >= 0 && (free as number) <= (bytes as number)) {
        return { bytes: bytes as number, free: free as number };
    }
    return { why: 'malformed' };
}

/**
 * The fill's sidecar: the fill of the one folder it is given, a volume's, at each ask; nothing else served, nothing of what it holds. Its
 * port GENESYSBRAIN_WATCH_FILL_PORT, 9190 unless named, a port of our own beside the database's 5432 and the copies' 9187.
 */
function fillMain(env: NodeJS.ProcessEnv): void {
    const port = Number(env['GENESYSBRAIN_WATCH_FILL_PORT'] ?? '9190');
    if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new SettingRefused('GENESYSBRAIN_WATCH_FILL_PORT', 'malformed');
    const path = env['GENESYSBRAIN_WATCH_FILL_PATH'];
    if (path === undefined || !path.startsWith('/')) throw new SettingRefused('GENESYSBRAIN_WATCH_FILL_PATH', path === undefined ? 'missing' : 'malformed');
    const server = createServer((request, response) => {
        if (request.url !== '/') {
            response.writeHead(404).end();
            return;
        }
        let answer: Fill | Failure;
        try {
            answer = fillOf(path);
        } catch (error) {
            answer = failureOf(error);
        }
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
    });
    server.listen(port, () => said('INFO', 'watch_fill_started', { port: (server.address() as AddressInfo).port }));
}

/**
 * A sidecar serves until it is told to end. As the first process of its container the kernel gives it no signal it does not ask for: asking
 * for none, it would keep the pod it stands in, the masker's or the database's, for the whole of its grace each time the pod ends. It is
 * told by the signal its image names: the database's, Postgres's own, names SIGINT; one that names none, SIGTERM.
 */
const servesUntilTold = (): Promise<number> => new Promise(() => { for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { process.exit(0); }); });

/** The tell the settings make: the rounds' changes mailed where they name a mail server (alerts.ts), nothing otherwise. */
export function tellOf(env: NodeJS.ProcessEnv, installation: string): Tell {
    const settings = alertSettingsOf(env);
    if (settings === null) {
        said('INFO', 'alerts_off', { why: 'no mail server named: each change on its line alone' });
        return async () => {};
    }
    said('INFO', 'alerts_on', { port: settings.port, security: settings.security, recipients: settings.to.length });
    return mailTell(installation, settings, (fields) => said('INFO', 'alerts_mailed', fields));
}

async function main(args: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
    const [command, ...rest] = args;
    if (command === 'mail-test' && rest.length === 0) {
        const s = watchSettingsOf(env);
        const settings = alertSettingsOf(env);
        if (settings === null) throw new SettingRefused(ALERT_NAMES.host, 'missing');
        const check = { key: 'watch.mail', part: 'watch', ok: true, value: 'a test of the alerts\' mail', bound: 'none' };
        const now = Date.now();
        // A tell of its own, no mail before its one: it goes at once.
        await mailTell(s.installation, settings, (fields) => said('INFO', 'alerts_mailed', fields))([{ kind: 'recovered', check, since: new Date(now).toISOString() }], now);
        return 0;
    }
    if (command === 'runtimes' && rest.length === 0) {
        const told = servesUntilTold();
        runtimesMain(env);
        return told;
    }
    if (command === 'fill' && rest.length === 0) {
        const told = servesUntilTold();
        fillMain(env);
        return told;
    }
    if (command === 'once' && rest.length === 0) {
        const s = watchSettingsOf(env);
        const checks = evaluate(await readAll(s), s.bounds, Date.now());
        for (const check of checks) said(check.ok ? 'INFO' : 'WARNING', 'watch_check', { ...check });
        return checks.every((check) => check.ok) ? 0 : 1;
    }
    if (command === 'run' && rest.length === 0) {
        const s = watchSettingsOf(env);
        const tell = tellOf(env, s.installation);
        const watcher = new Watcher(s.bounds);
        let endedAt: number | null = null;
        createServer((request, response) => {
            if (request.url === '/status') {
                response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ installation: s.installation, checks: watcher.state() }));
                return;
            }
            response.writeHead(request.url !== '/health' ? 404 : healthy(endedAt, Date.now(), s.everyMs) ? 200 : 503).end();
        }).listen(s.statusPort);
        said('INFO', 'watch_started', { installation: s.installation, everySeconds: s.everyMs / 1000, bounds: s.bounds });
        return every(s.everyMs, () => round(s, watcher, tell).then(() => { endedAt = Date.now(); },
            (error: unknown) => said('ERROR', 'watch_round_failed', { why: whyOf(error) })));
    }
    process.stderr.write('usage: main.ts run | once | runtimes | fill | mail-test\n');
    return 2;
}

if (invokedAsScript(import.meta.filename)) {
    main(process.argv.slice(2), process.env).then((code) => { process.exitCode = code; }, (error: unknown) => {
        said('ERROR', 'watch_failed', { why: whyOf(error) });
        process.exitCode = 1;
    });
}
