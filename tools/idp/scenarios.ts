// What the identity provider does with a user's state, as the port sees it: one table, run on the provider double by the suites
// (services/core/src/session/providerScenarios.test.ts) and on a live instance by tools/idp/oracle.ts. Its outcomes are the live
// provider's, measured on 26.8.1 and on 26.8.4, so the double is held to refuse what it refuses and admit what it admits: where the two
// disagree, a run is red. Each scenario starts from a user just created, enabled, with no session, on the port the deployment builds
// (packages/auth-server/src/index.ts): `admit` is the exchange's question, `state` the authorization server's at every mint of an MCP host's
// credential, `end_sessions` a logout everywhere's half at the provider.
// TIME_SCENARIOS hold both ends of a session on a realm of seconds, without which a double that renews a session past its hour stays
// green: the double's injected clock is set to a `wait`'s instant, the live run waits for it; the other scenarios read the realm's own
// hour, no step of theirs waiting. A client commits to its key in its authentication request's `nonce`, which the exchange holds the
// token to: `mint` asks what the exchange would answer, the port's `admit` then the mint's own comparison (packages/seal/src/commitment.ts).
// No product is named here: a scenario is the protocol's, and either run answers it.

import type {
    AdmissionRefusalReason, SessionsEnded, TerminationFailureReason, TokenRejectionReason, UserState, UserStateFailureReason,
} from '../../packages/auth-server/src/index.ts';
import { commitmentRefusal, nonceCommitment, type CommitmentRefusal } from '../../packages/seal/src/commitment.ts';
import type { ProviderLifetimes } from './lifetimes.ts';

/** The tokens a scenario keeps, by the sign-in that issued them. */
export type TokenName = 'first' | 'second';

/** What `admit` answered: the subject admitted, or the refusal's reason, the port's or the provider's. */
export type AdmitOutcome = 'admitted' | TokenRejectionReason | AdmissionRefusalReason;

/** What `stateOf` answered of the user, asked by subject: what the provider holds of them, or the failure's reason. */
export type StateOutcome = UserState | UserStateFailureReason;

/** What `endSessions` answered: the sessions ended, no such subject, or the failure's reason. */
export type EndSessionsOutcome = SessionsEnded | TerminationFailureReason;

/**
 * What an authentication request carries in its `nonce`: the commitment to the table's client's key, the commitment to another
 * key, or none at all.
 */
export type NonceAsked = 'committed' | 'another' | 'none';

/** What the exchange answers of a token: the port's refusal, or the commitment held to the client's key: minted, or its refusal. */
export type MintOutcome = 'minted' | CommitmentRefusal | Exclude<AdmitOutcome, 'admitted'>;

/** The client of the table's commitments, by a thumbprint and a salt no key holds: nothing here proves a key, the comparison alone is asked. */
const SCENARIO_CLIENT = Object.freeze({ thumbprint: 'TEST-the-tables-client-key-thumbprint-000000', salt: new Uint8Array(16).fill(7) });
/** Another client's: a thief who holds the token, or a commitment made for another key. */
const ANOTHER_CLIENT = Object.freeze({ thumbprint: 'TEST-another-clients-key-thumbprint-00000000', salt: new Uint8Array(16).fill(9) });

/** The `nonce` an authentication request carries, as NonceAsked says: null for none. */
export function scenarioNonce(asked: NonceAsked): string | null {
    if (asked === 'none') return null;
    const client = asked === 'committed' ? SCENARIO_CLIENT : ANOTHER_CLIENT;
    return nonceCommitment(client.thumbprint, client.salt);
}

/** What the mint answers of a token the port admitted, with the `nonce` the port read of it, for the table's client. */
export function mintOutcomeOfAdmitted(nonce: string | undefined): MintOutcome {
    return commitmentRefusal(nonce, SCENARIO_CLIENT.thumbprint, SCENARIO_CLIENT.salt) ?? 'minted';
}

/**
 * How a step builds the port: as the deployment configures it; with a secret the provider refuses; at an address nothing
 * answers; or as a client the provider grants a token but does not allow to ask after a user nor to end their sessions -- a
 * deployment that forgot the role.
 */
export type PortVariant = 'configured' | 'refused_credentials' | 'unreachable' | 'without_permission';

