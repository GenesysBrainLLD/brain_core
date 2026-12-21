// TEST MATERIAL ONLY. A double of a gateway compatible with OpenAI's API, as the client's contract with one reads it
// (outcomes.ts): its base address the server's root, OpenAI's answers and errors relayed as OpenAI gives them, and the five
// codes of its own the client acts on, each in OpenAI's error object -- its `message`, `type`, `param` and `code` --, with
// `retry-after` in whole seconds where it gives one. Nothing else: no member, header or code but the contract's.

import { doubleServer, type Answer, type DoubleServer, type Script } from './server.ts';

export { type Answer, type DoubleServer, type Received, type Script } from './server.ts';

/** The codes of a gateway's own the client acts on, each with the status the gateway answers it with. */
export const GATEWAY_CODES = Object.freeze({
    tenant_offboarded: 403,
    budget_exhausted: 402,
    idempotency_key_replayed: 409,
    all_providers_rejected: 502,
    upstream_content_filtered: 502,
} as const);

export type GatewayCode = keyof typeof GATEWAY_CODES;

/** OpenAI's error type for a status, as an answer in OpenAI's shape gives it. */
const typeOf = (status: number): string => {
    if (status === 402) return 'insufficient_quota';
    if (status === 403) return 'permission_error';
    return status >= 500 ? 'server_error' : 'invalid_request_error';
};

/** A refusal of the gateway's own, in OpenAI's error shape: its code, its status, and `retry-after` in whole seconds when given. */
export function gatewayError(code: GatewayCode, options: { readonly retryAfter?: number } = {}): Answer {
    const status = GATEWAY_CODES[code];
    return {
        status,
        headers: options.retryAfter === undefined ? {} : { 'retry-after': String(options.retryAfter) },
        body: { error: { message: 'the gateway refused the request', type: typeOf(status), param: null, code } },
    };
}

/** The gateway's double, answering by `script`; its base address is the server's root, as a gateway's may be. */
export function gatewayDouble(script: Script): Promise<DoubleServer> {
    return doubleServer(script, '');
}
