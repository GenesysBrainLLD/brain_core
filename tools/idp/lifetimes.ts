// The identity provider's lifetimes, in seconds, one copy of each, named by what they are and by no product. Two realms
// have them. The realm's own -- a token lives ten minutes and a session an hour, idle or not --, which the realm as code
// applies (keycloak.ts) and the session suites' provider double ends its sessions at
// (services/core/src/session/testing/identityProvider.ts). And the time scenarios' TEST realm's, of seconds, its idle
// lifetime shorter than its maximum so that each end is seen alone (scenarios.ts, TIME_SCENARIOS): an hour is no wait a
// run can make, and seconds on both runs, the double's and the live one's, hold the same table, so that a double renewing
// a session past its end is red. What each means is what the live provider measured: a session ends at its maximum after
// its sign-in, renewed or not, and at its idle lifetime after its last renewal, a sign-in or a refresh, an introspection
// renewing nothing; a token lives its lifetime from its issue, and never past its session's maximum.

export type ProviderLifetimes = {
    /** A token's lifetime from its issue, never past its session's maximum. */
    readonly tokenSeconds: number;
    /** A session ends this long after its last renewal: its sign-in, or its last refresh. */
    readonly sessionIdleSeconds: number;
    /** A session ends this long after its sign-in, renewed or not. */
    readonly sessionMaxSeconds: number;
};

/** The realm's: a token of ten minutes, a session of an hour, idle or not. */
export const REALM_LIFETIMES: ProviderLifetimes = Object.freeze({ tokenSeconds: 600, sessionIdleSeconds: 3_600, sessionMaxSeconds: 3_600 });

/** The time scenarios' TEST realm's: seconds, the idle lifetime shorter than the maximum, so each end is seen alone. */
export const TIME_REALM_LIFETIMES: ProviderLifetimes = Object.freeze({ tokenSeconds: 600, sessionIdleSeconds: 5, sessionMaxSeconds: 12 });