export type ProviderStep =
    /**
     * The user signs in at a client whose tokens name this service in their audience, or at one whose tokens do not,
     * asking offline access or not; the provider signs them in, or refuses the sign-in. With `nonce`, it is the
     * authentication a person makes, its request carrying what `nonce` says; with none, a machine flow's, which carries none.
     */
    | { readonly kind: 'sign_in'; readonly token: TokenName; readonly client: 'this_service' | 'another_service'; readonly offline: boolean; readonly nonce?: NonceAsked; readonly expect: 'signed_in' | 'refused' }
    /** The client renews a sign-in's tokens with its refresh token, and keeps the new ID token under `as`, or is refused. */
    | { readonly kind: 'refresh'; readonly token: TokenName; readonly as: TokenName; readonly expect: 'refreshed' | 'refused' }
    /**
     * An authentication with no prompt, in the provider's session `token` belongs to, its request carrying what `nonce` says: the
     * new ID token kept under `as`; refused when the provider asks for a login.
     */
    | { readonly kind: 'silent'; readonly token: TokenName; readonly as: TokenName; readonly nonce: Exclude<NonceAsked, 'none'>; readonly expect: 'signed_in' | 'refused' }
    /** What the exchange answers of a token: the port's `admit`, then the mint's comparison of what it read with the table's client's commitment. */
    | { readonly kind: 'mint'; readonly token: TokenName; readonly expect: MintOutcome }
    | { readonly kind: 'disable' }
    | { readonly kind: 'enable' }
    | { readonly kind: 'delete' }
    | { readonly kind: 'admit'; readonly token: TokenName; readonly port: PortVariant; readonly expect: AdmitOutcome }
    | { readonly kind: 'state'; readonly port: PortVariant; readonly expect: StateOutcome }
    | { readonly kind: 'end_sessions'; readonly port: PortVariant; readonly expect: EndSessionsOutcome }
    /**
     * The clock moves to just before or just after an end of the session `token` belongs to: its idle end, counted from
     * the renewal that issued `token`, or its maximum, counted from the session's sign-in (waitUntil).
     */
    | { readonly kind: 'wait'; readonly token: TokenName; readonly end: 'idle' | 'max'; readonly side: 'before' | 'after' };

export type ProviderScenario = { readonly name: string; readonly steps: readonly ProviderStep[] };

/** The oracle's first result, the realms read back before any scenario: no offline access, the lifetimes, the refresh, and why a client is refused. */
export const REALM_READ_BACK = 'the realms read back: no offline access, the lifetimes the table runs on, no refresh token rotated, a client refused for the role it lacks';

/** What a time scenario's name is prefixed with in the oracle's results, run on the time realm. */
export const IN_TIME = 'in time: ';

/** Every result a whole run of the oracle has, by name: what a report that left none out holds. */
export function oracleResultNames(): string[] {
    return [REALM_READ_BACK, ...PROVIDER_SCENARIOS.map((s) => s.name), ...TIME_SCENARIOS.map((s) => `${IN_TIME}${s.name}`)];
}

/**
 * How far from an end the instant of a `wait` is: two seconds, wider than the provider's whole seconds -- a token's and a
 * session's instants are whole seconds -- and a request's delay on a loaded machine, so that neither run decides on the
 * second itself.
 */
export const TIME_MARGIN_SECONDS = 2;

/**
 * A token a run holds, as `wait` reads it: when it was issued, the renewal of its session that issued it, and when its
 * session began, its sign-in -- each the `iat` the provider wrote, whole seconds since the epoch.
 */
export type HeldTimes = { readonly issuedAt: number; readonly sessionStart: number };

/** The instant a `wait` moves to, in seconds since the epoch, for a token held as `held` and a realm's lifetimes. */
export function waitUntil(step: Extract<ProviderStep, { readonly kind: 'wait' }>, held: HeldTimes, lifetimes: ProviderLifetimes): number {
    const end = step.end === 'idle' ? held.issuedAt + lifetimes.sessionIdleSeconds : held.sessionStart + lifetimes.sessionMaxSeconds;
    return step.side === 'before' ? end - TIME_MARGIN_SECONDS : end + TIME_MARGIN_SECONDS;
}

const signIn = (token: TokenName, client: 'this_service' | 'another_service' = 'this_service', offline = false,
    expect: 'signed_in' | 'refused' = 'signed_in'): ProviderStep => ({ kind: 'sign_in', token, client, offline, expect });
const refresh = (token: TokenName, as: TokenName, expect: 'refreshed' | 'refused'): ProviderStep =>
    ({ kind: 'refresh', token, as, expect });
