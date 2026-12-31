// The administrator's session `gb --admin` keeps in the system's keychain, for the 15 minutes the core gives it and never past them: the
// command after the one that signed in takes it up with no browser. WHAT IT COSTS: for those minutes whoever reads the person's keychain can
// act as the administrator, as whoever reads it acts as the person with the data plane's session; `--no-keep` keeps none and takes none up.
// AN ITEM A SESSION: each under a service of its profile's own, `genesysbrain/<profile>/admin-session`, and an account made of its bearer, for
// a keychain's tool writes over an item and removes one by those two names alone, holding it to no value (measured on `security`). So two
// commands that sign in at once keep two items, neither written over; what a command takes away is the item of the session it read, never one
// another command kept since; and whoever ends the sessions ends each that the keychain gives until it gives none.
// WHAT IS TAKEN UP: an item of the CLI's form, an administrator's session, of this profile's endpoint, before its end; any other is never sent
// to anyone and is taken away. The end is this machine's clock's to read and the core's to say: one the core takes no more is taken away by
// whoever calls, who takes up another that is kept, or signs in again (commands/auth.ts, signsInAgain). No command but `gb --admin`'s takes
// one up: `gb auth logout` and `gb auth login` read it to end it, a sign-in one of another person's alone, and `gb auth status` to say it.

import { createHash } from 'node:crypto';
import { GenesysBrainError, refusedHere, type Credential } from '../../../packages/sdk/src/index.ts';
import { clientOf, clockOf, credentialOf, instantOf, type Context } from './context.ts';
import { failureSaid, printDiagnostic } from './output.ts';
import type { Profile } from './profile.ts';
import { KEYCHAIN_SERVICE, storeInKeychain, systemKeychain, type ServiceKeychain, type StoredCredential } from './store.ts';

/** An administrator's session as its item holds it: the endpoint it is of beside what a session's item holds, a profile's name taking another with --force. */
type AdminItem = StoredCredential & { readonly kind: 'session'; readonly use: 'admin'; readonly expiresAt: string; readonly endpoint: string };

/** A session the keychain keeps: its end, whose it is (context.ts, personOf), the account that names its item, and the credential a command calls with, its key one no code can take out again. */
type Kept = { readonly until: string; readonly person: string; readonly account: string; readonly credential: Credential };

/** A bearer a request's header can carry: what no request can send would stand in the keychain unanswered, and in the way of every command. */
const SENT = /^(?=.{1,4096}$)[A-Za-z0-9._~+/-]+=*$/;

/** What a sign-in for the administrator hands its keeper. */
export type AdminSession = { readonly bearer: string; readonly clientKey: string; readonly person: string; readonly expiresAt: unknown };

/** The credentials of this process that the keychain keeps, each by its item's account: the others are this process's alone. */
const KEPT = new WeakMap<Credential, string>();

/** The sessions the core took no more in this process, each by its item's account: none is taken up again, whatever the keychain still gives. */
const ENDED = new Set<string>();

/** Whether `credential` is a session the keychain keeps, which is left to its end, never closed with the process that called with it. */
export const isKept = (credential: Credential): boolean => KEPT.has(credential);

/** The account of a session's item: made of its bearer, so that no other session's item has it. */
const accountOf = (bearer: string): string => createHash('sha256').update(['gb-admin-session/1', bearer].join('\0'), 'utf8').digest('hex').slice(0, 32);

/** The items of a profile's administrator's sessions in the system's keychain (Context.adminKeychain), or null where the system has none: a read that failed is refused, never taken for no item. */
export const adminKeychainOf = (platform: string, profileName: string, profile: Profile): ServiceKeychain | null =>
    systemKeychain(platform, profile.keychain ?? null, `${KEYCHAIN_SERVICE}/${profileName}/admin-session`);

/** What an item's value holds, or null for one that is no administrator's session of this profile's endpoint, in the CLI's form, with whose it is, an end, a bearer that can be sent and a key that loads. */
async function keptIn(ctx: Context, value: string): Promise<Kept | null> {
    let read: unknown;
    try {
        read = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    } catch {
        return null;
    }
    if (read === null || typeof read !== 'object') return null;
    const item = read as Partial<Record<keyof AdminItem, unknown>>;
    if (item.format !== 'gb-credential/1' || item.kind !== 'session' || item.use !== 'admin' || item.endpoint !== ctx.profile.endpoint) return null;
    const until = instantOf(item.expiresAt);
    if (typeof item.bearer !== 'string' || !SENT.test(item.bearer) || typeof item.clientKey !== 'string' || typeof item.person !== 'string' || until === null) return null;
    const credential = await credentialOf(item as AdminItem).catch((error: unknown) => {
        if (error instanceof GenesysBrainError) return null;
        throw error;
    });
    return credential === null ? null : { until, person: item.person, account: accountOf(item.bearer), credential };
}

/**
 * The items the keychain gives, one after the other, each taken away once whoever walks them is done with it: null for one that is none of
 * this profile's administrator's sessions. A walk that stops at an item leaves it there. An item is taken away by its session's account, so
 * that it is no other's; one that is no such session, or given again all the same, under an account gb gives none, goes by the service alone,
 * which on Linux takes each item of it with it, and is said, since a session kept beside it lives on at the core; and one given a third time
 * ends the walk refused: the keychain keeps no session for a command that cannot take it away. What the tool says of a removal is not asked:
 * another command may have made it first.
 */
