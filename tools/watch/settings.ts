// The watch's settings (deploy/watch): where each part answers, which certificates and volumes it reads, and
// the bounds, each an installation's to change. The component names the parts by the installation's own Services; an installation's
// watch.env names its bounds and its name.

import { SettingRefused } from '../../packages/masker-wire/src/settingFiles.ts';
import { databaseOf } from '../copies/settings.ts';
import { DEFAULT_BOUNDS, type Bounds } from './states.ts';

type Env = Readonly<Record<string, string | undefined>>;

export const WATCH_NAMES = Object.freeze({
    installation: 'GENESYSBRAIN_WATCH_INSTALLATION',
    everySeconds: 'GENESYSBRAIN_WATCH_EVERY_SECONDS',
    statusPort: 'GENESYSBRAIN_WATCH_STATUS_PORT',
    databaseUrl: 'GENESYSBRAIN_WATCH_DATABASE_URL_FILE',
    databaseHost: 'GENESYSBRAIN_WATCH_DATABASE_HOST',
    databasePort: 'GENESYSBRAIN_WATCH_DATABASE_PORT',
    corePods: 'GENESYSBRAIN_WATCH_CORE_PODS',
    corePort: 'GENESYSBRAIN_WATCH_CORE_PORT',
    coreProcesses: 'GENESYSBRAIN_WATCH_CORE_PROCESSES',
    maskerEdge: 'GENESYSBRAIN_WATCH_MASKER_EDGE',
    runtimes: 'GENESYSBRAIN_WATCH_RUNTIMES',
    pooler: 'GENESYSBRAIN_WATCH_POOLER',
    front: 'GENESYSBRAIN_WATCH_FRONT',
    /** Each database's copies, `name=url` each: the status its sidecar serves (the product's `database`, an issuer's beside it). */
    copies: 'GENESYSBRAIN_WATCH_COPIES',
    certificateFiles: 'GENESYSBRAIN_WATCH_CERTIFICATE_FILES',
    volumes: 'GENESYSBRAIN_WATCH_VOLUMES',
    /** The volumes of other pods, `name=url` each: the fill a sidecar of the watch serves beside them (the database's). */
    fills: 'GENESYSBRAIN_WATCH_FILLS',
    gpu: 'GENESYSBRAIN_WATCH_GPU',
    /** The installation's public names, from the front's settings (deploy/example/front.env), and its issuer, from the core's. */
    coreHost: 'CORE_HOST',
    edgeHost: 'EDGE_HOST',
    issuer: 'GENESYSBRAIN_OIDC_ISSUER',
});

/** Each bound's setting, by its member of Bounds. */
export const BOUND_NAMES: Readonly<Record<keyof Bounds, string>> = Object.freeze({
    rounds: 'GENESYSBRAIN_WATCH_ROUNDS',
    returnRounds: 'GENESYSBRAIN_WATCH_RETURN_ROUNDS',
    diskFreeLeast: 'GENESYSBRAIN_WATCH_DISK_FREE_LEAST_PERCENT',
    memoryFreeLeast: 'GENESYSBRAIN_WATCH_MEMORY_FREE_LEAST_PERCENT',
    gpuMemoryMost: 'GENESYSBRAIN_WATCH_GPU_MEMORY_MOST_PERCENT',
    gpuTemperatureMost: 'GENESYSBRAIN_WATCH_GPU_TEMPERATURE_MOST',
    certificateDaysLeast: 'GENESYSBRAIN_WATCH_CERTIFICATE_DAYS_LEAST',
    copyAgeMostHours: 'GENESYSBRAIN_WATCH_COPY_AGE_MOST_HOURS',
    unprotectedMostSeconds: 'GENESYSBRAIN_WATCH_UNPROTECTED_MOST_SECONDS',
    deletionLateMostSeconds: 'GENESYSBRAIN_WATCH_DELETION_LATE_MOST_SECONDS',
    erasureMostSeconds: 'GENESYSBRAIN_WATCH_ERASURE_MOST_SECONDS',
    queueWaitMostSeconds: 'GENESYSBRAIN_WATCH_QUEUE_WAIT_MOST_SECONDS',
    lockWaitMostSeconds: 'GENESYSBRAIN_WATCH_LOCK_WAIT_MOST_SECONDS',
    remindHours: 'GENESYSBRAIN_WATCH_REMIND_HOURS',
});

