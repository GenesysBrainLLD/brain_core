// What `gb account` calls the account service with, in this order: GB_ACCOUNT_TOKEN, a management key or an access token of the caller's;
// the file GB_CREDENTIALS names, its GB_ACCOUNT_TOKEN; the tokens `gb auth login` keeps in the keychain beside its session, in an item of
// their own. A PERSON'S ACCESS TOKEN LIVES MINUTES: it is renewed within a minute of its end by its refresh token, which the provider
// takes once and answers with the next, so one run renews at a time (the lock) and the next is stored before the access token beside it is
// used. A renewal the provider refuses, or whose answer the keychain did not take, is a new sign-in.

import { Secret, knowSecret, refusedHere, type AccountToken } from '../../../../packages/sdk/src/index.ts';
import { clockOf, type Context } from '../context.ts';
import { lockOf, unlockOf } from '../profile.ts';
import { CREDENTIALS_FILE, keychainItem, readCredentialFile, type Keychain } from '../store.ts';
import { inState, unwritable } from '../text.ts';
import { join } from 'node:path';
import { renewThroughProvider, type AccountTokens } from './authClient.ts';

/** The keychain's item of a profile's account tokens: its own, never the session's. */
export const accountTokensAccount = (profile: string): string => `${profile}/account`;

/** How long before its end an access token is renewed, in milliseconds. */
const RENEWED_BEFORE_MS = 60_000;

/** How long a run waits for another's renewal, and how often it looks. */
const RENEWAL_WAIT_MS = 15_000;
const RENEWAL_LOOK_MS = 200;

const signInAgain = (why: string) => refusedHere('restart_login', 'restart_login', 'The account sign-in has ended', why);

export async function readAccountTokens(keychain: Keychain | null, profile: string): Promise<AccountTokens | null> {
    const value = await keychain?.read(accountTokensAccount(profile)) ?? null;
    if (value === null) return null;
    let read: Partial<AccountTokens> | null = null;
    try {
        read = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Partial<AccountTokens> | null;
    } catch {
        read = null;
    }
    if (read?.format !== 'gb-account-tokens/1' || typeof read.access !== 'string' || typeof read.expiresAt !== 'number') {
        throw refusedHere('keychain_failed', 'none', 'The keychain holds an item of the CLI it cannot read', `the item ${keychainItem(accountTokensAccount(profile))}`);
    }
    knowSecret(read.access);
    if (typeof read.refresh === 'string') knowSecret(read.refresh);
    return read as AccountTokens;
}

export async function storeAccountTokens(keychain: Keychain, profile: string, tokens: AccountTokens): Promise<void> {
    await keychain.write(accountTokensAccount(profile), Buffer.from(JSON.stringify(tokens), 'utf8').toString('base64url'));
}

/** What a renewal needs of the world: the CLI's, or a suite's. */
export type Renewal = {
    readonly now: () => number;
    readonly sleep: (ms: number) => Promise<void>;
    readonly renew: (tokens: AccountTokens) => Promise<AccountTokens>;
    /** The profile's renewal taken for this run, and what gives it back; null while another holds it. */
    readonly lock: () => (() => void) | null;
};

/** The kept access token, renewed where it is about to end; null where none is kept. */
export async function keptAccountToken(keychain: Keychain | null, profile: string, { now, sleep, renew, lock }: Renewal): Promise<string | null> {
    const fresh = (tokens: AccountTokens) => tokens.expiresAt - now() > RENEWED_BEFORE_MS;
    for (let waited = 0; ; waited += RENEWAL_LOOK_MS) {
        const kept = await readAccountTokens(keychain, profile);
        if (kept === null || fresh(kept)) return kept?.access ?? null;
        if (kept.refresh === null) throw signInAgain('its access token ended, and the provider gave none to renew it with');
        const unlock = lock();
        if (unlock === null) {
            if (waited >= RENEWAL_WAIT_MS) throw signInAgain(`another run renews it, and did not end within ${RENEWAL_WAIT_MS / 1000} seconds`);
            await sleep(RENEWAL_LOOK_MS);
            continue;
        }
        try {
            // Read again under the lock: another run may have renewed it since, and its refresh token is taken once.
            const held = await readAccountTokens(keychain, profile);
            if (held === null || fresh(held)) return held?.access ?? null;
            const next = await renew(held);
            await storeAccountTokens(keychain!, profile, next);
            return next.access;
        } finally {
            unlock();
        }
    }
}

/** The account token of a run, or null where the caller has none: the SDK then refuses before any request. */
export async function accountTokenOf(ctx: Context): Promise<AccountToken | null> {
    const { env } = ctx.io;
    if (env.GB_ACCOUNT_TOKEN !== undefined && env.GB_ACCOUNT_TOKEN !== '') return new Secret(env.GB_ACCOUNT_TOKEN);
    if (env.GB_CREDENTIALS !== undefined && env.GB_CREDENTIALS !== '') {
        const { GB_ACCOUNT_TOKEN: given } = readCredentialFile(env.GB_CREDENTIALS, CREDENTIALS_FILE);
        return given === undefined || given === '' ? null : new Secret(given);
    }
    const now = clockOf(env);
    const path = join(ctx.places.state, `account-${ctx.profileName}.lock`);
    const refused = unwritable(inState('account-<profile>.lock'));
    const token = await keptAccountToken(ctx.keychain, ctx.profileName, {
        now, sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
        renew: (tokens) => renewThroughProvider({ issuer: ctx.profile.issuer, clientId: ctx.profile.clientId, tokens, now }),
        lock: () => {
            const own = lockOf(path, refused);
            return own === null ? null : () => unlockOf(path, own);
        },
    });
    return token === null ? null : new Secret(token);
}
