// A logout everywhere's other half: the subject's sessions at the provider ended, so that no token the provider issued
// them before is admitted at the next exchange (admission.ts), and no refresh of theirs yields a new one.
// NO STANDARD ENDS EVERY SESSION OF A SUBJECT: OpenID Connect's logouts end one session, from the browser (RP-initiated)
// or from the provider towards the relying party (back-channel). So the call is the plainest one a provider's administrative
// interface takes, and the deployment says where: a token for this service from the provider's token endpoint (RFC 6749,
// 4.4, the client credentials grant), then a POST carrying it to the configured end-sessions address, the subject in its
// path. What makes it one product's call is the address, a value in the deployment's environment; nothing here names a product.
// THE ANSWER is a closed one: the sessions ended, or the provider knows no such subject (a deletion ended them already);
// anything else is SessionTerminationFailed with a closed reason, and the caller -- the logout everywhere, which revokes
// our own sessions whatever this answers (services/core/src/session/subjectSessions.ts) -- reports it.

import type { ClientCredentials } from './clientCredentials.ts';
import { SUBJECT_PLACEHOLDER } from './configuration.ts';
import { SessionTerminationFailed } from './errors.ts';
import type { ProviderPost } from './providerHttps.ts';
import { grantServiceToken, ServiceTokenUnavailable } from './serviceToken.ts';

/** What a logout everywhere at the provider found: the sessions ended, or no such subject there. */
export type SessionsEnded = 'ended' | 'subject_unknown';

/**
 * The provider's half of a logout everywhere and of the closure of a compromise. Built apart from the verifier: a request's path
 * holds neither, and the exchange is handed it for the closure alone (services/core/src/session/mint.ts).
 */
export type SessionTerminator = {
    /** Every session of `subject` at the provider ended, or a SessionTerminationFailed. */
    endSessions(subject: string, options?: { readonly signal?: AbortSignal }): Promise<SessionsEnded>;
};

export type TerminationOptions = {
    readonly tokenUri: string;
    readonly endSessionsUriTemplate: string;
    readonly client: ClientCredentials;
    readonly post: ProviderPost;
};

export function createTermination(options: TerminationOptions): SessionTerminator {
    const { tokenUri, endSessionsUriTemplate, client, post } = options;

    async function grantedToken(signal: AbortSignal | undefined): Promise<string> {
        try {
            return await grantServiceToken(post, tokenUri, client, signal);
        } catch (error) {
            if (error instanceof ServiceTokenUnavailable) throw new SessionTerminationFailed('credentials_unavailable');
            throw error;
        }
    }

    return Object.freeze({
        async endSessions(subject: string, endOptions: { readonly signal?: AbortSignal } = {}): Promise<SessionsEnded> {
            // A subject that names nobody has no sessions anywhere, and an empty path segment could reach another
            // resource of the provider's; so could `.` and `..`, which a URL reads as path segments and resolves away
            // -- encoded too, since `%2e` is a dot to it --, carrying this service's token to an address the template
            // does not name. Nothing is sent for any of them.
            if (typeof subject !== 'string' || subject.length === 0 || subject === '.' || subject === '..') return 'subject_unknown';
            // The template carries the placeholder as a whole segment of its path and is written as a URL writes it,
            // both read off its structure at start-up (configuration.ts), so a subject encoded is a segment of its own
            // but for those two: the address is the one a reader of the configuration sees.
            const address = endSessionsUriTemplate.replace(SUBJECT_PLACEHOLDER, encodeURIComponent(subject));
            const { signal } = endOptions;
            const granted = await grantedToken(signal);
            let answer: Awaited<ReturnType<ProviderPost>>;
            try {
                answer = await post(address, { form: null, authorization: `Bearer ${granted}`, signal });
            } catch {
                if (signal?.aborted === true) throw signal.reason;
                throw new SessionTerminationFailed('termination_unavailable');
            }
            if (answer.status === 204 || answer.status === 200) return 'ended';
            if (answer.status === 404) return 'subject_unknown';
            throw new SessionTerminationFailed('termination_unavailable');
        },
    });
}
