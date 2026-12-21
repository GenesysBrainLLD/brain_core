// The provider's state of a user, asked by subject: the authorization server's renewal of an MCP host's credential mints as the
// exchange does, asking the provider at every mint and never at a request, but it holds no token of the provider's to introspect
// -- it keeps none -- so it asks by the subject the grant was made for, with this service's own credentials, as a logout
// everywhere ends a subject's sessions (termination.ts): a token for this service (RFC 6749, 4.4), then a GET of the configured
// address with the subject in its path.
// WHAT IS READ OF THE ANSWER is `enabled`, a boolean, and nothing else: a user the provider disabled renews nothing, one it no
// longer knows (404) neither. No standard names this question, so the address is the deployment's, a value in its environment
// (configuration.ts, defineProviderSignInEndpoints), and nothing here names a product.
// FAILS CLOSED. No token granted, no answer, a status that is neither a state nor an unknown subject, a body that is not a
// state: each is UserStateUnavailable, never a user taken as active. A caller that gave up gets its own signal's reason.

import type { ClientCredentials } from './clientCredentials.ts';
import { SUBJECT_PLACEHOLDER } from './configuration.ts';
import { UserStateUnavailable } from './errors.ts';
import type { ProviderGet, ProviderPost } from './providerHttps.ts';
import { grantServiceToken, ServiceTokenUnavailable } from './serviceToken.ts';

/** What the provider holds of a user: able to sign in, disabled, or no such user. */
export type UserState = 'active' | 'disabled' | 'unknown';

/** The question the authorization server asks at every mint of an MCP host's credential. */
export type UserStateReader = {
    /** The provider's state of `subject` now, or UserStateUnavailable. */
    stateOf(subject: string, options?: { readonly signal?: AbortSignal }): Promise<UserState>;
};

export type UserStateOptions = {
    readonly tokenUri: string;
    readonly userStateUriTemplate: string;
    readonly client: ClientCredentials;
    readonly post: ProviderPost;
    readonly get: ProviderGet;
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createUserState(options: UserStateOptions): UserStateReader {
    const { tokenUri, userStateUriTemplate, client, post, get } = options;
    return Object.freeze({
        async stateOf(subject: string, stateOptions: { readonly signal?: AbortSignal } = {}): Promise<UserState> {
            // As termination.ts says: a subject that names nobody, or a dot segment a URL resolves away, is asked nothing.
            if (typeof subject !== 'string' || subject.length === 0 || subject === '.' || subject === '..') return 'unknown';
            const { signal } = stateOptions;
            let granted: string;
            try {
                granted = await grantServiceToken(post, tokenUri, client, signal);
            } catch (error) {
                if (error instanceof ServiceTokenUnavailable) throw new UserStateUnavailable('credentials_unavailable');
                throw error;
            }
            let answer: Awaited<ReturnType<ProviderGet>>;
            try {
                answer = await get(userStateUriTemplate.replace(SUBJECT_PLACEHOLDER, encodeURIComponent(subject)), { authorization: `Bearer ${granted}`, signal });
            } catch {
                if (signal?.aborted === true) throw signal.reason;
                throw new UserStateUnavailable('state_unavailable');
            }
            if (answer.status === 404) return 'unknown';
            if (answer.status !== 200 || !isRecord(answer.body) || typeof answer.body.enabled !== 'boolean') throw new UserStateUnavailable('state_unavailable');
            return answer.body.enabled ? 'active' : 'disabled';
        },
    });
}
