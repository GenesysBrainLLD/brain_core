// The settings of the core's processes, the API's, the worker's and the schema's step's, by their names, and the closed reasons a
// start is refused with: what the line of a refused start holds (services/core/src/log/events.ts) and what reads them (settings.ts; here,
// their file, which the command that turns the product on reads too, tools/product/up.ts). ONE
// NAME A SETTING: the models' are their client's (packages/model-client, MODEL_SETTINGS) and the identity provider's the port's
// (packages/auth-server, CONFIGURATION_ENVIRONMENT), but for the models' key and the client's secret, each a file's here as every secret
// is. Each is said once, with what it is for, in .env.example.

import { closeSync } from 'node:fs';
import { CONFIGURATION_ENVIRONMENT } from '../../../../packages/auth-server/src/index.ts';
import { OWNED_FAILURES } from '../../../../packages/line-writer/src/index.ts';
import { FILE_REASONS, SettingRefused, judgedFile } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { MODEL_SETTINGS, modelSettingNames } from '../../../../packages/model-client/src/index.ts';
import { CORE_PURPOSES } from '../model/ports.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';

export const PROCESSES = Object.freeze(['api', 'worker', 'schema'] as const);
export type ProcessName = typeof PROCESSES[number];

/** The role the core's processes connect as, which owns nothing (services/core/db/grants.sql). */
export const SERVICE_ROLE = 'svc_core';

/** The names of the core's own settings. Both processes read the first group, the API alone the second. */
export const CORE_SETTINGS = Object.freeze({
    databaseUrlFile: 'GENESYSBRAIN_CORE_DATABASE_URL_FILE',
    poolSize: 'GENESYSBRAIN_CORE_POOL_SIZE',
    tlsCertFile: 'GENESYSBRAIN_CORE_TLS_CERT_FILE',
    tlsKeyFile: 'GENESYSBRAIN_CORE_TLS_KEY_FILE',
    tlsCaFile: 'GENESYSBRAIN_CORE_TLS_CA_FILE',
    maskerOrigin: 'GENESYSBRAIN_CORE_MASKER_ORIGIN',
    modelKeyFile: 'OPENAI_API_KEY_FILE',
    ownerKeyFile: 'GENESYSBRAIN_CORE_OWNER_KEY_FILE',
    accountsUrl: 'GENESYSBRAIN_ACCOUNTS_URL',
    accountsKeyFile: 'GENESYSBRAIN_ACCOUNTS_KEY_FILE',

    publicHost: 'GENESYSBRAIN_CORE_PUBLIC_HOST',
    publicPort: 'GENESYSBRAIN_CORE_PUBLIC_PORT',
    internalHost: 'GENESYSBRAIN_CORE_INTERNAL_HOST',
    internalPort: 'GENESYSBRAIN_CORE_INTERNAL_PORT',
    publicOrigins: 'GENESYSBRAIN_CORE_PUBLIC_ORIGINS',
    accountsPublicUrl: 'GENESYSBRAIN_ACCOUNTS_PUBLIC_URL',
    maskerCertificatesFile: 'GENESYSBRAIN_CORE_MASKER_CERTIFICATES_FILE',
    ticketKeyFile: 'GENESYSBRAIN_CORE_TICKET_KEY_FILE',
    ticketKeyPreviousFile: 'GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE',
    authorizationIssuer: 'GENESYSBRAIN_CORE_AUTHORIZATION_ISSUER',
    authorizationResource: 'GENESYSBRAIN_CORE_AUTHORIZATION_RESOURCE',
    identityClientSecretFile: 'GENESYSBRAIN_OIDC_CLIENT_SECRET_FILE',
    identityAuthorizationUri: 'GENESYSBRAIN_OIDC_AUTHORIZATION_URI',
    identityUserStateUriTemplate: 'GENESYSBRAIN_OIDC_USER_STATE_URI_TEMPLATE',
} as const);

/** The schema's step's own setting, the address of the role that installs and evolves the schema, a secret's file (schema.ts). */
export const SCHEMA_SETTINGS = Object.freeze({ installerUrlFile: 'GENESYSBRAIN_SCHEMA_DATABASE_URL_FILE' } as const);

/** The environment's file, beside the environment: what a refusal of it names. */
export const ENVIRONMENT_FILE = '.env';

/** The variable that sets the process's zone, which is UTC (services/core/src/http/server.ts). */
export const ZONE = 'TZ';

const { clientSecret, ...IDENTITY_SETTINGS } = CONFIGURATION_ENVIRONMENT;

/** The port's names for what the core reads of the environment, its secret's aside. */
export { IDENTITY_SETTINGS };

/** The name the port reads the secret under: never the environment's, always the file's. */
export const IDENTITY_SECRET = clientSecret;

/** The client's names for what a start reads of the environment for the models, their key's aside: its purposes' and the embeddings'. */
export const MODEL_NAMES = modelSettingNames({ purposes: CORE_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });

/** The name the client reads the key under: never the environment's, always the file's (CORE_SETTINGS.modelKeyFile). */
export const MODEL_KEY = MODEL_SETTINGS.apiKey;

/** Every setting a start may be refused by. */
export const SETTING_NAMES: readonly string[] = Object.freeze([
    ...Object.values(CORE_SETTINGS), ...Object.values(IDENTITY_SETTINGS), ...MODEL_NAMES, ...Object.values(SCHEMA_SETTINGS), ENVIRONMENT_FILE, ZONE,
]);

/** Why a setting is refused: nothing a value held. A file's reasons are the judgment's both services share, the models' their client's. */
export const START_REASONS = Object.freeze([
    ...FILE_REASONS, 'missing', 'out_of_range', 'not_utc', 'not_an_address', 'not_an_origin', 'repeated', 'too_short', 'another_role', 'another_origin',
    'same_port', 'address_in_use', 'address_refused', 'not_a_url', 'not_https', 'unusable_port', 'not_a_model', 'wrong_surface', 'not_the_space',
    'not_the_columns', 'too_wide', 'not_a_whole_number', 'not_on_or_off', 'not_a_header_name', 'reserved_header', 'same_header', 'not_a_name', 'not_a_policy',
    'another_database',
] as const);
export type StartReason = typeof START_REASONS[number];

/** The signals a process is told to stop with, as every service's process owns them. */
export { STOP_SIGNALS, type StopSignal } from '../../../../packages/line-writer/src/index.ts';

/** Why a process ended on its own: a start that failed past its settings, or what the process owns, an error nothing caught, a stdout gone, an end past its bound. */
export const PROCESS_FAILURES = Object.freeze(['start', ...OWNED_FAILURES] as const);

/** A setting missing or wrong: its name and why, never what it held; the one class a refusal is, its file's (packages/masker-wire, settingFiles.ts) among them. */
export const StartRefused: new (setting: string, reason: StartReason) => SettingRefused<StartReason> = SettingRefused;


/** The environment's file read into the process's environment, a variable it holds already keeping its value: a secret's file; where there is none, refused if it was named. */
export function readEnvironmentFile(path: string, named: boolean): void {
    const descriptor = judgedFile(ENVIRONMENT_FILE, path, 'secret');
    if (descriptor === null) {
        if (named) throw new StartRefused(ENVIRONMENT_FILE, 'unreadable');
        return;
    }
    try {
        // Node's own reader, handed the descriptor judged: what it reads is that file, never one put at the path since.
        process.loadEnvFile(`/dev/fd/${descriptor}`);
    } catch {
        throw new StartRefused(ENVIRONMENT_FILE, 'unreadable');
    } finally {
        closeSync(descriptor);
    }
}
