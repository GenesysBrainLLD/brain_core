// The provider double's oracle: tools/idp/scenarios.ts run on a live instance, through the core's own port, built from the
// environment the deployment would give it (tools/idp/keycloak.ts, deploymentEnvironment), every step's outcome compared with
// the table's. The suite runs the same table on the double (services/core/src/session/providerScenarios.test.ts): both green
// is the double refusing what the live provider refuses. Two realms. The TEST realm reads the realm back -- no offline access,
// its own lifetimes the double's, its refresh tokens unrotated as the double's, a client without the role refused for that alone,
// as the double refuses it -- and runs PROVIDER_SCENARIOS on its hour. Its time realm (keycloak.ts, timeRealmOf), applied as code
// with lifetimes of seconds, reads its lifetimes and its refresh tokens back and runs TIME_SCENARIOS: a `wait` waits until this
// machine's clock reaches the instant the step names, read off the provider's own `iat` of the tokens held -- the instance runs on
// this machine's clock --, with a deadline, never a fixed sleep. Run by hand and by CI's job `idp-live`, each scenario on a TEST user
// created for it and deleted after it, the run written out as JSON; it writes no token anywhere.

import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import {
    AdmissionRefused, SessionTerminationFailed, TokenRejected, UserStateUnavailable, createSessionTerminator, createTokenVerifier, createUserStateReader,
    oidcVerifierConfigurationFromEnvironment, type SessionTerminator, type TokenVerifier, type UserStateReader,
} from '../../packages/auth-server/src/index.ts';
import {
    APP_CLIENT, TEST_CLIENT_ANOTHER_SERVICE, TEST_CLIENT_THIS_SERVICE, TEST_CLIENT_WITHOUT_PERMISSION, answeredToClient, authenticateInBrowser, coreCallbackOf, deploymentEnvironment,
    offlineAccessHeld, realmLifetimes, realmRefreshPolicy, refreshAsTestUser, signInAsAdministrator, signInAsTestUser, silentAuthentication, timeRealmOf, type Instance, type TestTokens,
} from './keycloak.ts';
import { REALM_LIFETIMES, TIME_REALM_LIFETIMES, type ProviderLifetimes } from './lifetimes.ts';
import {
    IN_TIME, PROVIDER_SCENARIOS, REALM_READ_BACK, TIME_SCENARIOS, mintOutcomeOfAdmitted, scenarioNonce, waitUntil, type AdmitOutcome, type EndSessionsOutcome, type HeldTimes,
    type MintOutcome, type PortVariant, type ProviderScenario, type StateOutcome, type TokenName,
} from './scenarios.ts';
import { TEST_CORE_ORIGIN } from './settings.ts';

function required(name: string): string {
    const value = process.env[name];
    if (value === undefined || value === '') {
        process.stderr.write(`tools/idp/oracle.ts: ${name} is required (docs/architecture/building-and-checking.md)\n`);
        process.exit(2);
    }
    return value;
}

const instance: Instance = {
    url: required('GENESYSBRAIN_IDP_URL'),
    realm: required('GENESYSBRAIN_IDP_REALM'),
    adminUsername: required('GENESYSBRAIN_IDP_ADMIN_USERNAME'),
    adminPassword: required('GENESYSBRAIN_IDP_ADMIN_PASSWORD'),
};
const timeInstance: Instance = { ...instance, realm: timeRealmOf(instance.realm) };
const testClientSecret = required('GENESYSBRAIN_IDP_TEST_CLIENT_SECRET');
const coreSecret = required('GENESYSBRAIN_IDP_CORE_CLIENT_SECRET');

/**
 * The core's identity port on a realm as the deployment builds it, or with a secret the provider never issued, or at an
 * address nothing answers, or as the TEST client that has no role to ask after a user nor to end their sessions.
 */
