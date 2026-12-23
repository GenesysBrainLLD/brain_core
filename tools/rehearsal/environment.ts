// What the rehearsal is told of the installation it rehearses, all of it from its environment and none from the repository: the core's
// and the hosted MCP's origins, the trust their certificates are of, the addresses of names no DNS holds yet, the masker's anchor and
// environment, the people's issuer and the client that makes the rehearsal's people there, the MCP host's client document, the counter's
// control and the caps, the Python SDK's interpreter, the operator's reader of the audits, and the folder its report and its ledger go to.
// These origins are the ones a secret of the run's may go to: every address a server names after them is held to them.

import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { isCap, type CounterCaps } from './counter.ts';
import { HOSTS_SETTING, hostsOf, type Hosts } from './hosts.ts';

export type Environment = 'prod' | 'staging' | 'dev';

export type RehearsalSettings = {
    readonly core: string;
    readonly edge: string;
    readonly environment: Environment;
    readonly anchorFile: string;
    readonly anchor: unknown;
    /**
     * A PEM file of the authorities the installation's names are trusted by, null where the system's suffice: Node's doors add it beside
     * their own roots; Python's reads it in place of its store (SSL_CERT_FILE), so for an installation of public names it is left unset.
     */
    readonly caFile: string | null;
    /** The installation's names the run reaches at addresses it is given, where no DNS the machine asks holds them (hosts.ts); none unless given. */
    readonly hosts: Hosts;
    readonly issuer: string;
    readonly appClient: string;
    readonly issuerClient: string;
    readonly issuerSecretFile: string;
    readonly mcpClient: string;
    /** The counter's control, an origin: https, or http on this machine's loopback. */
    readonly counter: string;
    readonly caps: CounterCaps;
    readonly python: string;
    readonly out: string;
    /** The operator's program that prints, as JSON lines, the audits of a project it is given: no operation reads them. */
    readonly audit: string;
};

/** What a whole run spends at the least, as it spends it on the model's double, each call answered at once: under lower caps none ends. */
export const LEAST: CounterCaps = Object.freeze({ model: 51, vectors: 70 });

/** The ledger of what a run makes, in its report's folder (ledger.ts): what a clean-up of its own reads. */
export const LEDGER_FILE = 'ledger.json';

/** The settings' names, each read from the environment. */
export const SETTINGS = Object.freeze({
    core: 'GENESYSBRAIN_REHEARSAL_CORE', edge: 'GENESYSBRAIN_REHEARSAL_EDGE', environment: 'GENESYSBRAIN_REHEARSAL_ENVIRONMENT',
    anchor: 'GENESYSBRAIN_REHEARSAL_ANCHOR', ca: 'GENESYSBRAIN_REHEARSAL_CA', hosts: HOSTS_SETTING, issuer: 'GENESYSBRAIN_REHEARSAL_ISSUER',
    appClient: 'GENESYSBRAIN_REHEARSAL_APP_CLIENT', issuerClient: 'GENESYSBRAIN_REHEARSAL_ISSUER_CLIENT',
    issuerSecretFile: 'GENESYSBRAIN_REHEARSAL_ISSUER_SECRET_FILE', mcpClient: 'GENESYSBRAIN_REHEARSAL_MCP_CLIENT',
    counter: 'GENESYSBRAIN_REHEARSAL_COUNTER', capModel: 'GENESYSBRAIN_REHEARSAL_CAP_MODEL', capVectors: 'GENESYSBRAIN_REHEARSAL_CAP_VECTORS',
    python: 'GENESYSBRAIN_REHEARSAL_PYTHON', out: 'GENESYSBRAIN_REHEARSAL_OUT', audit: 'GENESYSBRAIN_REHEARSAL_AUDIT',
});

/** A refusal of the settings, every one it found wrong at once, each by its name. */
export class SettingsRefused extends Error {
    readonly problems: readonly string[];
    constructor(problems: readonly string[]) {
        super(`the rehearsal's settings: ${problems.join('; ')}`);
        this.problems = problems;
    }
}

/** An origin as a client's endpoint takes one: https, no path, no user, written as a URL writes it. */
const isOrigin = (value: string): boolean => {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && url.origin === value;
    } catch {
        return false;
    }
};

/** A control that nothing but this machine stands before may be plain http: its counts are no secret, and no one else can answer for it. */
const isControl = (value: string): boolean => isOrigin(value) || (/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/.test(value) && URL.canParse(value));

