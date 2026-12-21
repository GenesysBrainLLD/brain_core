// The sign-ins a run makes as a program does, beside the CLI's own: a person's session through the TypeScript SDK, her ID token committed
// to the session's client key; and an MCP host's grant at the core's authorization server, from the edge's metadata to the token, with her
// consent, and its renewal. A credential, a code and a verifier go to the installation's own origins, the settings', each address a server
// names held to them before it is called; and each redirect is followed only to the address and with the state the run itself asked with.

import { createHash, randomBytes } from 'node:crypto';
import { generateClientKey, knowSecret, newNonceSalt, nonceCommitment, type Credential } from '../../packages/sdk/src/index.ts';
import { APP_REDIRECT_URI } from '../idp/keycloak.ts';
import { asJson, texts } from './contracts.ts';
import type { Halt } from './counting.ts';
import { ANSWER_MS, type Called, type HostToken, type Installed, type Reached, type Request, type Requested, type SdkDoor } from './doors.ts';
import type { RehearsalSettings } from './environment.ts';
import { FORM, type Person } from './issuer.ts';

/** A session of a person's through the SDK, `bound` the key her ID token commits to where it is not the session's own. */
export async function sdkSession(installed: Installed, sdk: SdkDoor, person: Person, use: 'data' | 'admin', bound?: Awaited<ReturnType<typeof generateClientKey>>): Promise<Called & { readonly credential: Credential | null }> {
    const clientKey = await generateClientKey();
    const nonceSalt = newNonceSalt();
    const providerToken = await installed.issuer.idToken(person, await nonceCommitment((bound ?? clientKey).thumbprint, nonceSalt));
    const created = await sdk.call(null, 'createSession', { providerToken, clientKey, nonceSalt, use });
    const bearer = asJson(created.value).bearer as Credential['bearer'] | undefined;
    return { ...created, credential: bearer === undefined ? null : { kind: 'session', bearer, clientKey, use } };
}

const cookieOf = (answer: Requested, name: string): string => {
    const set = answer.headers['set-cookie'];
    const held = (Array.isArray(set) ? set : [set ?? '']).map((c) => c.split(';')[0] as string).find((c) => c.startsWith(`${name}=`)) ?? '';
    if (held === '') throw new Error(`the authorization server set no ${name} cookie`);
    knowSecret(held.slice(name.length + 1));
    return held;
};

/** One request of a sign-in, its answer of the status it must have, or the sign-in stopped by what was asked and the status it got. */
const asking = (installed: Installed, halt: Halt) => async (what: string, url: string, status: number, request: Request = {}): Promise<Requested> => {
    const signal = halt.hold();
    const answer = await installed.https(what, url, { ...request, ms: ANSWER_MS, signal });
    if (answer.status !== status) throw new Error(`${what}: answered ${answer.status}`);
    return answer;
};

/** A host's grant as the token endpoint answers it, a code's or a refresh's: its bearer, when it ends, and the refresh token that renews it once. */
async function grantedAt(installed: Installed, halt: Halt, endpoint: string, resource: string, form: Readonly<Record<string, string>>): Promise<HostToken> {
    const from = installed.clock.now();
    const granted = asJson(JSON.parse((await asking(installed, halt)('the token endpoint', endpoint, 200, { method: 'POST', headers: FORM, body: new URLSearchParams({ ...form, resource }).toString() })).text));
    const { access_token: token, refresh_token: refresh, expires_in: life } = granted;
    if (typeof token !== 'string' || typeof refresh !== 'string' || String(granted.token_type).toLowerCase() !== 'bearer' || !Number.isSafeInteger(life)) throw new Error('the token endpoint answered no bearer with its life and its refresh');
    for (const value of [token, refresh]) knowSecret(value);
    return { resource, endpoint, token, refresh, endsAt: from + (life as number) * 1_000 };
}

/** A host's grant renewed by its refresh token, as a host does before its bearer ends: its next bearer, and the refresh token after it. */
export const hostRenewed = (installed: Installed, halt: Halt, settings: RehearsalSettings, { endpoint, resource, refresh }: HostToken): Promise<HostToken> =>
    grantedAt(installed, halt, endpoint, resource, { grant_type: 'refresh_token', refresh_token: refresh, client_id: settings.mcpClient });

/** The hosted MCP's authorization, as an MCP host and the person's browser make it: the grant, each operation it reached recorded. */
export async function hostAuthorized(installed: Installed, halt: Halt, settings: RehearsalSettings, person: Person, reached: Reached): Promise<HostToken> {
    const { core, edge } = settings;
    const asked = asking(installed, halt);
    const at = (what: string, address: unknown, origin: string): string => {
        if (URL.parse(String(address))?.origin !== origin) throw new Error(`${what} is not at ${origin}`);
        return String(address);
    };
    const held = (answer: Requested): Readonly<Record<string, unknown>> => asJson(JSON.parse(answer.text));
    const protectedResource = held(await asked("the edge's metadata", `${edge}/.well-known/oauth-protected-resource/mcp`, 200));
    const server = held(await asked("the authorization server's metadata", `${core}/.well-known/oauth-authorization-server`, 200));
    const resource = at("the edge's resource", protectedResource.resource, edge);
    const [authorize, exchange] = [at('the authorization endpoint', server.authorization_endpoint, core), at('the token endpoint', server.token_endpoint, core)];
    if (server.issuer !== core || !texts(protectedResource.authorization_servers).includes(core)) throw new Error("the edge's authorization server is not the core");
    reached.operation('getProtectedResourceMetadata', 'hosted_mcp');
    reached.operation('getAuthorizationServerMetadata', 'hosted_mcp');

    const [verifier, state] = [randomBytes(32).toString('base64url'), randomBytes(16).toString('hex')];
    for (const value of [verifier, state]) knowSecret(value);
    const authorized = await asked('the authorization', `${authorize}?${new URLSearchParams({
        response_type: 'code', client_id: settings.mcpClient, redirect_uri: APP_REDIRECT_URI, resource, scope: 'genesysbrain', state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    })}`, 302);
    const stateCookie = cookieOf(authorized, '__Host-gb_state');
    reached.operation('oauthAuthorize', 'hosted_mcp');
    const callback = await installed.issuer.signedIn(person, String(authorized.headers.location), `${core}/oauth/callback`);
    const page = await asked("the core's callback", callback.href, 200, { headers: { cookie: stateCookie } });
    const consentCookie = cookieOf(page, '__Host-gb_consent');
    const consent = /name="consent_token" value="([^"]+)"/.exec(page.text)?.[1];
    if (consent === undefined) throw new Error("the core's callback served no consent to give");
    knowSecret(consent);
    reached.operation('oauthCallback', 'hosted_mcp');
    const approved = await asked('her consent', `${core}/oauth/consent`, 302, {
        method: 'POST', headers: { ...FORM, cookie: `${consentCookie}; ${stateCookie}` }, body: new URLSearchParams({ consent_token: consent, decision: 'approve' }).toString(),
    });
    const back = URL.parse(String(approved.headers.location));
    const code = back?.searchParams.get('code');
    if (`${back?.origin}${back?.pathname}` !== APP_REDIRECT_URI || back?.searchParams.get('state') !== state || back.searchParams.get('iss') !== core || !code) {
        throw new Error('her consent did not send the host back where and with what it asked');
    }
    knowSecret(code);
    reached.operation('oauthConsent', 'hosted_mcp');
    const granted = await grantedAt(installed, halt, exchange, resource, { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: settings.mcpClient, redirect_uri: APP_REDIRECT_URI });
    reached.operation('oauthToken', 'hosted_mcp');
    return granted;
}