/** A setting's value, its blanks trimmed; null where it is not given or blank. */
export const given = (env: Env, name: string): string | null => {
    const value = env[name];
    return value === undefined || value.trim() === '' ? null : value.trim();
};

/**
 * A whole number setting, its default where it is not given; refused where it is not one of nine digits at most, a guard of our own, or
 * outside its range.
 */
function wholeOf(env: Env, name: string, fallback: number, least: number, most: number): number {
    const text = given(env, name);
    if (text === null) return fallback;
    if (!/^\d{1,9}$/.test(text)) throw new SettingRefused(name, 'malformed');
    const value = Number(text);
    if (value < least || value > most) throw new SettingRefused(name, 'malformed');
    return value;
}

/**
 * Each bound's range, prudent limits of our own that no installation's setting may pass: wide enough for any installation, narrow enough to
 * refuse a slip of a digit. The log's age is measured every 10 s by the copies' sidecar (SAMPLE_MS, tools/copies/unprotected.ts), so that
 * a bound under 30 s, three of its samples, would read its sampling.
 */
const BOUND_RANGES: Readonly<Record<keyof Bounds, readonly [number, number]>> = Object.freeze({
    rounds: [1, 60], returnRounds: [1, 1_440], diskFreeLeast: [0, 99], memoryFreeLeast: [0, 99], gpuMemoryMost: [1, 100], gpuTemperatureMost: [30, 120],
    certificateDaysLeast: [0, 3_650], copyAgeMostHours: [1, 24 * 60], unprotectedMostSeconds: [30, 86_400], deletionLateMostSeconds: [0, 86_400 * 30],
    erasureMostSeconds: [60, 86_400 * 30], queueWaitMostSeconds: [60, 86_400 * 30], lockWaitMostSeconds: [1, 3_600], remindHours: [1, 24 * 30],
});

export function boundsOf(env: Env): Bounds {
    return Object.fromEntries((Object.keys(DEFAULT_BOUNDS) as Array<keyof Bounds>).map((key) =>
        [key, wholeOf(env, BOUND_NAMES[key], DEFAULT_BOUNDS[key], BOUND_RANGES[key][0], BOUND_RANGES[key][1])])) as Bounds;
}

/**
 * A list setting of `name=value` pairs, comma separated, each name once, lowercase, of 41 characters at most, a bound of our own: the
 * certificates' files, the volumes, their fills, the copies.
 */
export function pairsOf(env: Env, name: string): ReadonlyArray<readonly [string, string]> {
    const text = given(env, name);
    if (text === null) return [];
    const pairs = text.split(',').map((pair) => pair.trim()).filter(Boolean).map((pair) => {
        const at = pair.indexOf('=');
        const key = at < 0 ? '' : pair.slice(0, at);
        if (!/^[a-z][a-z0-9-]{0,40}$/.test(key) || pair.slice(at + 1) === '') throw new SettingRefused(name, 'malformed');
        return [key, pair.slice(at + 1)] as const;
    });
    if (new Set(pairs.map(([key]) => key)).size !== pairs.length) throw new SettingRefused(name, 'malformed');
    return pairs;
}

/** An http or https URL setting, null where it is not given. */
export function urlOf(env: Env, name: string): string | null {
    const text = given(env, name);
    if (text === null) return null;
    try {
        const url = new URL(text);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme');
        return url.toString();
    } catch {
        throw new SettingRefused(name, 'malformed');
    }
}

/** A `host:port` setting, its port one of TCP's, 1 to 65535; null where it is not given. */
export function hostPortOf(env: Env, name: string): { host: string; port: number } | null {
    const text = given(env, name);
    if (text === null) return null;
    const match = /^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/.exec(text);
    if (match === null || Number(match[2]) < 1 || Number(match[2]) > 65_535) throw new SettingRefused(name, 'malformed');
    return { host: (match[1] as string).replace(/^\[|\]$/g, ''), port: Number(match[2]) };
}

/**
 * libpq's environment for the watch's read: the core's role, from its URL's file, at the database's own address where the settings name it,
 * its port of five digits at most, as TCP's.
 */