/** A realm's address as Keycloak's discovery names it, below a prefix of its proxy's or none (issuer.ts). */
const isRealm = (value: string): boolean => /^https:\/\/[^/?#@]+(\/[^/?#]+)*\/realms\/[^/?#]+$/.test(value) && URL.canParse(value) && new URL(value).href === value;

const executable = (path: string): boolean => {
    try {
        accessSync(path, constants.X_OK);
        return true;
    } catch {
        return false;
    }
};

/** The settings of `env` by their names, each one missing or of another form said in `problems`, which a caller refuses whole. */
export function readerOf(env: NodeJS.ProcessEnv, problems: string[]) {
    const named = (name: string): string => {
        const value = env[name];
        if (value === undefined || value === '') problems.push(`${name} is not set`);
        return value ?? '';
    };
    const origin = (name: string): string => {
        const value = named(name);
        if (value !== '' && !isOrigin(value)) problems.push(`${name}: an https origin, no path, is required`);
        return value;
    };
    const file = (name: string, kind: 'plain' | 'secret' | 'program'): string => {
        const value = named(name);
        if (value === '') return value;
        if (!isAbsolute(value) || !existsSync(value) || !statSync(value).isFile()) problems.push(`${name}: an absolute path to a file that exists is required`);
        else if (kind === 'secret' && (statSync(value).mode & 0o077) !== 0) problems.push(`${name}: the file must be its user's alone (0600)`);
        else if (kind === 'program' && !executable(value)) problems.push(`${name}: a program its user may run is required`);
        return value;
    };
    return { named, origin, file };
}

/** Where an installation is and by what its clients trust it: what every program that reaches one from outside is told (tools/release/installation too). */
export function placeOf(env: NodeJS.ProcessEnv, problems: string[]): Pick<RehearsalSettings, 'core' | 'edge' | 'environment' | 'anchorFile' | 'anchor' | 'caFile' | 'hosts' | 'issuer' | 'mcpClient'> {
    const { named, origin, file } = readerOf(env, problems);
    const core = origin(SETTINGS.core);
    const edge = origin(SETTINGS.edge);
    const environment = named(SETTINGS.environment);
    if (environment !== '' && !['prod', 'staging', 'dev'].includes(environment)) problems.push(`${SETTINGS.environment}: prod, staging or dev`);
    const anchorFile = file(SETTINGS.anchor, 'plain');
    let anchor: unknown = null;
    if (existsSync(anchorFile) && statSync(anchorFile).isFile()) {
        try {
            anchor = JSON.parse(readFileSync(anchorFile, 'utf8'));
        } catch {
            problems.push(`${SETTINGS.anchor}: not JSON`);
        }
    }
    const caFile = env[SETTINGS.ca] === undefined || env[SETTINGS.ca] === '' ? null : file(SETTINGS.ca, 'plain');
    const given = hostsOf(env[SETTINGS.hosts]);
    if (given.problem !== null) problems.push(`${SETTINGS.hosts}: ${given.problem}`);
    const issuer = named(SETTINGS.issuer);
    if (issuer !== '' && !isRealm(issuer)) problems.push(`${SETTINGS.issuer}: a Keycloak realm's https address, ending in /realms/<realm>, is required`);
    const mcpClient = named(SETTINGS.mcpClient);
    if (mcpClient !== '' && !/^https:\/\/[^/]+\/.+/.test(mcpClient)) problems.push(`${SETTINGS.mcpClient}: the https address of the MCP host's client document is required`);
    return { core, edge, environment: environment as Environment, anchorFile, anchor, caFile, hosts: given.hosts, issuer, mcpClient };
}

/**
 * The settings the environment names, or every problem with them: a rehearsal never starts on a guess. `cleaning` for a clean-up of its own,
 * which takes the folder of the run it cleans up after, its ledger in it, where a run takes one that is not there yet.
 */
export function settingsOf(env: NodeJS.ProcessEnv, cleaning = false): RehearsalSettings {
    const problems: string[] = [];
    const { named, file } = readerOf(env, problems);
    const cap = (name: string, least: number): number => {
        const value = named(name);
        const given = /^\d+$/.test(value) ? Number(value) : Number.NaN;
        if (value !== '' && (!isCap(given) || given < least)) problems.push(`${name}: a whole number of calls is required, ${least} or more: what a run spends at the least`);
        return given;
    };
    const place = placeOf(env, problems);
    const counter = named(SETTINGS.counter);
    if (counter !== '' && !isControl(counter)) problems.push(`${SETTINGS.counter}: the origin of the counter's control, no path, https or http on the loopback, is required`);
    const settings: RehearsalSettings = {
        ...place, appClient: named(SETTINGS.appClient), issuerClient: named(SETTINGS.issuerClient), issuerSecretFile: file(SETTINGS.issuerSecretFile, 'secret'),
        counter, caps: { model: cap(SETTINGS.capModel, LEAST.model), vectors: cap(SETTINGS.capVectors, LEAST.vectors) },
        python: file(SETTINGS.python, 'program'), out: named(SETTINGS.out), audit: file(SETTINGS.audit, 'program'),
    };
    if (settings.out !== '' && cleaning && !(isAbsolute(settings.out) && existsSync(join(settings.out, LEDGER_FILE)))) problems.push(`${SETTINGS.out}: the folder of the run to clean up after, its ${LEDGER_FILE} in it, is required`);
    if (settings.out !== '' && !cleaning && (!isAbsolute(settings.out) || existsSync(settings.out))) problems.push(`${SETTINGS.out}: an absolute path that does not exist yet is required`);
    if (problems.length > 0) throw new SettingsRefused(problems);
    return settings;
}
