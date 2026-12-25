// The rehearsal's people at the installation's issuer, a Keycloak realm as tools/idp makes one: each made under a name of the run's own by
// the rehearsal's confidential client, whose service account manages the realm's users, and found again by that name, whatever became of
// the answer that made her. And her sign-in as her browser makes it, through the realm's login form: her password and her cookies, held in
// a file of the run's alone, go only to the issuer's origin, each address held to it before anything is sent; and the address the issuer
// sends her back to is the one the request named, its state the request's own, before anyone follows it. No error here quotes an address's
// query, a page or a body: what was asked, and the answer's status.

import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { APP_REDIRECT_URI, cookieHeader, cookiesAfter, loginFormOf } from '../idp/keycloak.ts';
import { knowSecret } from '../../packages/sdk/src/index.ts';
import { keptJson } from './contracts.ts';

/** A person the rehearsal made at the issuer: her name there, her subject, and the file that holds what signs her in. */
export type Person = { readonly label: string; readonly username: string; readonly subject: string; readonly file: string };

/** Where a person signs in: the issuer's name, and the address an authorization request goes to. */
type SignInAt = { readonly issuer: string; readonly authorizationEndpoint: string };

/** What a person's file holds, the user's alone (0600): where she signs in, her password and her browser's cookies there. */
export type PersonFile = SignInAt & { readonly username: string; readonly password: string; readonly jar: ReadonlyArray<readonly [string, string]> };

export type Issuer = {
    /** The subject of the person of a name, or null where the issuer has none. */
    found(username: string): Promise<string | null>;
    /** A person made under `username`, her file written at `file`: read back by her name, so that an answer lost or short is not a person lost. */
    make(label: string, username: string, file: string): Promise<Person>;
    /** A person who is there given a new password, her file written anew: what signs her in once the file that did is gone. */
    renewed(label: string, username: string, file: string): Promise<Person>;
    /** The person of a name removed, where there is one. */
    remove(username: string): Promise<void>;
    /** Her sign-in as her browser makes it, from an authorization request at the issuer: the address she is sent back to, held, not yet followed. */
    signedIn(person: Person, start: string, returnsTo: string): Promise<URL>;
    /** Her ID token at the app's client, its nonce `nonce`, through her browser and the code's exchange. */
    idToken(person: Person, nonce: string): Promise<string>;
};

/** The header of a form's body, as a browser posts one. */
export const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

/** How long an answer of the issuer's is waited for: twice what tools/idp waits for one, which it asks of its own machine. */
const ANSWER_MS = 20_000;

/** The redirects a sign-in follows at the issuer: one with her session, two with the form, and as many again for a realm that adds its own. */
const HOPS_MOST = 6;

const asked = (url: string, init: RequestInit = {}): Promise<Response> => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(ANSWER_MS), ...init });

async function answered(what: string, answer: Promise<Response>, statuses: readonly number[]): Promise<Response> {
    const got = await answer.catch(() => null);
    if (got === null) throw new Error(`${what}: the issuer did not answer`);
    if (!statuses.includes(got.status)) throw new Error(`${what}: the issuer answered ${got.status}`);
    return got;
}

/** An address without its query, as an error names it. */
const bare = (url: URL): string => `${url.origin}${url.pathname}`;

/**
 * An authorization request as her browser takes it, held before anything is sent: at the issuer's own endpoint, with a state, and sending
 * her back to `returnsTo` alone.
 */
function requestOf(at: SignInAt, start: string, returnsTo: string): { readonly state: string } {
    const request = new URL(start);
    const state = request.searchParams.get('state') ?? '';
    if (bare(request) !== at.authorizationEndpoint) throw new Error(`the sign-in starts at ${bare(request)}, not at the issuer's authorization endpoint`);
    if (request.searchParams.get('redirect_uri') !== returnsTo) throw new Error('the sign-in would come back to an address that is not the one expected');
    if (state === '') throw new Error('the sign-in carries no state');
    knowSecret(state);
    return { state };
}