async function* walk(ctx: Context, keychain: ServiceKeychain): AsyncGenerator<Kept | null> {
    const met = new Map<string, number>();
    for (;;) {
        const value = await keychain.read(null, undefined, 'refused');
        if (value === null) return;
        const times = (met.get(value) ?? 0) + 1;
        if (times > 2) throw refusedHere('keychain_failed', 'none', 'The keychain did not take an item away', 'the item of the administrator\'s session');
        met.set(value, times);
        const kept = times === 1 ? await keptIn(ctx, value) : null;
        if (times === 1) yield kept;
        if (kept === null && ctx.io.platform !== 'darwin') {
            printDiagnostic(ctx.io.streams)`gb: the keychain's tool takes each item of that place away with it: an administrator's session kept beside it, where there was one, lives to its end, and gb auth login --close-compromise ends it before`;
        }
        await keychain.remove(kept?.account ?? null);
    }
}

/** An item that is no administrator's session of this profile's, as a command that takes it away says it. */
const sayForeign = (ctx: Context): void => printDiagnostic(ctx.io.streams)`gb: the keychain held, in the place of the administrator's session, an item that is none of this profile's: it is taken away, sent to no one`;

/**
 * The session kept for this profile that this machine's clock has before its end, or null: each past it, and each that is none, taken away
 * and said, and each the core took no more in this process, said already. A keychain that refuses, or does not answer in its bound, refuses
 * here.
 */
export async function keptAdminSession(ctx: Context): Promise<Kept | null> {
    if (ctx.adminKeychain === null) return null;
    for await (const kept of walk(ctx, ctx.adminKeychain)) {
        if (kept === null) sayForeign(ctx);
        else if (ENDED.has(kept.account)) continue;
        else if (Date.parse(kept.until) > clockOf(ctx.io.env)()) {
            KEPT.set(kept.credential, kept.account);
            return kept;
        } else printDiagnostic(ctx.io.streams)`gb: the administrator's session the keychain kept is past its end, ${kept.until}: it is taken away`;
    }
    return null;
}

/**
 * A session kept from its sign-in on, or why the keychain does not keep it, in the CLI's words: a keychain that refuses it, or does not
 * confirm it in its bound, which may hold it all the same -- its session ends with the process that signed in, and an item that names an
 * ended session is taken away by the next command the core refuses it to.
 */
export async function keepAdminSession(ctx: Context, session: AdminSession): Promise<{ readonly credential: Credential } | { readonly why: string }> {
    const expiresAt = instantOf(session.expiresAt);
    if (expiresAt === null) return { why: 'the core named no end of it' };
    const item: AdminItem = {
        format: 'gb-credential/1', kind: 'session', bearer: session.bearer, clientKey: session.clientKey, use: 'admin', person: session.person, expiresAt, endpoint: ctx.profile.endpoint,
    };
    const account = accountOf(item.bearer);
    try {
        await storeInKeychain(ctx.adminKeychain, account, item);
    } catch (error) {
        return { why: failureSaid(error) };
    }
    const credential = await credentialOf(item);
    KEPT.set(credential, account);
    return { credential };
}

/**
 * A kept session the core takes no more: never taken up again by this process, and its item taken away wherever it stands among the others, by
 * its own account, so that no other's is. A keychain that does not answer is said, the session in it ended already.
 */
export async function takeAway(ctx: Context, credential: Credential): Promise<void> {
    const account = KEPT.get(credential);
    if (account === undefined) return;
    ENDED.add(account);
    try {
        await ctx.adminKeychain?.remove(account);
    } catch (error) {
        printDiagnostic(ctx.io.streams)`gb: the keychain may still hold the administrator's session that ended, of no use now: ${failureSaid(error)}`;
    }
}

/** One kept session ended at the core, called with itself; false where the core knows none by its bearer and its key, which no one can call with. */
async function endedAtTheCore(ctx: Context, { credential }: Kept, signal: AbortSignal): Promise<boolean> {
    try {
        await clientOf(ctx, credential).deleteCurrentSession({}, { signal });
        return true;
    } catch (error) {
        if (!(error instanceof GenesysBrainError) || error.code !== 'unauthorized') throw error;
        printDiagnostic(ctx.io.streams)`gb: the administrator's session the keychain kept is one the core does not know by its key: its item is taken away`;
        return false;
    }
}

/**
 * The administrator's sessions the keychain keeps for this profile, for a command that ends them: the first item read and left there, so that
 * a keychain that refuses, or does not answer in its bound, refuses here, before any request; then their end, each at the core and then its
 * item taken away, how many ended. The core answers one that ended already as one it ends. A core that refuses to end one is the command's
 * refusal, that item left for it to be run again; an item the keychain does not let go of once its session ended is said. Given the person who
 * is there now, `but`, the first of their own is left, and ends the walk.
 */
export async function adminSessionsKept(ctx: Context, but: string | null = null): Promise<{ readonly end: (signal: AbortSignal) => Promise<number> }> {
    if (ctx.adminKeychain === null) return { end: async () => 0 };
    const items = walk(ctx, ctx.adminKeychain);
    let at = await items.next();
    return {
        async end(signal) {
            let ended = 0;
            while (at.done !== true && (at.value === null || at.value.person !== but)) {
                if (at.value === null) sayForeign(ctx);
                else if (await endedAtTheCore(ctx, at.value, signal)) ended += 1;
                try {
                    at = await items.next();
                } catch (error) {
                    printDiagnostic(ctx.io.streams)`gb: the keychain may still hold what it kept of the administrator's session, of no use now: ${failureSaid(error)}`;
                    break;
                }
            }
            return ended;
        },
    };
}