export function watchDatabaseOf(env: Env): Readonly<Record<string, string>> {
    const pg = databaseOf(env, WATCH_NAMES.databaseUrl);
    const host = given(env, WATCH_NAMES.databaseHost);
    const port = given(env, WATCH_NAMES.databasePort);
    if (port !== null && !/^\d{1,5}$/.test(port)) throw new SettingRefused(WATCH_NAMES.databasePort, 'malformed');
    return { ...pg, ...(host === null ? {} : { PGHOST: host }), ...(port === null ? {} : { PGPORT: port }) };
}

export type WatchSettings = {
    readonly installation: string;
    readonly everyMs: number;
    readonly statusPort: number;
    readonly database: Readonly<Record<string, string>>;
    readonly corePods: string | null;
    readonly corePort: number;
    /** The API's processes the installation runs (the base's two): fewer found is a process down, whatever answered. */
    readonly coreProcesses: number;
    /**
     * The masker's edge's address: over https its certificate is held to `edgeHost`, or, where none is given, to this address's own host, as
     * a client of it holds it; a name of the cluster's alone, which no public certificate names, is refused so.
     */
    readonly maskerEdge: string | null;
    readonly runtimes: string | null;
    readonly pooler: { host: string; port: number } | null;
    readonly front: string | null;
    readonly copies: ReadonlyArray<readonly [string, string]>;
    readonly certificateFiles: ReadonlyArray<readonly [string, string]>;
    readonly volumes: ReadonlyArray<readonly [string, string]>;
    readonly fills: ReadonlyArray<readonly [string, string]>;
    readonly gpu: boolean;
    readonly coreHost: string | null;
    readonly edgeHost: string | null;
    readonly issuer: string | null;
    readonly bounds: Bounds;
};

/**
 * Every setting read, each refused by its name where it is malformed, each default an installation's to change by its setting: a round a
 * minute, 10 s to an hour, and the status on 9189, prudent choices of our own; the API on 8080 in 2 processes, its Service's port and the
 * base's replicas (deploy/kubernetes/core.yaml), 64 at most and an installation's name of 63 characters, ours; a host name RFC 1035's 253.
 */
export function watchSettingsOf(env: Env): WatchSettings {
    const installation = given(env, WATCH_NAMES.installation) ?? 'genesysbrain';
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,62}$/.test(installation)) throw new SettingRefused(WATCH_NAMES.installation, 'malformed');
    const gpu = given(env, WATCH_NAMES.gpu) ?? 'on';
    if (gpu !== 'on' && gpu !== 'off') throw new SettingRefused(WATCH_NAMES.gpu, 'malformed');
    const name = (key: string): string | null => {
        const value = given(env, key);
        if (value !== null && !/^[A-Za-z0-9.-]{1,253}$/.test(value)) throw new SettingRefused(key, 'malformed');
        return value;
    };
    return {
        installation,
        everyMs: wholeOf(env, WATCH_NAMES.everySeconds, 60, 10, 3_600) * 1000,
        statusPort: wholeOf(env, WATCH_NAMES.statusPort, 9189, 1, 65_535),
        database: watchDatabaseOf(env),
        corePods: name(WATCH_NAMES.corePods),
        corePort: wholeOf(env, WATCH_NAMES.corePort, 8080, 1, 65_535),
        coreProcesses: wholeOf(env, WATCH_NAMES.coreProcesses, 2, 1, 64),
        maskerEdge: urlOf(env, WATCH_NAMES.maskerEdge),
        runtimes: urlOf(env, WATCH_NAMES.runtimes),
        pooler: hostPortOf(env, WATCH_NAMES.pooler),
        front: urlOf(env, WATCH_NAMES.front),
        copies: pairsOf(env, WATCH_NAMES.copies).map(([key, url]) => [key, urlOf({ [WATCH_NAMES.copies]: url }, WATCH_NAMES.copies) as string] as const),
        certificateFiles: pairsOf(env, WATCH_NAMES.certificateFiles),
        volumes: pairsOf(env, WATCH_NAMES.volumes),
        fills: pairsOf(env, WATCH_NAMES.fills).map(([key, url]) => [key, urlOf({ [WATCH_NAMES.fills]: url }, WATCH_NAMES.fills) as string] as const),
        gpu: gpu === 'on',
        coreHost: name(WATCH_NAMES.coreHost),
        edgeHost: name(WATCH_NAMES.edgeHost),
        issuer: urlOf(env, WATCH_NAMES.issuer),
        bounds: boundsOf(env),
    };
}
