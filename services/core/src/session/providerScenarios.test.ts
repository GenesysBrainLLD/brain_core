// The provider double held to a live provider's answers. tools/idp/scenarios.ts is one table of a user's states at the
// provider and the port's outcomes; tools/idp/oracle.ts runs it on a live instance, and this suite runs it on the double
// the session's suites stand on (testing/identityProvider.ts). Both green is the double refusing what the live provider
// refuses and admitting what it admits, scenario by scenario; a double that drifts from the live answers is red here, a
// live provider that changes is red there. The time scenarios run on the double built with the time realm's lifetimes,
// its clock the suite's: a `wait` sets it to the instant the step names, never a sleep.

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import {
    ADMISSION_REFUSAL_REASONS, AdmissionRefused, SessionTerminationFailed, TERMINATION_FAILURE_REASONS, TokenRejected, USER_STATE_FAILURE_REASONS, UserStateUnavailable,
    type SessionTerminator, type TokenVerifier, type UserStateReader,
} from '../../../../packages/auth-server/src/index.ts';
import { REALM_LIFETIMES, TIME_REALM_LIFETIMES, type ProviderLifetimes } from '../../../../tools/idp/lifetimes.ts';
import {
    PROVIDER_SCENARIOS, TIME_MARGIN_SECONDS, TIME_SCENARIOS, mintOutcomeOfAdmitted, scenarioNonce, waitUntil, type AdmitOutcome, type EndSessionsOutcome, type HeldTimes,
    type MintOutcome, type NonceAsked, type ProviderScenario, type StateOutcome, type TokenName,
} from '../../../../tools/idp/scenarios.ts';
import { identityProvider } from './testing/identityProvider.ts';

async function admitted(verifier: TokenVerifier, token: string): Promise<AdmitOutcome> {
    try {
        await verifier.admit(token);
        return 'admitted';
    } catch (error) {
        if (error instanceof TokenRejected || error instanceof AdmissionRefused) return error.reason;
        throw error;
    }
}

/** What the exchange answers of a token: the port's `admit`, and the mint's comparison of the `nonce` the port read. */
async function minted(verifier: TokenVerifier, token: string): Promise<MintOutcome> {
    try {
        return mintOutcomeOfAdmitted((await verifier.admit(token)).nonce);
    } catch (error) {
        if (error instanceof TokenRejected || error instanceof AdmissionRefused) return error.reason;
        throw error;
    }
}

/** The claims of a request that carries what `asked` says, as the provider copies them into the token it signs. */
const claimsOf = (asked: NonceAsked | undefined): { readonly claims?: Record<string, unknown> } => {
    const nonce = asked === undefined ? null : scenarioNonce(asked);
    return nonce === null ? {} : { claims: { nonce } };
};

async function stateOf(userState: UserStateReader, subject: string): Promise<StateOutcome> {
    try {
        return await userState.stateOf(subject);
    } catch (error) {
        if (error instanceof UserStateUnavailable) return error.reason;
        throw error;
    }
}

async function ended(terminator: SessionTerminator, subject: string): Promise<EndSessionsOutcome> {
    try {
        return await terminator.endSessions(subject);
    } catch (error) {
        if (error instanceof SessionTerminationFailed) return error.reason;
        throw error;
    }
}

/** A token's `iat`, as the provider wrote it: a TEST token's claims, read and never verified. */
const issuedAt = (token: string): number => (JSON.parse(Buffer.from(token.split('.')[1] as string, 'base64url').toString('utf8')) as { iat: number }).iat;

/** The instant the suite's clock starts at, epoch milliseconds: a fixed one, a second's middle. */
const START = Date.parse('2026-10-30T09:00:00.500Z');