function portsOf(realm: Instance) {
    const environment: Record<string, string> = { ...deploymentEnvironment(realm), GENESYSBRAIN_OIDC_CLIENT_SECRET: coreSecret };
    const built = new Map<PortVariant, { readonly verifier: TokenVerifier; readonly terminator: SessionTerminator; readonly userState: UserStateReader }>();
    const port = (variant: PortVariant) => {
        const known = built.get(variant);
        if (known !== undefined) return known;
        const env = { ...environment };
        if (variant === 'refused_credentials') env.GENESYSBRAIN_OIDC_CLIENT_SECRET = `refused-${randomBytes(8).toString('hex')}`;
        if (variant === 'without_permission') {
            env.GENESYSBRAIN_OIDC_CLIENT_ID = TEST_CLIENT_WITHOUT_PERMISSION;
            env.GENESYSBRAIN_OIDC_CLIENT_SECRET = testClientSecret;
        }
        if (variant === 'unreachable') {
            // Port 1 on the loopback: nothing listens there, so the connection is refused at once.
            env.GENESYSBRAIN_OIDC_INTROSPECTION_URI = 'https://127.0.0.1:1/introspect';
            env.GENESYSBRAIN_OIDC_TOKEN_URI = 'https://127.0.0.1:1/token';
        }
        const configuration = oidcVerifierConfigurationFromEnvironment(env);
        const signIn = {
            authorizationUri: env.GENESYSBRAIN_OIDC_AUTHORIZATION_URI as string, redirectUri: coreCallbackOf(TEST_CORE_ORIGIN),
            userStateUriTemplate: env.GENESYSBRAIN_OIDC_USER_STATE_URI_TEMPLATE as string,
        };
        const made = { verifier: createTokenVerifier(configuration), terminator: createSessionTerminator(configuration), userState: createUserStateReader(configuration, signIn) };
        built.set(variant, made);
        return made;
    };
    return { environment, port };
}

/** Each realm's ports, built once for the run. */
const PORTS = new Map<string, ReturnType<typeof portsOf>>();
const portsFor = (realm: Instance) => PORTS.get(realm.realm) ?? PORTS.set(realm.realm, portsOf(realm)).get(realm.realm)!;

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

/** A TEST token's `iat`, the provider's own instant of the renewal that issued it: its claims read, never verified. */
const issuedAt = (token: string): number => (JSON.parse(Buffer.from(token.split('.')[1] as string, 'base64url').toString('utf8')) as { iat: number }).iat;

/** How long past the instant it waits for a wait may take before the run says so: a stalled timer, never a slow provider. */
const WAIT_DEADLINE_MS = 10_000;

/** Until this machine's clock reaches `second`, epoch seconds: a condition polled on short timers, with a deadline past it. */
async function until(second: number): Promise<void> {
    const target = second * 1000;
    const deadline = target + WAIT_DEADLINE_MS;
    while (Date.now() < target) {
        await new Promise((resolve) => setTimeout(resolve, Math.max(1, Math.min(25, target - Date.now()))));
        if (Date.now() > deadline) throw new Error(`a wait for ${second} passed its deadline`);
    }
}

type StepResult = { readonly step: string; readonly expected?: string; readonly saw?: string; readonly agrees?: boolean };
type ScenarioResult = { readonly name: string; readonly agrees: boolean; readonly steps: readonly StepResult[] };

