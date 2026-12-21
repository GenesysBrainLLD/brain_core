// The calls this package makes to the provider besides the key set's GET: an https POST, and a GET of a user's state, each
// bounded in time and in bytes, the same discipline as the key set's transport (jwks.ts), and the bounded read they use.
//   https alone   a call that carries this service's credentials, or a token to judge, goes over no channel anyone
//                 on the path can read or rewrite. The configuration refuses another scheme; the call refuses it again.
//   no redirect   a redirect is an instruction to send the credentials elsewhere: following it makes the pinned address advisory.
//   a deadline    three seconds unless built with another, and the caller's signal besides: a caller that has given up
//                 stops the call, and the platform's AbortError says so, which tells it from the provider's silence.
//   a ceiling     the answer is read up to a bound, so an answer of any size costs at most that much memory.
//   fetch, once   the platform's fetch is taken when the transport is built, as the key set's is: the suites outside
//                 this package stand a provider in for it the same way (services/core/src/session/testing/).

import { Buffer } from 'node:buffer';

/** What the provider answered: its status, and its body parsed as JSON when it was a 200 that held any. */
export type ProviderAnswer = { readonly status: number; readonly body: unknown };

/** One call: a form, or no body, and the Authorization header it carries. */
export type ProviderRequest = {
    readonly form: Readonly<Record<string, string>> | null;
    readonly authorization: string;
    readonly signal?: AbortSignal;
};

/** A POST to the provider. Any failure to complete it throws; a status is an answer, not a failure. */
export type ProviderPost = (uri: string, request: ProviderRequest) => Promise<ProviderAnswer>;

export type HttpsProviderPostOptions = {
    readonly timeoutMs?: number;
    readonly maxBytes?: number;
    /** Injected so the transport's own refusals are testable without a network. */
    readonly fetchImpl?: typeof fetch;
};

/**
 * A body read up to `maxBytes`, or a refusal past it. `response.text()` would buffer whatever the endpoint sends,
 * which on a call this service makes on an unauthenticated client's behalf is somebody else's memory budget.
 */
export async function readBounded(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<Buffer> {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value === undefined) continue;
        size += value.byteLength;
        if (size > maxBytes) {
            await reader.cancel();
            throw new Error(`the provider's answer exceeded ${maxBytes} bytes`);
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks);
}

/** The production transport for the provider's POSTs. */
export function createHttpsProviderPost(options: HttpsProviderPostOptions = {}): ProviderPost {
    const timeoutMs = options.timeoutMs ?? 3000;
    const maxBytes = options.maxBytes ?? 64 * 1024;
    const post = options.fetchImpl ?? fetch;

    return async function providerPost(uri: string, request: ProviderRequest): Promise<ProviderAnswer> {
        if (new URL(uri).protocol !== 'https:') throw new Error('a call to the provider must be https');
        const deadline = AbortSignal.timeout(timeoutMs);
        const response = await post(uri, {
            method: 'POST',
            redirect: 'error',
            headers: {
                accept: 'application/json',
                authorization: request.authorization,
                ...(request.form === null ? {} : { 'content-type': 'application/x-www-form-urlencoded' }),
            },
            ...(request.form === null ? {} : { body: new URLSearchParams(request.form).toString() }),
            signal: request.signal === undefined ? deadline : AbortSignal.any([deadline, request.signal]),
        });
        // Only a 200 is read: every other status is an answer by itself, and its body is the provider's prose.
        if (response.status !== 200) {
            await response.body?.cancel();
            return { status: response.status, body: undefined };
        }
        if (response.body === null) return { status: 200, body: undefined };
        const bytes = await readBounded(response.body, maxBytes);
        return { status: 200, body: bytes.length === 0 ? undefined : JSON.parse(bytes.toString('utf8')) as unknown };
    };
}

/** A GET of the provider's, with the Authorization header it carries: the user's state by subject (userState.ts). Any failure to complete it throws; a status is an answer. */
export type ProviderGet = (uri: string, request: { readonly authorization: string; readonly signal?: AbortSignal }) => Promise<ProviderAnswer>;

/** The production transport for the provider's GETs, under the POST's discipline: https alone, no redirect, a deadline, a ceiling. */
export function createHttpsProviderGet(options: HttpsProviderPostOptions = {}): ProviderGet {
    const timeoutMs = options.timeoutMs ?? 3000;
    const maxBytes = options.maxBytes ?? 64 * 1024;
    const get = options.fetchImpl ?? fetch;

    return async function providerGet(uri, request): Promise<ProviderAnswer> {
        if (new URL(uri).protocol !== 'https:') throw new Error('a call to the provider must be https');
        const deadline = AbortSignal.timeout(timeoutMs);
        const response = await get(uri, {
            method: 'GET',
            redirect: 'error',
            headers: { accept: 'application/json', authorization: request.authorization },
            signal: request.signal === undefined ? deadline : AbortSignal.any([deadline, request.signal]),
        });
        if (response.status !== 200) {
            await response.body?.cancel();
            return { status: response.status, body: undefined };
        }
        if (response.body === null) return { status: 200, body: undefined };
        const bytes = await readBounded(response.body, maxBytes);
        return { status: 200, body: bytes.length === 0 ? undefined : JSON.parse(bytes.toString('utf8')) as unknown };
    };
}
