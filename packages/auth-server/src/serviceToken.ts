// The token this service is granted for its own calls to the provider's administration, a logout everywhere's
// (termination.ts) and the user's state by subject (userState.ts): the client credentials grant of RFC 6749, 4.4, at the
// provider's token endpoint, with this service's client. One copy of the grant and of what its answer must be, each caller
// reducing its failure to a reason of its own.

import { basicAuthorization, type ClientCredentials } from './clientCredentials.ts';
import type { ProviderPost } from './providerHttps.ts';

/** A token this service is granted is a few kilobytes; one past this is not a token. */
const GRANTED_TOKEN_MAX_LENGTH = 16 * 1024;

/** The grant failed: the provider could not be asked, refused, or answered no bearer token. Its caller names the reason. */
export class ServiceTokenUnavailable extends Error {
    constructor() {
        super('this service was granted no token');
        this.name = 'ServiceTokenUnavailable';
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A token for this service, from `tokenUri` with `client`'s credentials, or ServiceTokenUnavailable; a caller that gave up gets
 * its own signal's reason, which is no failure of the provider's.
 */
export async function grantServiceToken(post: ProviderPost, tokenUri: string, client: ClientCredentials, signal: AbortSignal | undefined): Promise<string> {
    let answer: Awaited<ReturnType<ProviderPost>>;
    try {
        answer = await post(tokenUri, { form: { grant_type: 'client_credentials' }, authorization: basicAuthorization(client), signal });
    } catch {
        if (signal?.aborted === true) throw signal.reason;
        throw new ServiceTokenUnavailable();
    }
    if (answer.status !== 200 || !isRecord(answer.body)) throw new ServiceTokenUnavailable();
    const { access_token: granted, token_type: kind } = answer.body;
    if (typeof granted !== 'string' || granted.length === 0 || granted.length > GRANTED_TOKEN_MAX_LENGTH
        || /\s/.test(granted) || typeof kind !== 'string' || kind.toLowerCase() !== 'bearer') {
        throw new ServiceTokenUnavailable();
    }
    return granted;
}
