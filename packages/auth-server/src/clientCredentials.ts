// The deployment's own client at the provider: who this service is when it asks the provider about a token's subject
// at the exchange (admission.ts), and when it ends a subject's sessions there (termination.ts).
//
// THE SECRET IS NOT A PROPERTY. A configuration is an object, and an object reaches places nobody audits: a
// JSON.stringify in an error report, a util.inspect in a crash dump, a log line that spreads it. So the secret lives in
// a WeakMap keyed by the credentials, readable from this module alone, and what the object carries is the client's id:
// `JSON.stringify` writes `{"id":...}` and an inspection shows the id and nothing else. The one way out is the header
// this module builds for a call to the provider.

import { Buffer } from 'node:buffer';

/** The client's secret, by the credentials it belongs to; nothing outside this module can read it. */
const SECRETS = new WeakMap<ClientCredentials, string>();

/** A client id and its secret, as the deployment configured them. Built by configuration.ts alone. */
export class ClientCredentials {
    readonly id: string;

    constructor(id: string, secret: string) {
        this.id = id;
        SECRETS.set(this, secret);
        Object.freeze(this);
    }

    /** What a serialisation of the configuration may carry: the id, never the secret. */
    toJSON(): { readonly id: string } {
        return { id: this.id };
    }
}

/**
 * The HTTP Basic credentials of RFC 6749, 2.3.1: the id and the secret, each form-encoded first, joined by a colon,
 * in base64. A secret holding a colon or a non-ASCII character is sent as its encoding says, so the provider reads
 * the secret it issued.
 */
export function basicAuthorization(client: ClientCredentials): string {
    const secret = SECRETS.get(client);
    if (secret === undefined) throw new Error('these client credentials were not built by the configuration');
    const encode = (value: string): string => new URLSearchParams({ v: value }).toString().slice(2);
    return `Basic ${Buffer.from(`${encode(client.id)}:${encode(secret)}`, 'utf8').toString('base64')}`;
}