/** Runs `scenario` on a double of `lifetimes`, its clock the suite's. */
async function run(scenario: ProviderScenario, lifetimes: ProviderLifetimes): Promise<void> {
    let at = START;
    const idp = await identityProvider({ now: () => at, lifetimes });
    const subject = 'scenario-user';
    // Each scenario starts from a user the provider has just created, enabled, with no session (scenarios.ts).
    idp.create(subject);
    const tokens = new Map<TokenName, { readonly token: string } & HeldTimes>();
    for (const [index, step] of scenario.steps.entries()) {
        const where = `step ${index + 1}, ${step.kind}`;
        switch (step.kind) {
            case 'sign_in': {
                const signedIn = await idp.token(subject, { ...(step.client === 'another_service' ? { audience: 'another-service' } : {}), offline: step.offline, ...claimsOf(step.nonce) })
                    .then((token) => token, () => null);
                if (signedIn !== null) tokens.set(step.token, { token: signedIn, issuedAt: issuedAt(signedIn), sessionStart: issuedAt(signedIn) });
                assert.equal(signedIn === null ? 'refused' : 'signed_in', step.expect, where);
                break;
            }
            case 'refresh': {
                const held = tokens.get(step.token);
                assert.ok(held !== undefined, `${where}: no token ${step.token}`);
                const renewed = await idp.refresh(held.token);
                if (renewed !== null) tokens.set(step.as, { token: renewed, issuedAt: issuedAt(renewed), sessionStart: held.sessionStart });
                assert.equal(renewed === null ? 'refused' : 'refreshed', step.expect, where);
                break;
            }
            case 'silent': {
                const held = tokens.get(step.token);
                assert.ok(held !== undefined, `${where}: no token ${step.token}`);
                const renewed = await idp.silent(held.token, claimsOf(step.nonce));
                if (renewed !== null) tokens.set(step.as, { token: renewed, issuedAt: issuedAt(renewed), sessionStart: held.sessionStart });
                assert.equal(renewed === null ? 'refused' : 'signed_in', step.expect, where);
                break;
            }
            case 'mint': {
                const held = tokens.get(step.token);
                assert.ok(held !== undefined, `${where}: no token ${step.token}`);
                assert.equal(await minted(idp.port('configured').verifier, held.token), step.expect, where);
                break;
            }
            case 'disable': idp.disable(subject); break;
            case 'enable': idp.enable(subject); break;
            case 'delete': idp.remove(subject); break;
            case 'admit': {
                const held = tokens.get(step.token);
                assert.ok(held !== undefined, `${where}: no token ${step.token}`);
                const asked = idp.introspections();
                assert.equal(await admitted(idp.port(step.port).verifier, held.token), step.expect, where);
                // A token the port refuses never reaches the provider: no introspection for it.
                if (step.expect === 'audience_mismatch' || step.expect === 'expired') assert.equal(idp.introspections(), asked, `${where}: the provider was asked`);
                break;
            }
            case 'state':
                assert.equal(await stateOf(idp.port(step.port).userState, subject), step.expect, where);
                break;
            case 'end_sessions':
                assert.equal(await ended(idp.port(step.port).terminator, subject), step.expect, where);
                break;
            case 'wait': {
                const held = tokens.get(step.token);
                assert.ok(held !== undefined, `${where}: no token ${step.token}`);
                const until = waitUntil(step, held, lifetimes) * 1000;
                assert.ok(until >= at, `${where}: the table moves the clock back`);
                at = until;
                break;
            }
        }
    }
}

for (const scenario of PROVIDER_SCENARIOS) {
    test(`on the double: ${scenario.name}`, () => run(scenario, REALM_LIFETIMES));
}

for (const scenario of TIME_SCENARIOS) {
    test(`on the double, in time: ${scenario.name}`, () => run(scenario, TIME_REALM_LIFETIMES));
}

test('the table exercises every answer of the port\'s three questions, each one\'s closed set of failures among them', () => {
    const steps = [...PROVIDER_SCENARIOS, ...TIME_SCENARIOS].flatMap((scenario) => scenario.steps);
    for (const [kind, outcomes] of [
        ['admit', [...ADMISSION_REFUSAL_REASONS, 'admitted']], ['state', [...USER_STATE_FAILURE_REASONS, 'active', 'disabled', 'unknown']],
        ['end_sessions', [...TERMINATION_FAILURE_REASONS, 'ended', 'subject_unknown']],
    ] as const) {
        const seen = new Set<string>(steps.flatMap((step) => (step.kind === kind ? [step.expect] : [])));
        for (const outcome of outcomes) assert.ok(seen.has(outcome), `no ${kind} expects ${outcome}`);
    }
});