const admit = (token: TokenName, expect: AdmitOutcome, port: PortVariant = 'configured'): ProviderStep =>
    ({ kind: 'admit', token, port, expect });
const state = (expect: StateOutcome, port: PortVariant = 'configured'): ProviderStep => ({ kind: 'state', port, expect });
const endSessions = (expect: EndSessionsOutcome, port: PortVariant = 'configured'): ProviderStep =>
    ({ kind: 'end_sessions', port, expect });
const wait = (token: TokenName, end: 'idle' | 'max', side: 'before' | 'after'): ProviderStep => ({ kind: 'wait', token, end, side });
const authenticate = (token: TokenName, nonce: NonceAsked): ProviderStep => ({ kind: 'sign_in', token, client: 'this_service', offline: false, nonce, expect: 'signed_in' });
const silent = (token: TokenName, as: TokenName, expect: 'signed_in' | 'refused', nonce: Exclude<NonceAsked, 'none'> = 'committed'): ProviderStep => ({ kind: 'silent', token, as, nonce, expect });
const mint = (token: TokenName, expect: MintOutcome): ProviderStep => ({ kind: 'mint', token, expect });

export const PROVIDER_SCENARIOS: readonly ProviderScenario[] = [
    { name: 'a live user is admitted', steps: [signIn('first'), admit('first', 'admitted')] },
    {
        name: 'the same token is admitted again: the provider keeps no receipt of an admission',
        steps: [signIn('first'), admit('first', 'admitted'), admit('first', 'admitted')],
    },
    {
        name: 'a user with two sessions is admitted with either token',
        steps: [signIn('first'), signIn('second'), admit('first', 'admitted'), admit('second', 'admitted')],
    },
    { name: 'a disabled user is not admitted', steps: [signIn('first'), { kind: 'disable' }, admit('first', 'not_admitted')] },
    {
        // A disable is a state of the user, not an end of their sessions: enabled again, the token issued before it is
        // active again while it lives.
        name: 'a user enabled again: the token issued before the disable is admitted again',
        steps: [signIn('first'), { kind: 'disable' }, admit('first', 'not_admitted'), { kind: 'enable' }, admit('first', 'admitted')],
    },
    {
        name: 'a user enabled again: a new sign-in is admitted',
        steps: [signIn('first'), { kind: 'disable' }, { kind: 'enable' }, signIn('second'), admit('second', 'admitted')],
    },
    {
        // The provider issues a disabled user no token: their sign-in is refused, held at the sign-in itself, for the port
        // would refuse such a token at the exchange all the same; enabled again, they sign in.
        name: 'a disabled user\'s sign-in is refused, and no token is issued; enabled again, they sign in',
        steps: [{ kind: 'disable' }, signIn('first', 'this_service', false, 'refused'), { kind: 'enable' }, signIn('first'), admit('first', 'admitted')],
    },
    { name: 'a deleted user is not admitted', steps: [signIn('first'), { kind: 'delete' }, admit('first', 'not_admitted')] },
    {
        name: 'a user\'s state, asked by subject, with no token of theirs: active, disabled while they are, active again, and no such user once deleted',
        steps: [state('active'), { kind: 'disable' }, state('disabled'), { kind: 'enable' }, state('active'), { kind: 'delete' }, state('unknown')],
    },
    {
        name: 'a logout everywhere ends the token issued before it',
        steps: [signIn('first'), endSessions('ended'), admit('first', 'not_admitted')],
    },
    {
        name: 'a logout everywhere ends every session of the user',
        steps: [signIn('first'), signIn('second'), endSessions('ended'), admit('first', 'not_admitted'), admit('second', 'not_admitted')],
    },
    {
        name: 'a refreshed token is admitted while the session lives; a logout everywhere ends it and its refresh',
        steps: [signIn('first'), refresh('first', 'second', 'refreshed'), admit('second', 'admitted'), endSessions('ended'),
            admit('second', 'not_admitted'), refresh('second', 'first', 'refused')],
    },
    {
        name: 'a disabled user\'s refresh is refused, and renewed once the user is enabled again',
        steps: [signIn('first'), { kind: 'disable' }, refresh('first', 'second', 'refused'), { kind: 'enable' },
            refresh('first', 'second', 'refreshed'), admit('second', 'admitted')],
    },
    { name: 'a deleted user\'s refresh is refused', steps: [signIn('first'), { kind: 'delete' }, refresh('first', 'second', 'refused')] },
    {
        // An offline session would outlive a logout everywhere, refreshing into tokens the provider still holds active:
        // the realm gives none, so a sign-in that asks for one is refused, and an ordinary one is ended at once by a
        // logout everywhere.
        name: 'a sign-in asking offline access is refused; an ordinary one is ended at once by a logout everywhere',
        steps: [signIn('first', 'this_service', true, 'refused'), signIn('second'), endSessions('ended'), admit('second', 'not_admitted'),
            refresh('second', 'first', 'refused')],
    },
    {
        name: 'after a logout everywhere, a new sign-in is admitted',
        steps: [signIn('first'), endSessions('ended'), signIn('second'), admit('second', 'admitted')],
    },
    {
        name: 'a logout everywhere of a deleted user finds no such subject',
        steps: [signIn('first'), { kind: 'delete' }, endSessions('subject_unknown')],
    },
    {
        // The provider holds the user from their creation, with no session: a logout everywhere ends nothing and is
        // answered ended, never no such subject.
        name: 'a logout everywhere of a user who never signed in is ended, with nothing to end; they sign in after it',
        steps: [endSessions('ended'), signIn('first'), admit('first', 'admitted')],
    },
    {
        // The realm rotates no refresh token (tools/idp/keycloak.ts): one used again after a refresh renews the session
        // again, and every token of it is admitted while it lives.
        name: 'a refresh token used again after a refresh renews the session again, and every token of it is admitted',
        steps: [signIn('first'), refresh('first', 'second', 'refreshed'), refresh('first', 'first', 'refreshed'), admit('first', 'admitted'),
            admit('second', 'admitted')],
    },
    {
        name: "a token minted for another service is refused by the port, before the provider is asked",
        steps: [signIn('first', 'another_service'), admit('first', 'audience_mismatch')],
    },
    {
        // The live provider's rule, and the protocol's intent: a token is introspected active for a client its audience names.
        name: "a client the token's audience does not name is answered inactive: the token is not admitted",
        steps: [signIn('first'), admit('first', 'not_admitted', 'without_permission'), admit('first', 'admitted')],
    },
    {
        name: "the provider refuses this service's credentials: the state is unavailable",
        steps: [signIn('first'), admit('first', 'state_unavailable', 'refused_credentials')],
    },
    {
        name: 'the provider cannot be reached: the state is unavailable',
        steps: [signIn('first'), admit('first', 'state_unavailable', 'unreachable')],
    },
    {
        name: "the provider refuses this service's credentials, or cannot be reached: a user's state, asked by subject, is unavailable",
        steps: [state('credentials_unavailable', 'refused_credentials'), state('credentials_unavailable', 'unreachable')],
    },
    {
        name: "the provider refuses this service's credentials: a logout everywhere fails",
        steps: [signIn('first'), endSessions('credentials_unavailable', 'refused_credentials')],
    },
    {
        name: 'the provider cannot be reached: a logout everywhere fails',
        steps: [signIn('first'), endSessions('credentials_unavailable', 'unreachable')],
    },
    {
        name: "this service's client may not end a user's sessions: a logout everywhere fails, and ends nothing",
        steps: [signIn('first'), endSessions('termination_unavailable', 'without_permission'), admit('first', 'admitted')],
    },
    {
        name: "this service's client may not ask after a user: their state is unavailable",
        steps: [state('state_unavailable', 'without_permission')],
    },
    {
        name: 'a token whose nonce carries the client\'s commitment is admitted, and binds that key',
        steps: [authenticate('first', 'committed'), admit('first', 'admitted'), mint('first', 'minted')],
    },
    {
        name: 'a token with no nonce is admitted by the port, and commits to no key: the exchange asks for one',
        steps: [authenticate('first', 'none'), admit('first', 'admitted'), mint('first', 'exchange_key_required')],
    },
    {
        // The machine flow takes no `nonce` into what it signs, whatever its form says: measured, and why the table's other
        // scenarios of the nonce sign in as a person does.
        name: 'a machine flow\'s token carries no nonce: admitted by the port, and the exchange asks for a key',
        steps: [signIn('first'), admit('first', 'admitted'), mint('first', 'exchange_key_required')],
    },
    {
        // The thief's token, seen from either end: a commitment to another key is no commitment to this one.
        name: 'a token whose nonce carries another commitment is admitted by the port, and binds no other key',
        steps: [authenticate('first', 'another'), admit('first', 'admitted'), mint('first', 'exchange_key_unbound')],
    },
    {
        // The OIDC refresh gives an ID token with no nonce, measured on the live provider: a bound session wants a new
        // authentication request, and the port still admits the refreshed token for what it is.
        name: 'a refreshed token carries no nonce, whichever the sign-in carried: admitted by the port, and the exchange asks for a key',
        steps: [authenticate('first', 'committed'), mint('first', 'minted'), refresh('first', 'second', 'refreshed'), admit('second', 'admitted'), mint('second', 'exchange_key_required')],
    },
    {
        // How a console renews: a request with no prompt, in the provider's session, carrying a new key's commitment.
        name: 'a silent authentication carries its own request\'s commitment, in the session of a sign-in; a logout everywhere ends both',
        steps: [authenticate('first', 'another'), mint('first', 'exchange_key_unbound'), silent('first', 'second', 'signed_in'), mint('second', 'minted'),
            silent('first', 'first', 'signed_in', 'another'), mint('first', 'exchange_key_unbound'),
            endSessions('ended'), mint('second', 'not_admitted'), silent('second', 'first', 'refused')],
    },
    {
        // The provider's answer comes first: a commitment that holds does not lift a state that refuses.
        name: 'a disabled user\'s token is refused by the port before its commitment is read, and so is a silent authentication; enabled again, it binds',
        steps: [authenticate('first', 'committed'), { kind: 'disable' }, mint('first', 'not_admitted'), silent('first', 'second', 'refused'), { kind: 'enable' }, mint('first', 'minted')],
    },
];