/** Where the issuer sent her, held before anyone follows it: the address expected, the request's state, the issuer's own name, and a code. */
function returned(at: SignInAt, back: URL, returnsTo: string, state: string): URL {
    const given = back.searchParams;
    if (bare(back) !== returnsTo) throw new Error(`the issuer sent her to ${bare(back)}, not to ${returnsTo}`);
    if (given.get('state') !== state) throw new Error("the issuer sent her back with another request's state");
    if (given.has('iss') && given.get('iss') !== at.issuer) throw new Error("the issuer sent her back in another issuer's name");
    const code = given.get('code') ?? '';
    if (code === '') throw new Error('the issuer sent her back with no code');
    knowSecret(code);
    return back;
}

/**
 * The sign-in of the person of `file` from `start`, an authorization request at her issuer: its answers followed as her browser follows
 * them, its login form filled where it serves one, her cookies kept in her file. The address she is sent back to, held, not yet followed.
 */
export async function signedIn(file: string, start: string, returnsTo: string): Promise<URL> {
    const held = keptJson<PersonFile>(file);
    knowSecret(held.password);
    const { state } = requestOf(held, start, returnsTo);
    const origin = new URL(held.issuer).origin;
    let jar = new Map(held.jar);
    const took = (answer: Response): void => {
        jar = cookiesAfter(jar, answer);
        for (const value of jar.values()) knowSecret(value);
        writeFileSync(file, JSON.stringify({ ...held, jar: [...jar] }), { mode: 0o600 });
    };
    const cookies = () => (jar.size === 0 ? {} : { cookie: cookieHeader(jar) });
    let next = new URL(start);
    for (let hop = 0; hop < HOPS_MOST; hop += 1) {
        let answer = await answered(`${held.username} signing in`, asked(next.href, { redirect: 'manual', headers: cookies() }), [200, 302, 303]);
        took(answer);
        if (answer.status === 200) {
            const form = loginFormOf(await answer.text());
            if (form === undefined) throw new Error(`${held.username} signing in: the issuer's page holds no login form`);
            const action = new URL(form, next);
            if (action.origin !== origin) throw new Error(`${held.username} signing in: the login form posts to ${action.origin}, not to the issuer`);
            answer = await answered(`${held.username} signing in`, asked(action.href, {
                method: 'POST', redirect: 'manual', headers: { ...FORM, ...cookies() },
                body: new URLSearchParams({ username: held.username, password: held.password, credentialId: '' }).toString(),
            }), [302, 303]);
            took(answer);
        }
        next = new URL(String(answer.headers.get('location')), next);
        if (next.origin !== origin) return returned(held, next, returnsTo, state);
    }
    throw new Error(`${held.username} signing in: more than ${HOPS_MOST} redirects at the issuer`);
}