test('the table exercises every answer of the exchange\'s comparison, each from what a request carries, and a refreshed token', () => {
    const steps = [...PROVIDER_SCENARIOS, ...TIME_SCENARIOS].flatMap((scenario) => scenario.steps);
    const answers = new Set(steps.flatMap((step) => (step.kind === 'mint' ? [step.expect] : [])));
    for (const outcome of ['minted', 'exchange_key_required', 'exchange_key_unbound', 'not_admitted'] as const) assert.ok(answers.has(outcome), `no scenario expects ${outcome}`);
    const asked = new Set(steps.flatMap((step) => (step.kind === 'sign_in' && step.nonce !== undefined ? [step.nonce] : [])));
    assert.deepEqual([...asked].sort(), ['another', 'committed', 'none']);
    // The three requests are three: a table whose commitments were one would hold nothing of the comparison.
    assert.equal(scenarioNonce('none'), null);
    assert.notEqual(scenarioNonce('committed'), scenarioNonce('another'));
    assert.equal(mintOutcomeOfAdmitted(scenarioNonce('committed') as string), 'minted');
    assert.equal(mintOutcomeOfAdmitted(scenarioNonce('another') as string), 'exchange_key_unbound');
    assert.equal(mintOutcomeOfAdmitted(undefined), 'exchange_key_required');
    assert.equal(mintOutcomeOfAdmitted('a nonce of another flow'), 'exchange_key_required');
});

test('the double\'s refresh drops the sign-in\'s nonce, as the live provider signs it, its suites\' own claims with it; a silent authentication carries its own request\'s alone', async () => {
    let at = START;
    const idp = await identityProvider({ now: () => at, claims: { nonce: 'a suite\'s own' } });
    const nonceOf = (token: string) => (JSON.parse(Buffer.from(token.split('.')[1] as string, 'base64url').toString('utf8')) as { nonce?: string }).nonce;
    const first = await idp.token('TEST-nonce');
    assert.equal(nonceOf(first), 'a suite\'s own', 'the control: a sign-in\'s token carries it');
    const refreshed = await idp.refresh(first);
    assert.ok(refreshed !== null);
    assert.equal(nonceOf(refreshed), undefined);
    const silent = await idp.silent(first, { claims: { nonce: 'the new request\'s' } });
    assert.ok(silent !== null);
    assert.equal(nonceOf(silent), 'the new request\'s');
    assert.equal(nonceOf(await idp.silent(first) as string), undefined, 'a request with none carries none');
    at = START + (REALM_LIFETIMES.sessionMaxSeconds + 1) * 1000;
    assert.equal(await idp.silent(first), null, 'past the session\'s end the provider asks for a login');
});

test('the time scenarios see each end of a session alone, on either side of it, and only where the time realm\'s lifetimes let them', () => {
    // Each end is waited on from both sides, and the realm's idle lifetime is shorter than its maximum, wider than the two
    // margins, so a wait on one end never lands past the other (lifetimes.ts).
    const waits = new Set(TIME_SCENARIOS.flatMap((scenario) => scenario.steps.flatMap((step) => (step.kind === 'wait' ? [`${step.end} ${step.side}`] : []))));
    assert.deepEqual([...waits].sort(), ['idle after', 'idle before', 'max after', 'max before']);
    assert.ok(TIME_REALM_LIFETIMES.sessionIdleSeconds + TIME_MARGIN_SECONDS < TIME_REALM_LIFETIMES.sessionMaxSeconds - TIME_MARGIN_SECONDS);
    assert.ok(TIME_REALM_LIFETIMES.sessionIdleSeconds > 2 * TIME_MARGIN_SECONDS);
    assert.ok(PROVIDER_SCENARIOS.every((scenario) => scenario.steps.every((step) => step.kind !== 'wait')), 'the realm\'s own hour waits on nothing');
});