/**
 * The scenarios of time, run on a realm whose lifetimes are seconds, its idle lifetime shorter than its maximum
 * (lifetimes.ts, TIME_REALM_LIFETIMES): each end of a session seen alone, the instant before it renewed or admitted and
 * the instant after it refused. The outcomes are the live provider's, measured on 26.8.1 and on 26.8.4.
 */
export const TIME_SCENARIOS: readonly ProviderScenario[] = [
    {
        // An introspection renews nothing: admitted before the idle end, the session still ends at it.
        name: 'a session not renewed ends at its idle lifetime: admitted just before it, refused just after it, and so is its refresh',
        steps: [signIn('first'), admit('first', 'admitted'), wait('first', 'idle', 'before'), admit('first', 'admitted'),
            wait('first', 'idle', 'after'), admit('first', 'not_admitted'), refresh('first', 'second', 'refused')],
    },
    {
        // Renewed just before its idle end, the session outlives the first token's idle end, and ends at its own. Past the
        // first's idle end the session lives: its older token is admitted with it, and its first refresh token, ended at
        // its own end, is refused: each held, so that a double that drops either is red.
        name: 'a refresh just before the idle end renews the session past it, its older token admitted and its first refresh token ended; just after the renewed idle end, it is refused',
        steps: [signIn('first'), wait('first', 'idle', 'before'), refresh('first', 'second', 'refreshed'), wait('first', 'idle', 'after'),
            admit('second', 'admitted'), admit('first', 'admitted'), refresh('first', 'first', 'refused'), wait('second', 'idle', 'after'),
            admit('second', 'not_admitted'), refresh('second', 'first', 'refused')],
    },
    {
        // Renewed before every idle end, the session ends at its maximum all the same, with its token: the token's own end
        // is never past its session's maximum, so the port refuses it as expired before the provider is asked.
        name: 'a session renewed before every idle end ends at its maximum: renewed just before it, refused just after it, its token expired with it',
        steps: [signIn('first'), wait('first', 'idle', 'before'), refresh('first', 'second', 'refreshed'), wait('second', 'idle', 'before'),
            refresh('second', 'first', 'refreshed'), wait('first', 'idle', 'before'), refresh('first', 'second', 'refreshed'),
            wait('second', 'max', 'before'), refresh('second', 'first', 'refreshed'), admit('first', 'admitted'),
            wait('first', 'max', 'after'), refresh('first', 'second', 'refused'), admit('first', 'expired')],
    },
    {
        // What a console's renewal does to the session it renews in: read on the live provider before the table took it.
        name: 'a silent authentication just before the idle end renews the session past it, its token binding; just after the renewed end it is refused',
        steps: [authenticate('first', 'committed'), wait('first', 'idle', 'before'), silent('first', 'second', 'signed_in'), wait('first', 'idle', 'after'),
            mint('second', 'minted'), wait('second', 'idle', 'after'), mint('second', 'not_admitted'), silent('second', 'first', 'refused')],
    },
];