/** Runs `scenario` on `realm`, on a TEST user created for it and deleted after it. */
async function run(realm: Instance, scenario: ProviderScenario, index: number, lifetimes: ProviderLifetimes): Promise<ScenarioResult> {
    const admin = await signInAsAdministrator(realm);
    const { port } = portsFor(realm);
    const username = `test-oracle-${index}-${randomBytes(4).toString('hex')}`;
    const password = randomBytes(18).toString('base64url');
    const created = await admin.request('POST', '/users', {
        username, enabled: true, email: `${username}@example.test`, emailVerified: true, firstName: 'TEST', lastName: username,
        credentials: [{ type: 'password', value: password, temporary: false }],
    });
    if (created.status !== 201 || created.location === null) throw new Error(`creating ${username}: ${created.status}`);
    const userId = created.location.split('/').pop() as string;
    const tokens = new Map<TokenName, TestTokens & { readonly client: string; readonly browser?: string } & HeldTimes>();
    const steps: StepResult[] = [];
    let deleted = false;
    try {
        for (const step of scenario.steps) {
            switch (step.kind) {
                case 'sign_in': {
                    // An authentication a nonce goes in is a person's, at the app's client: the password grant copies none.
                    const client = step.nonce !== undefined ? APP_CLIENT : step.client === 'this_service' ? TEST_CLIENT_THIS_SERVICE : TEST_CLIENT_ANOTHER_SERVICE;
                    const signedIn = step.nonce !== undefined ? await authenticateInBrowser(realm, username, password, scenarioNonce(step.nonce))
                        : await signInAsTestUser(realm, client, username, password, step.offline);
                    if (signedIn !== null) {
                        const at = issuedAt(signedIn.idToken);
                        tokens.set(step.token, { ...signedIn, client, issuedAt: at, sessionStart: at });
                    }
                    const saw = signedIn === null ? 'refused' : 'signed_in';
                    steps.push({ step: `sign_in ${step.token} at ${step.client}${step.offline ? ', asking offline access' : ''}${step.nonce === undefined ? '' : `, nonce: ${step.nonce}`}`, expected: step.expect, saw, agrees: saw === step.expect });
                    break;
                }
                case 'silent': {
                    const held = tokens.get(step.token);
                    if (held?.browser === undefined) throw new Error(`no provider's session of ${step.token}`);
                    const renewed = await silentAuthentication(realm, held.browser, scenarioNonce(step.nonce) as string);
                    if (renewed !== null) tokens.set(step.as, { ...renewed, client: APP_CLIENT, issuedAt: issuedAt(renewed.idToken), sessionStart: held.sessionStart });
                    const saw = renewed === null ? 'refused' : 'signed_in';
                    steps.push({ step: `silent ${step.token} as ${step.as}, nonce: ${step.nonce}`, expected: step.expect, saw, agrees: saw === step.expect });
                    break;
                }
                case 'mint': {
                    const token = tokens.get(step.token)?.idToken;
                    if (token === undefined) throw new Error(`no token ${step.token}`);
                    const saw = await minted(port('configured').verifier, token);
                    steps.push({ step: `mint ${step.token}`, expected: step.expect, saw, agrees: saw === step.expect });
                    break;
                }
                case 'refresh': {
                    const held = tokens.get(step.token);
                    if (held === undefined) throw new Error(`no token ${step.token}`);
                    const renewed = await refreshAsTestUser(realm, held.client, held.refreshToken);
                    if (renewed !== null) tokens.set(step.as, { ...renewed, client: held.client, issuedAt: issuedAt(renewed.idToken), sessionStart: held.sessionStart, ...(held.browser === undefined ? {} : { browser: held.browser }) });
                    const saw = renewed === null ? 'refused' : 'refreshed';
                    steps.push({ step: `refresh ${step.token} as ${step.as}`, expected: step.expect, saw, agrees: saw === step.expect });
                    break;
                }
                case 'disable':
                case 'enable': {
                    const answer = await admin.request('PUT', `/users/${userId}`, { enabled: step.kind === 'enable' });
                    if (answer.status !== 204) throw new Error(`${step.kind}: ${answer.status}`);
                    steps.push({ step: step.kind });
                    break;
                }
                case 'delete': {
                    const answer = await admin.request('DELETE', `/users/${userId}`);
                    if (answer.status !== 204) throw new Error(`delete: ${answer.status}`);
                    deleted = true;
                    steps.push({ step: 'delete' });
                    break;
                }
                case 'admit': {
                    const token = tokens.get(step.token)?.idToken;
                    if (token === undefined) throw new Error(`no token ${step.token}`);
                    const saw = await admitted(port(step.port).verifier, token);
                    steps.push({ step: `admit ${step.token} (${step.port})`, expected: step.expect, saw, agrees: saw === step.expect });
                    break;
                }
                case 'state': {
                    const saw = await stateOf(port(step.port).userState, userId);
                    steps.push({ step: `state (${step.port})`, expected: step.expect, saw, agrees: saw === step.expect });
                    break;
                }
                case 'end_sessions': {
                    const saw = await ended(port(step.port).terminator, userId);
                    steps.push({ step: `end_sessions (${step.port})`, expected: step.expect, saw, agrees: saw === step.expect });
                    break;
                }
                case 'wait': {
                    const held = tokens.get(step.token);
                    if (held === undefined) throw new Error(`no token ${step.token}`);
                    const second = waitUntil(step, held, lifetimes);
                    await until(second);
                    // Where the wait landed, from the session's start: the instant the table's step is decided at.
                    steps.push({ step: `wait ${step.side} ${step.token}'s ${step.end} end, at its session's +${((Date.now() / 1000) - held.sessionStart).toFixed(3)} s` });
                    break;
                }
            }
        }
    } finally {
        if (!deleted) await admin.request('DELETE', `/users/${userId}`);
    }
    return { name: scenario.name, agrees: steps.every((s) => s.agrees !== false), steps };
}

const results: ScenarioResult[] = [];
const said = (result: ScenarioResult) => {
    process.stdout.write(`${result.agrees ? 'agrees  ' : 'DIFFERS '}${result.name}\n`);
    for (const s of result.steps) if (s.agrees === false) process.stdout.write(`         ${s.step}: expected ${s.expected}, saw ${s.saw}\n`);
};