test('on the double, the realm\'s own hour: a refresh within it renews the session, one past it is refused, and so is the token', async () => {
    // A sign-in, a refresh at once, the clock 3,601 s on: the first token's refresh is refused, for the live provider ends
    // a session at its hour, renewed or not. The permission: a refresh within the hour, and a second before it, renewed
    // and admitted.
    let at = START;
    const idp = await identityProvider({ now: () => at });
    const first = await idp.token('TEST-lifetime');
    assert.ok(await idp.refresh(first), 'a refresh at once');
    at = START + (REALM_LIFETIMES.sessionMaxSeconds + 1) * 1000;
    assert.equal(await idp.refresh(first), null, 'the first token\'s refresh, past the hour, refused');
    at = START;
    const other = await identityProvider({ now: () => at });
    const signedIn = await other.token('TEST-lifetime');
    at = START + (REALM_LIFETIMES.sessionMaxSeconds - 600) * 1000;
    const renewed = await other.refresh(signedIn);
    assert.ok(renewed !== null, 'a refresh within the hour is renewed');
    at = START + (REALM_LIFETIMES.sessionMaxSeconds - 1) * 1000;
    const lastSecond = await other.refresh(renewed);
    assert.ok(lastSecond !== null, 'and a second before it');
    assert.equal(await admitted(other.verifier, lastSecond), 'admitted');
    at = START + (REALM_LIFETIMES.sessionMaxSeconds + 1) * 1000;
    assert.equal(await other.refresh(lastSecond), null, 'a refresh past the hour is refused');
    assert.equal(await admitted(other.verifier, lastSecond), 'expired', 'its token never outlives its session\'s maximum');
    assert.equal(issuedAt(lastSecond) + 1, Math.floor(START / 1000) + REALM_LIFETIMES.sessionMaxSeconds);
});

test('on the double, a disabled user signs in nowhere: no token is issued, and none is admitted', async () => {
    // As the live provider, the double refuses a disabled user's sign-in itself, and not only the token at the exchange.
    const idp = await identityProvider();
    const before = await idp.token('TEST-disabled');
    idp.disable('TEST-disabled');
    await assert.rejects(idp.token('TEST-disabled'), /disabled/);
    assert.equal(await admitted(idp.verifier, before), 'not_admitted');
    assert.equal(await idp.refresh(before), null);
    idp.enable('TEST-disabled');
    assert.equal(await admitted(idp.verifier, await idp.token('TEST-disabled')), 'admitted', 'the permission: enabled again, a sign-in is admitted');
});

test('on the double, a refresh token lasts the whole second of its end, as the live provider\'s: used then, it renews; a second past it, it is refused while its session lives', async () => {
    // The live provider's clock is whole seconds, and it takes a refresh token while it is not past its `exp`: on a realm
    // of 5 s idle, Keycloak 26.8.1 renews a sign-in's refresh token used half a second into the second of its own `exp`,
    // its session renewed by a later refresh, and refuses it a second past. The session is renewed early enough to outlive
    // that second past, and a later refresh token renews it then: the refusal is the token's own end, not its session's.
    const start = Date.parse('2026-10-30T09:00:00.000Z');
    let at = start;
    const idp = await identityProvider({ now: () => at, lifetimes: TIME_REALM_LIFETIMES });
    idp.create('TEST-second');
    const first = await idp.token('TEST-second');
    const own = issuedAt(first) + TIME_REALM_LIFETIMES.sessionIdleSeconds;
    at = start + 2_300;
    const later = await idp.refresh(first);
    assert.ok(later !== null, 'the session renewed in its second +2, alive to +7');
    at = (own + 0.5) * 1000;
    assert.ok(await idp.refresh(first), 'in the second of its own end: renewed');
    at = (own + 1) * 1000;
    assert.equal(await idp.refresh(first), null, 'a second past its own end: refused');
    assert.ok(await idp.refresh(later), 'its session alive then: the later refresh token renews it');
});
