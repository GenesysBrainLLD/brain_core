// The authorization server's sign-in at the provider: the hosted MCP's authorization server, in the core, delegates a person's
// sign-in to the identity provider with OpenID Connect's code flow, and this package alone knows the provider is behind it. Its
// own PKCE (S256), `state` and `nonce`; the code its callback receives exchanged at the provider's token endpoint with this
// service's client credentials; the ID token that answers it verified by the port's own verification -- the configured issuer,
// the audience this service's client, the key set, the age -- and held to the sign-in's nonce. Nothing of the provider's answer
// leaves here but the verified subject: no access token, no refresh token is kept, and the user's state at every mint after it
// is asked by subject (userState.ts). THE REQUEST asks for the `openid` scope alone, which OpenID Connect requires for an ID
// token: the sign-in reads who the person is, never what they may do. The authorization endpoint and the callback are pinned in
// the configuration, never read from a discovery document or a request. THE CALLBACK'S `iss` (RFC 9207), when sent, must be the
// configured issuer: an answer of another provider, mixed up by a browser running two flows, is refused before its code is sent.

import { basicAuthorization, type ClientCredentials } from './clientCredentials.ts';
import { SignInRefused, TokenRejected } from './errors.ts';
import type { ProviderPost } from './providerHttps.ts';
import type { VerifiedSubject } from './verifiedSubject.ts';

/** The authorization server's sign-in at the provider: where the browser goes, and what its return is worth. */
export type ProviderSignIn = {
    /**
     * The provider's authorization endpoint, for a sign-in of this service's client back to its configured callback, with the
     * flow's `state`, its `nonce` and the S256 challenge of its PKCE verifier.
     */
    authorizationUrl(request: { readonly state: string; readonly nonce: string; readonly codeChallenge: string }): string;
    /**
     * The code the callback received exchanged at the provider, with the flow's PKCE verifier and this service's credentials; the ID
     * token answered verified, its nonce the flow's: the subject. `iss`, the callback's issuer if it named one. Refuses with
     * SignInRefused; a `signal` that aborts stops it with its own reason, which is no refusal.
     */
    signedIn(code: string, request: { readonly codeVerifier: string; readonly nonce: string; readonly iss: string | null; readonly signal?: AbortSignal }): Promise<VerifiedSubject>;
};

export type ProviderSignInOptions = {
    readonly issuer: string;
    readonly authorizationUri: string;
    readonly redirectUri: string;
    readonly tokenUri: string;
    readonly client: ClientCredentials;
    readonly post: ProviderPost;
    /** The port's verification of a token, local: an ID token is verified as every token the port takes. */
    readonly verify: (token: string) => Promise<VerifiedSubject>;
};

/** An ID token is a few kilobytes; one past this is not a token. */
const ID_TOKEN_MAX_LENGTH = 16 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createSignIn(options: ProviderSignInOptions): ProviderSignIn {
    const { issuer, authorizationUri, redirectUri, tokenUri, client, post, verify } = options;
    return Object.freeze({
        authorizationUrl(request: { readonly state: string; readonly nonce: string; readonly codeChallenge: string }): string {
            const query = new URLSearchParams([
                ['response_type', 'code'], ['client_id', client.id], ['redirect_uri', redirectUri], ['state', request.state],
                ['nonce', request.nonce], ['code_challenge', request.codeChallenge], ['code_challenge_method', 'S256'],
            ]);
            // The openid scope alone: OpenID Connect's, which asks for the ID token and nothing it could authorize.
            return `${authorizationUri}?scope=openid&${query.toString()}`;
        },
        async signedIn(code: string, request: { readonly codeVerifier: string; readonly nonce: string; readonly iss: string | null; readonly signal?: AbortSignal }): Promise<VerifiedSubject> {
            const { signal } = request;
            if (request.iss !== null && request.iss !== issuer) throw new SignInRefused('issuer_mismatch');
            let answer: Awaited<ReturnType<ProviderPost>>;
            try {
                answer = await post(tokenUri, {
                    form: { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: request.codeVerifier },
                    authorization: basicAuthorization(client), signal,
                });
            } catch {
                if (signal?.aborted === true) throw signal.reason;
                throw new SignInRefused('provider_unavailable');
            }
            if (answer.status !== 200 || !isRecord(answer.body)) throw new SignInRefused('code_refused');
            const { id_token: idToken } = answer.body;
            if (typeof idToken !== 'string' || idToken.length === 0 || idToken.length > ID_TOKEN_MAX_LENGTH) throw new SignInRefused('code_refused');
            let verified: VerifiedSubject;
            try {
                verified = await verify(idToken);
            } catch (error) {
                if (error instanceof TokenRejected) throw new SignInRefused('token_rejected');
                throw error;
            }
            if (verified.nonce !== request.nonce) throw new SignInRefused('nonce_mismatch');
            return verified;
        },
    });
}
