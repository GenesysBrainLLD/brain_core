// How the core's processes read their configuration: once, at the start, from the environment and its file, each setting held to what it
// must be before anything listens or connects, the first one missing or wrong refused by its name and a closed reason (names.ts), never by
// a value. A SECRET IS A FILE'S TEXT -- the database's address, the channel's key, the tickets' key, the models' key, the secret of this
// service's client at the identity provider --, refused where it is a link or another user may read it, as the masker refuses its own
// (packages/masker-wire, settingFiles.ts); and so is the environment's own file. ANOTHER'S is refused too, where the setting itself tells:
// a database's address of another role, a certificate of another service, a key of another certificate, an issuer that is none of the
// public origins; and the channel's chain where a handshake would refuse it, a certificate out of its dates among them.

import { isIP } from 'node:net';
import type { CertificateDocument } from '../../../../packages/anchor/src/index.ts';
import {
    AuthServerConfigurationError, defineProviderSignInEndpoints, oidcVerifierConfigurationFromEnvironment, type OidcVerifierConfiguration, type ProviderSignInEndpoints,
} from '../../../../packages/auth-server/src/index.ts';
import { connectDatabase, type DatabaseHandle, type StatementPolicy } from '../../../../packages/db/src/index.ts';
import { SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { heldToItsHandshake, settingFileText, tlsIdentity } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { SettingRefused as ModelSettingRefused, baseUrlOf, type ModelSettings } from '../../../../packages/model-client/src/index.ts';
import { originProblem } from '../../../../packages/seal/src/index.ts';
import { SURFACE } from '../../../../packages/surface/src/index.ts';
import type { AccountService } from '../accounts/client.ts';
import { inUtc } from '../http/server.ts';
import type { MaskerChannelOptions } from '../masker/channel.ts';
import { readModels } from '../model/policy.ts';
import { secretFileLine } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { CORE_SETTINGS, IDENTITY_SECRET, IDENTITY_SETTINGS, SCHEMA_SETTINGS, SERVICE_ROLE, StartRefused, ZONE } from './names.ts';

export type Environment = Readonly<Record<string, string | undefined>>;

/** A process's pool, unless its setting says another size: ten connections, the deploy's to size. */
export const POOL_SIZE = 10;

/** The largest pool a setting may ask for: past it, a mistake. */
const POOL_SIZE_MOST = 1_000;

/** The least a tickets' key holds, as the composition holds it (createCoreListeners): the suite holds the two to one number. */
export const TICKET_KEY_LEAST_BYTES = 32;

const DEFAULT_HOST = '127.0.0.1';

/** Where this service's own callback is, under the authorization server's issuer: the declaration's path. */
const CALLBACK_PATH = String(SURFACE.operations.find((operation) => operation.operationId === 'oauthCallback')?.path);

export type ListenSettings = { readonly host: string; readonly port: number };

/** What both processes read. */
export type CoreSettings = {
    readonly database: { readonly url: string; readonly max: number };
    /** The core's channel to the masker: its origin, and the core's mTLS identity, which its internal listener presents too. */
    readonly channel: MaskerChannelOptions;
    readonly models: ModelSettings;
    /** The key a change row's owner is derived under (repositories/changeOwners.ts): the API reads the rows by it, the worker writes and erases them. */
    readonly ownerKey: Uint8Array;
    /** The account service this installation answers to, its address and this core's credential there: none, and the account port is off (accounts/client.ts). */
    readonly accounts: AccountService | null;
};

/** What the API reads besides. */
export type ApiSettings = CoreSettings & {
    readonly public: ListenSettings;
    readonly internal: ListenSettings;
    readonly publicOrigins: readonly string[];
    /** The address the account service's own API answers people at, told to the clients by the core's description (http/surface.ts); null, and they are told of none. */
    readonly accountsPublicUrl: string | null;
    readonly maskerCertificates: CertificateDocument;
    readonly ticketKey: Uint8Array;
    /** The ticket key before its last routine rotation, which opens a follower's cursor sealed under it (http/feedCursor.ts); none where none is kept. */
    readonly ticketKeyPrevious: Uint8Array | null;
    readonly identity: { readonly provider: OidcVerifierConfiguration; readonly signIn: ProviderSignInEndpoints };
    readonly authorization: { readonly issuer: string; readonly resource: string };
};

/** A setting's value, none for an empty one: a name with nothing after it, as the example file holds every name, says nothing. */
function given(environment: Environment, name: string): string | null {
    const value = environment[name];
    return typeof value === 'string' && value !== '' ? value : null;
}

function required(environment: Environment, name: string): string {
    const value = given(environment, name);
    if (value === null) throw new StartRefused(name, 'missing');
    return value;
}

/** A whole number, `absent` where the setting says nothing and has a default. */
function whole(environment: Environment, name: string, least: number, most: number, absent: number | null = null): number {
    const value = absent === null ? required(environment, name) : given(environment, name) ?? String(absent);
    if (!/^[0-9]{1,10}$/.test(value)) throw new StartRefused(name, 'not_a_whole_number');
    const number = Number(value);
    if (number < least || number > most) throw new StartRefused(name, 'out_of_range');
    return number;
}

/** The text of the public file a setting names (packages/masker-wire, settingFileText), one that is not there refused. */
function fileText(environment: Environment, name: string): string {
    const text = settingFileText(name, required(environment, name), 'public');
    if (text === null) throw new StartRefused(name, 'unreadable');
    return text;
}

/** A secret's one line (packages/masker-wire, settingFiles.ts, secretFileLine). */
const secretLine = (environment: Environment, name: string): string => secretFileLine(name, environment[name]);

/** A URL as a setting may give one, or its refusal. */
function urlOf(name: string, text: string): URL {
    try {
        return new URL(text);
    } catch {
        throw new StartRefused(name, 'malformed');
    }
}

/** A Postgres server's address of one database as a setting gives one, parsed: postgres or postgresql, a database named; or its refusal. */
function postgresUrlOf(name: string, text: string): URL {
    const parsed = urlOf(name, text);
    if ((parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') || parsed.pathname.length < 2) throw new StartRefused(name, 'malformed');
    return parsed;
}

/** The core's database as its settings give it, and its address parsed, the service's role its user. */
function readDatabaseParsed(environment: Environment): { readonly database: CoreSettings['database']; readonly parsed: URL } {
    const name = CORE_SETTINGS.databaseUrlFile;
    const url = secretLine(environment, name);
    const parsed = postgresUrlOf(name, url);
    if (parsed.username !== SERVICE_ROLE) throw new StartRefused(name, 'another_role');
    return { database: { url, max: whole(environment, CORE_SETTINGS.poolSize, 1, POOL_SIZE_MOST, POOL_SIZE) }, parsed };
}

function readDatabase(environment: Environment): CoreSettings['database'] {
    return readDatabaseParsed(environment).database;
}

/** The core's mTLS identity, as the masker's is judged (packages/masker-wire, tlsIdentity): its certificate the core's own. */
function readChannelTls(environment: Environment): MaskerChannelOptions['tls'] {
    const named = (setting: string) => ({ setting, path: required(environment, setting) });
    return tlsIdentity({ cert: named(CORE_SETTINGS.tlsCertFile), key: named(CORE_SETTINGS.tlsKeyFile), ca: named(CORE_SETTINGS.tlsCaFile) }, SERVICE_IDENTITY.core);
}

/** The channel's identity held to the handshake its peer will make, made with itself at the start (packages/masker-wire, heldToItsHandshake). */
export const heldChannel = (settings: CoreSettings): Promise<void> => heldToItsHandshake(settings.channel.tls, CORE_SETTINGS.tlsCertFile);

function readChannel(environment: Environment): MaskerChannelOptions {
    const name = CORE_SETTINGS.maskerOrigin;
    const origin = required(environment, name);
    const url = urlOf(name, origin);
    if (url.protocol !== 'https:') throw new StartRefused(name, 'not_https');
    if (url.origin !== origin) throw new StartRefused(name, 'not_an_origin');
    return { origin, tls: readChannelTls(environment) };
}

/** An address of the account service, `name`'s, held as the models' is (packages/model-client, baseUrlOf). */
function accountAddress(name: string, address: string): string {
    try {
        return baseUrlOf(address, name);
    } catch (error) {
        // The models' client refuses by a class of its own, as readModels finds it.
        throw error instanceof ModelSettingRefused ? new StartRefused(error.setting, error.reason) : error;
    }
}

/**
 * The address the account service's own API answers people at, or null for one the clients are told nothing of. As it is given, byte for
 * byte, since a client asks its sign-in for exactly it (RFC 8707): one a URL's parser would write otherwise is refused, a last slash
 * aside. Told only where the core answers to the service: alone, it is refused by the name of the address missing.
 */
function readAccountsPublicUrl(environment: Environment, accounts: AccountService | null): string | null {
    const { accountsUrl, accountsPublicUrl } = CORE_SETTINGS;
    const address = given(environment, accountsPublicUrl);
    if (address === null) return null;
    if (accounts === null) throw new StartRefused(accountsUrl, 'missing');
    const parsed = accountAddress(accountsPublicUrl, address);
    if (parsed !== address && parsed !== `${address}/`) throw new StartRefused(accountsPublicUrl, 'malformed');
    return address;
}

/** The account service's address and this core's credential there, held as the models' are: both or neither, the one missing refused by its name. */
function readAccounts(environment: Environment): AccountService | null {
    const { accountsUrl, accountsKeyFile } = CORE_SETTINGS;
    if (given(environment, accountsUrl) === null && given(environment, accountsKeyFile) === null) return null;
    const baseUrl = accountAddress(accountsUrl, required(environment, accountsUrl));
    const key = secretLine(environment, accountsKeyFile);
    // The key goes into a header as it is, as the models' does.
    if (!/^[\x21-\x7e]{1,1024}$/.test(key)) throw new StartRefused(accountsKeyFile, 'malformed');
    return Object.freeze({ baseUrl, key });
}

function readShared(environment: Environment): CoreSettings {
    if (!inUtc()) throw new StartRefused(ZONE, 'not_utc');
    const database = readDatabase(environment);
    const channel = readChannel(environment);
    return { database, channel, models: readModels(environment), ownerKey: readKey(environment, CORE_SETTINGS.ownerKeyFile), accounts: readAccounts(environment) };
}

function readListen(environment: Environment, hostName: string, portName: string): ListenSettings {
    const host = given(environment, hostName) ?? DEFAULT_HOST;
    if (isIP(host) === 0) throw new StartRefused(hostName, 'not_an_address');
    return { host, port: whole(environment, portName, 0, 65_535) };
}

function readPublicOrigins(environment: Environment): readonly string[] {
    const name = CORE_SETTINGS.publicOrigins;
    const origins = required(environment, name).split(',').map((origin) => origin.trim());
    if (origins.some((origin) => originProblem(origin) !== null)) throw new StartRefused(name, 'not_an_origin');
    if (new Set(origins).size !== origins.length) throw new StartRefused(name, 'repeated');
    return Object.freeze(origins);
}

/** The masker's certificates, the deploy's document: its shape is the route's that serves it (services/core/src/http/certificatesRoute.ts). */
function readCertificates(environment: Environment): CertificateDocument {
    const name = CORE_SETTINGS.maskerCertificatesFile;
    const text = fileText(environment, name);
    try {
        return JSON.parse(text) as CertificateDocument;
    } catch {
        throw new StartRefused(name, 'malformed');
    }
}

/** A key of the core's, `name`'s, in base64url on its file's one line: the edge's admission tickets', the one before it, the change rows' owners'. */
function readKey(environment: Environment, name: string): Uint8Array {
    const text = secretLine(environment, name);
    if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new StartRefused(name, 'malformed');
    const key = Buffer.from(text, 'base64url');
    if (key.length < TICKET_KEY_LEAST_BYTES) throw new StartRefused(name, 'too_short');
    return key;
}

function readAuthorization(environment: Environment, publicOrigins: readonly string[]): ApiSettings['authorization'] {
    const { authorizationIssuer, authorizationResource } = CORE_SETTINGS;
    const issuer = required(environment, authorizationIssuer);
    if (!publicOrigins.includes(issuer)) throw new StartRefused(authorizationIssuer, 'another_origin');
    const resource = required(environment, authorizationResource);
    const url = urlOf(authorizationResource, resource);
    if (url.protocol !== 'https:') throw new StartRefused(authorizationResource, 'not_https');
    if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '' || url.pathname === '/' || url.href !== resource) throw new StartRefused(authorizationResource, 'malformed');
    return { issuer, resource };
}

/** The setting a refusal of the identity port's names, by the field refused: the port's variable, named or by what it fills, the secret's file, or the sign-in's. */
const IDENTITY_FIELDS: Readonly<Record<string, string>> = {
    ...IDENTITY_SETTINGS, [IDENTITY_SECRET]: CORE_SETTINGS.identityClientSecretFile,
    authorizationUri: CORE_SETTINGS.identityAuthorizationUri, userStateUriTemplate: CORE_SETTINGS.identityUserStateUriTemplate,
};

/** The identity port's configuration, its secret its file's, and the sign-in's addresses, this service's callback under its issuer. */
function readIdentity(environment: Environment, issuer: string): ApiSettings['identity'] {
    const { clockSkewSeconds, keySetFreshSeconds, keySetRefetchCooldownSeconds, maxTokenAgeSeconds, ...strings } = IDENTITY_SETTINGS;
    const bounds = [clockSkewSeconds, keySetFreshSeconds, keySetRefetchCooldownSeconds, maxTokenAgeSeconds];
    const read = Object.fromEntries([...Object.values(strings).map((name) => [name, required(environment, name)]), ...bounds.map((name) => [name, environment[name]])]);
    const secret = secretLine(environment, CORE_SETTINGS.identityClientSecretFile);
    const authorizationUri = required(environment, CORE_SETTINGS.identityAuthorizationUri);
    const userStateUriTemplate = required(environment, CORE_SETTINGS.identityUserStateUriTemplate);
    try {
        return {
            provider: oidcVerifierConfigurationFromEnvironment({ ...read, [IDENTITY_SECRET]: secret }),
            signIn: defineProviderSignInEndpoints({ authorizationUri, redirectUri: `${issuer}${CALLBACK_PATH}`, userStateUriTemplate }),
        };
    } catch (error) {
        throw error instanceof AuthServerConfigurationError ? new StartRefused(IDENTITY_FIELDS[error.field] ?? error.field, 'malformed') : error;
    }
}

/** The pool a process connects with, no connection opened yet; or its address refused, which the client reads whole: what it sets itself (packages/db), what it cannot read. */
export function connectPool(database: CoreSettings['database']): DatabaseHandle {
    try {
        return connectDatabase(database.url, { max: database.max });
    } catch {
        throw new StartRefused(CORE_SETTINGS.databaseUrlFile, 'malformed');
    }
}

/**
 * A client of one connection for the maintenance beside the pool -- the upkeep's rebuilds and vacuums --, under the pool's policy: its own
 * bounds set on its session before each run (repositories/upkeep.ts, boundMaintenance), since a pooler counts a session's settings as it
 * started (deploy/kubernetes/pooler.ini); never ended for its age, a run's statements on the session that holds them. Its address refused as the pool's.
 */
export function connectMaintenance(database: CoreSettings['database']): DatabaseHandle {
    try {
        return connectDatabase(database.url, { max: 1, ageless: true });
    } catch {
        throw new StartRefused(CORE_SETTINGS.databaseUrlFile, 'malformed');
    }
}

/** The schema's step's settings: the installer's address and the core's, of one database, the core's password the service's own. */
export type SchemaSettings = { readonly installer: string; readonly database: string; readonly servicePassword: string };

/** The schema's step's settings, or StartRefused by the first one missing or wrong. */
export function readSchemaSettings(environment: Environment): SchemaSettings {
    if (!inUtc()) throw new StartRefused(ZONE, 'not_utc');
    const core = readDatabaseParsed(environment).parsed;
    const name = SCHEMA_SETTINGS.installerUrlFile;
    const installer = secretLine(environment, name);
    // One database, named alike by the two: the core's address may be a pooler's, the installer's the server's own.
    if (postgresUrlOf(name, installer).pathname !== core.pathname) throw new StartRefused(name, 'another_database');
    return { installer, database: core.pathname.slice(1), servicePassword: decodeURIComponent(core.password) };
}

/** The worker's settings, or StartRefused by the first one missing or wrong. */
export function readWorkerSettings(environment: Environment): CoreSettings {
    return readShared(environment);
}

/** The API's settings, or StartRefused by the first one missing or wrong. */
export function readApiSettings(environment: Environment): ApiSettings {
    const shared = readShared(environment);
    const publicListen = readListen(environment, CORE_SETTINGS.publicHost, CORE_SETTINGS.publicPort);
    const internal = readListen(environment, CORE_SETTINGS.internalHost, CORE_SETTINGS.internalPort);
    if (internal.port !== 0 && internal.port === publicListen.port) throw new StartRefused(CORE_SETTINGS.internalPort, 'same_port');
    const publicOrigins = readPublicOrigins(environment);
    const authorization = readAuthorization(environment, publicOrigins);
    return {
        ...shared, public: publicListen, internal, publicOrigins, accountsPublicUrl: readAccountsPublicUrl(environment, shared.accounts), maskerCertificates: readCertificates(environment), ticketKey: readKey(environment, CORE_SETTINGS.ticketKeyFile),
        ticketKeyPrevious: given(environment, CORE_SETTINGS.ticketKeyPreviousFile) === null ? null : readKey(environment, CORE_SETTINGS.ticketKeyPreviousFile),
        authorization, identity: readIdentity(environment, authorization.issuer),
    };
}
