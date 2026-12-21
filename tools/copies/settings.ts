// The copies' settings, from the environment the installation gives the database's pod (deploy/copies, deploy/restore): the place, a bucket
// by its endpoint, region and credentials or a mounted folder; the recipient copies are made for, or the key that reads them; how long they
// are kept; and what of the installation's folder no copy holds. A setting absent, empty or malformed is refused by its name and a closed
// reason, never by its value (SettingRefused); a file's as the core's are (packages/masker-wire/src/settingFiles.ts).

import { SettingRefused, settingFileText } from '../../packages/masker-wire/src/settingFiles.ts';
import { identityOf, recipientOf, type Identity, type Recipient } from './age.ts';
import { bucketPlace, folderPlace, type Place } from './place.ts';
import type { Credentials } from './s3.ts';

export const NAMES = {
    place: 'GENESYSBRAIN_COPIES_PLACE',
    endpoint: 'GENESYSBRAIN_COPIES_S3_ENDPOINT',
    region: 'GENESYSBRAIN_COPIES_S3_REGION',
    pathStyle: 'GENESYSBRAIN_COPIES_S3_PATH_STYLE',
    credentials: 'GENESYSBRAIN_COPIES_S3_CREDENTIALS_FILE',
    ca: 'GENESYSBRAIN_COPIES_S3_CA_FILE',
    recipient: 'GENESYSBRAIN_COPIES_RECIPIENT_FILE',
    key: 'GENESYSBRAIN_COPIES_KEY_FILE',
    keptDays: 'GENESYSBRAIN_COPIES_KEPT_DAYS',
    leavesOut: 'GENESYSBRAIN_COPIES_FOLDER_LEAVES_OUT',
    profile: 'GENESYSBRAIN_COPIES_S3_PROFILE',
    restoreDatabaseUrl: 'GENESYSBRAIN_RESTORE_DATABASE_URL_FILE',
} as const;

/** The days a copy is kept where the installation names none in NAMES.keptDays: thirty. */
export const KEPT_DAYS = 30;

type Env = Readonly<Record<string, string | undefined>>;
const given = (env: Env, name: string): string | null => (env[name] === undefined || env[name] === '' ? null : env[name] as string);
const required = (env: Env, name: string): string => {
    const value = given(env, name);
    if (value === null) throw new SettingRefused<'missing'>(name, 'missing');
    return value;
};

/** A file's text a setting names, refused where it is absent. */
function fileText(env: Env, name: string, kind: 'secret' | 'public'): string {
    const text = settingFileText(name, required(env, name), kind);
    if (text === null) throw new SettingRefused(name, 'unreadable');
    return text;
}

/** A profile of an AWS credentials file, `[default]` where none is named: its key's id and secret, and a session's token where it holds one. */
export function credentialsOf(text: string, name: string, profile = 'default'): Credentials {
    const values = new Map<string, string>();
    let section: string | null = null;
    for (const line of text.split(/\r?\n/)) {
        const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
        const entry = /^\s*([A-Za-z_]+)\s*=\s*(\S+)\s*$/.exec(line);
        if (header !== null) section = (header[1] as string).trim();
        else if (entry !== null && section === profile) values.set((entry[1] as string).toLowerCase(), entry[2] as string);
    }
    const accessKeyId = values.get('aws_access_key_id');
    const secretAccessKey = values.get('aws_secret_access_key');
    if (accessKeyId === undefined || secretAccessKey === undefined) throw new SettingRefused(name, 'malformed');
    return { accessKeyId, secretAccessKey, sessionToken: values.get('aws_session_token') ?? null };
}

/** The credentials' profile the settings name, `default` where none; a name of 64 characters at most, a bound of our own, fixed in the code. */
function profileOf(env: Env): string {
    const profile = given(env, NAMES.profile) ?? 'default';
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(profile)) throw new SettingRefused(NAMES.profile, 'malformed');
    return profile;
}

/**
 * libpq's environment for the database a URL file names: its server, port -- libpq's default, 5432, where the URL names none --, user,
 * password and database, so that no argument carries them.
 */
