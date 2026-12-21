// The exchange's second question: is the subject of a token that has passed every local check still admitted by the
// provider? Asked ONCE PER EXCHANGE, never per request, which keeps the provider off the path of the requests that follow.
// THE QUESTION IS RFC 7662's, TOKEN INTROSPECTION: the token, sent to the pinned introspection address with this service's
// client credentials, and the provider's `active`, its state of the user and of the session the token came from: a subject
// disabled or deleted there, or whose sessions there ended, makes the token inactive while its signature and `exp` still
// verify. A record lookup of the user would miss a logout everywhere, which ends those sessions: the old token would still mint.
// WHAT IS READ is `active`, and `sub` when present: a provider that vouches for another subject does not admit this one.
// The rest, roles included, never leaves this module, and its variable is not called `claims`, on purpose: the claims the
// port reads are the token's. FAILS CLOSED: no answer, a status other than 200, a body outside the protocol, a non-boolean
// `active`, each is `state_unavailable`; a caller that gave up gets its own AbortError back, not an unavailable provider's.

import { basicAuthorization, type ClientCredentials } from './clientCredentials.ts';
import { AdmissionRefused } from './errors.ts';
import type { ProviderPost } from './providerHttps.ts';

export type AdmissionOptions = {
    readonly introspectionUri: string;
    readonly client: ClientCredentials;
    readonly post: ProviderPost;
};

/** The provider's half of `admit`. */
export type Admission = {
    /** Resolves if the provider holds `token` active for `subject`; refuses with AdmissionRefused otherwise. */
    ask(token: string, subject: string, signal?: AbortSignal): Promise<void>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createAdmission(options: AdmissionOptions): Admission {
    const { introspectionUri, client, post } = options;
    return Object.freeze({
        async ask(token: string, subject: string, signal?: AbortSignal): Promise<void> {
            let answer: Awaited<ReturnType<ProviderPost>>;
            try {
                answer = await post(introspectionUri, { form: { token }, authorization: basicAuthorization(client), signal });
            } catch {
                if (signal?.aborted === true) throw signal.reason;
                // A refused connection, a deadline, a redirect, an answer past its ceiling or not JSON: one refusal,
                // and nothing of the error goes with it.
                throw new AdmissionRefused('state_unavailable');
            }
            if (answer.status !== 200 || !isRecord(answer.body)) throw new AdmissionRefused('state_unavailable');
            const { active, sub } = answer.body;
            if (active === false) throw new AdmissionRefused('not_admitted');
            if (active !== true) throw new AdmissionRefused('state_unavailable');
            if (sub !== undefined && sub !== subject) throw new AdmissionRefused('not_admitted');
        },
    });
}