// The realms read back first: no offline access in any of the TEST realm's three places, each part alone; the two
// realms' lifetimes, the TEST realm's the double's own (lifetimes.ts); their refresh tokens, unrotated, the double's; and
// the client without permission, which the port's one answer to a refusal does not say what it was refused for.
const offline = await offlineAccessHeld(instance);
const refused = await answeredToClient(instance, TEST_CLIENT_WITHOUT_PERMISSION, testClientSecret);
const lifetimesSaid = (l: ProviderLifetimes) => `token ${l.tokenSeconds} s, session idle ${l.sessionIdleSeconds} s, maximum ${l.sessionMaxSeconds} s`;
const [realmNow, timeNow] = [await realmLifetimes(instance), await realmLifetimes(timeInstance)];
const policySaid = (p: { readonly revokeRefreshToken: boolean; readonly refreshTokenMaxReuse: number }) => `rotated ${p.revokeRefreshToken}, reuse ${p.refreshTokenMaxReuse}`;
// The double's refresh tokens: none rotated, one used again after a refresh to its own end (identityProvider.ts). Written
// here, not read off keycloak.ts's REFRESH_POLICY, which the realm is applied from: read back against that constant, a
// realm made to rotate would agree with the constant that made it.
const DOUBLE_REFRESH = { revokeRefreshToken: false, refreshTokenMaxReuse: 0 } as const;
const policies = [policySaid(await realmRefreshPolicy(instance)), policySaid(await realmRefreshPolicy(timeInstance))];
const realmChecks: StepResult[] = [
    { step: 'the default roles hold no offline_access', expected: 'false', saw: String(offline.defaultRoles), agrees: !offline.defaultRoles },
    { step: 'no client of the realm holds the offline_access scope', expected: 'none', saw: offline.clients.join(', ') || 'none', agrees: offline.clients.length === 0 },
    { step: 'no user holds the offline_access role of their own', expected: '0', saw: String(offline.users), agrees: offline.users === 0 },
    { step: 'the realm\'s lifetimes, the double\'s', expected: lifetimesSaid(REALM_LIFETIMES), saw: lifetimesSaid(realmNow), agrees: lifetimesSaid(realmNow) === lifetimesSaid(REALM_LIFETIMES) },
    { step: 'the time realm\'s lifetimes', expected: lifetimesSaid(TIME_REALM_LIFETIMES), saw: lifetimesSaid(timeNow), agrees: lifetimesSaid(timeNow) === lifetimesSaid(TIME_REALM_LIFETIMES) },
    // No refresh token rotated, in either realm: the double uses one again after a refresh.
    { step: 'the two realms rotate no refresh token, the double\'s', expected: `${policySaid(DOUBLE_REFRESH)} twice`, saw: policies.join('; '), agrees: policies.every((p) => p === policySaid(DOUBLE_REFRESH)) },
    { step: 'the client without permission is refused for the role it lacks, the double\'s answer', expected: '403', saw: String(refused), agrees: refused === 403 },
];
const realmRead: ScenarioResult = { name: REALM_READ_BACK, agrees: realmChecks.every((c) => c.agrees === true), steps: realmChecks };
results.push(realmRead);
said(realmRead);

for (const [index, scenario] of PROVIDER_SCENARIOS.entries()) {
    const result = await run(instance, scenario, index, REALM_LIFETIMES);
    results.push(result);
    said(result);
}

// The time scenarios at once, each on a user of its own: the run takes as long as the longest of them.
const timeStarted = performance.now();
const timed = await Promise.all(TIME_SCENARIOS.map((scenario, index) => run(timeInstance, scenario, PROVIDER_SCENARIOS.length + index, TIME_REALM_LIFETIMES)));
const timeSeconds = (performance.now() - timeStarted) / 1000;
for (const result of timed) {
    const inTime = { ...result, name: `${IN_TIME}${result.name}` };
    results.push(inTime);
    said(inTime);
}

const report = {
    instance: { url: instance.url, realm: instance.realm, timeRealm: timeInstance.realm },
    port: Object.fromEntries(Object.entries(portsFor(instance).environment).filter(([name]) => name !== 'GENESYSBRAIN_OIDC_CLIENT_SECRET')),
    scenarios: results,
    agreeing: results.filter((r) => r.agrees).length,
    total: results.length,
    timeScenariosSeconds: Math.round(timeSeconds * 1000) / 1000,
};
const out = process.env.GENESYSBRAIN_IDP_ORACLE_OUT;
if (out !== undefined && out !== '') writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`\n${report.agreeing} of ${report.total} scenarios agree with the table (the time scenarios in ${report.timeScenariosSeconds} s)\n`);
process.exit(report.agreeing === report.total ? 0 : 1);