export function databaseOf(env: Env, name: string = NAMES.restoreDatabaseUrl): Readonly<Record<string, string>> {
    const text = fileText(env, name, 'secret').trim();
    let url: URL;
    try {
        url = new URL(text);
    } catch {
        throw new SettingRefused(name, 'malformed');
    }
    const database = decodeURIComponent(url.pathname.slice(1));
    if (!/^postgres(ql)?:$/.test(url.protocol) || url.hostname === '' || url.username === '' || database === '' || url.search !== '') {
        throw new SettingRefused(name, 'malformed');
    }
    return { PGHOST: url.hostname.replace(/^\[|\]$/g, ''), PGPORT: url.port === '' ? '5432' : url.port, PGUSER: decodeURIComponent(url.username),
        PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: database };
}

/**
 * The place the settings name, opened: a bucket by a name of S3's rule, 3 to 63 characters, and a region of 40 at most, a bound of our own,
 * fixed in the code; or a folder by its absolute path, through no `..`.
 */
export function placeOf(env: Env): Place {
    const place = required(env, NAMES.place);
    const s3 = /^s3:\/\/([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])(?:\/(.*))?$/.exec(place);
    const prefixOf = (text: string): string => (text === '' || text.endsWith('/') ? text : `${text}/`);
    if (s3 !== null) {
        let endpoint: URL;
        try {
            endpoint = new URL(required(env, NAMES.endpoint));
        } catch {
            throw new SettingRefused(NAMES.endpoint, 'malformed');
        }
        if (endpoint.protocol !== 'https:' || endpoint.pathname !== '/' || endpoint.search !== '' || endpoint.username !== '') throw new SettingRefused(NAMES.endpoint, 'malformed');
        const pathStyle = given(env, NAMES.pathStyle) ?? 'false';
        if (pathStyle !== 'true' && pathStyle !== 'false') throw new SettingRefused(NAMES.pathStyle, 'malformed');
        const region = required(env, NAMES.region);
        if (!/^[a-z0-9-]{1,40}$/.test(region)) throw new SettingRefused(NAMES.region, 'malformed');
        return bucketPlace({
            endpoint, region, bucket: s3[1] as string, pathStyle: pathStyle === 'true',
            credentials: credentialsOf(fileText(env, NAMES.credentials, 'secret'), NAMES.credentials, profileOf(env)),
            ca: given(env, NAMES.ca) === null ? null : fileText(env, NAMES.ca, 'public'),
        }, prefixOf(s3[2] ?? ''));
    }
    if (place.startsWith('/') && !place.split('/').includes('..')) return folderPlace(place, '');
    throw new SettingRefused(NAMES.place, 'malformed');
}

/** The recipient copies are made for. */
export function recipientFrom(env: Env): Recipient {
    try {
        return recipientOf(fileText(env, NAMES.recipient, 'public'));
    } catch (error) {
        throw error instanceof SettingRefused ? error : new SettingRefused(NAMES.recipient, 'malformed');
    }
}

/** The key that reads them, the restore's alone. */
export function identityFrom(env: Env): Identity {
    try {
        return identityOf(fileText(env, NAMES.key, 'secret'));
    } catch (error) {
        throw error instanceof SettingRefused ? error : new SettingRefused(NAMES.key, 'malformed');
    }
}

/** The days a copy is kept: the installation's, 1 to 9999 -- a bound of our own, fixed in the code --, 30 where it names none. */
export function keptDaysOf(env: Env): number {
    const text = given(env, NAMES.keptDays);
    if (text === null) return KEPT_DAYS;
    if (!/^[1-9][0-9]{0,3}$/.test(text)) throw new SettingRefused(NAMES.keptDays, 'malformed');
    return Number(text);
}

/** What no folder's copy holds whatever the settings name: the model provider's key where the installation's folder keeps it (deploy/example). */
export const ALWAYS_LEFT_OUT = Object.freeze(['secrets/model-key']);

/**
 * The paths of the installation's folder no copy holds, relative to it, as the settings list them, comma by comma: each as the folder's
 * archive names it, `.` and repeated slashes taken out; one absolute, through `..`, or naming the folder itself, refused.
 */
export function leavesOutOf(env: Env): string[] {
    const listed = (given(env, NAMES.leavesOut) ?? '').split(',').map((p) => p.trim()).filter((p) => p !== '');
    const paths = listed.map((path) => {
        const parts = path.split('/').filter((part) => part !== '' && part !== '.');
        if (path.startsWith('/') || parts.includes('..') || parts.length === 0) throw new SettingRefused(NAMES.leavesOut, 'malformed');
        return parts.join('/');
    });
    return [...new Set([...ALWAYS_LEFT_OUT, ...paths])];
}