/** The realm `url` names, through the rehearsal's client: its endpoints from its discovery document, each at the issuer's own origin. */
export async function issuerAt(options: { readonly issuer: string; readonly client: string; readonly secretFile: string; readonly appClient: string }): Promise<Issuer> {
    const { issuer } = options;
    const origin = new URL(issuer).origin;
    const discovery = (await (await answered('the discovery document', asked(`${issuer}/.well-known/openid-configuration`), [200])).json()) as Readonly<Record<string, unknown>>;
    if (discovery.issuer !== issuer) throw new Error('the discovery document names another issuer');
    const endpoint = (name: string): string => {
        const address = String(discovery[name]);
        if (!URL.canParse(address) || new URL(address).origin !== origin) throw new Error(`the discovery document's ${name} is not at the issuer's origin`);
        return address;
    };
    const at = { issuer, authorizationEndpoint: endpoint('authorization_endpoint') };
    const tokenEndpoint = endpoint('token_endpoint');
    const realm = issuer.lastIndexOf('/realms/');
    const users = `${issuer.slice(0, realm)}/admin${issuer.slice(realm)}/users`;
    const administering = async (): Promise<{ readonly authorization: string }> => {
        const secret = readFileSync(options.secretFile, 'utf8').trim();
        knowSecret(secret);
        const answer = await answered("the rehearsal's client signing in", asked(tokenEndpoint, {
            method: 'POST', headers: FORM, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: options.client, client_secret: secret }),
        }), [200]);
        const token = ((await answer.json()) as { readonly access_token?: unknown }).access_token;
        if (typeof token !== 'string') throw new Error("the rehearsal's client signing in: the issuer answered no token");
        knowSecret(token);
        return { authorization: `Bearer ${token}` };
    };
    const found = async (username: string): Promise<string | null> => {
        const listed = await answered(`${username}, looked for`, asked(`${users}?${new URLSearchParams({ username, exact: 'true' })}`, { headers: await administering() }), [200]);
        const held = ((await listed.json()) as ReadonlyArray<{ readonly id?: unknown; readonly username?: unknown }>).filter((u) => u.username === username);
        return typeof held[0]?.id === 'string' ? held[0].id : null;
    };
    const passworded = () => {
        const password = randomBytes(18).toString('base64url');
        knowSecret(password);
        return password;
    };
    /** The person of `username`, read back by her name, her file written with the password she was given. */
    const read = async (label: string, username: string, file: string, password: string): Promise<Person> => {
        const subject = await found(username);
        if (subject === null) throw new Error(`${username}: the issuer has no such person`);
        writeFileSync(file, JSON.stringify({ ...at, username, password, jar: [] } satisfies PersonFile), { mode: 0o600 });
        return { label, username, subject, file };
    };
    return {
        found,
        signedIn: (person, start, returnsTo) => signedIn(person.file, start, returnsTo),
        async make(label, username, file) {
            const password = passworded();
            // The answer is not read: lost or short, the person is there by her name, or she is not.
            await asked(users, {
                method: 'POST', headers: { ...(await administering()), 'content-type': 'application/json' },
                body: JSON.stringify({
                    username, enabled: true, email: `${username}@example.invalid`, emailVerified: true, firstName: 'Rehearsal', lastName: label,
                    credentials: [{ type: 'password', value: password, temporary: false }], requiredActions: [],
                }),
            }).catch(() => null);
            return read(label, username, file, password);
        },
        async renewed(label, username, file) {
            const password = passworded();
            const subject = await found(username);
            if (subject === null) throw new Error(`${username}: the issuer has no such person`);
            await answered(`${username}'s new password`, asked(`${users}/${encodeURIComponent(subject)}/reset-password`, {
                method: 'PUT', headers: { ...(await administering()), 'content-type': 'application/json' }, body: JSON.stringify({ type: 'password', value: password, temporary: false }),
            }), [204]);
            return read(label, username, file, password);
        },
        async remove(username) {
            const subject = await found(username);
            if (subject !== null) await answered(`removing ${username}`, asked(`${users}/${encodeURIComponent(subject)}`, { method: 'DELETE', headers: await administering() }), [204, 404]);
        },
        async idToken(person, nonce) {
            const [verifier, state] = [randomBytes(32).toString('base64url'), randomBytes(16).toString('hex')];
            for (const value of [verifier, state]) knowSecret(value);
            const back = await signedIn(person.file, `${at.authorizationEndpoint}?${new URLSearchParams({
                client_id: options.appClient, redirect_uri: APP_REDIRECT_URI, response_type: 'code', scope: 'openid', state, nonce,
                code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
            })}`, APP_REDIRECT_URI);
            const tokens = await answered(`${person.username}'s tokens`, asked(tokenEndpoint, {
                method: 'POST', headers: FORM,
                body: new URLSearchParams({ grant_type: 'authorization_code', client_id: options.appClient, redirect_uri: APP_REDIRECT_URI, code: back.searchParams.get('code') as string, code_verifier: verifier }),
            }), [200]);
            const token = ((await tokens.json()) as { readonly id_token?: unknown }).id_token;
            if (typeof token !== 'string') throw new Error(`${person.username}'s tokens: the issuer answered no ID token`);
            knowSecret(token);
            return token;
        },
    };
}
