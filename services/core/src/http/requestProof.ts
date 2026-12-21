// The one verifier of a request's proof in the core: every route that declares `x-gb-proof: request` calls it, for a session and for
// an API key alike, before any statement. It reads what the proof signs -- the method, the request target as received and never the
// path the boundary took a trailing slash off, the headers of the effect, the body's bytes, the bearer -- and the configured
// origins, never `Host` nor `X-Forwarded-*` (packages/seal/src/requestProof.ts says in which order, and what each refusal means).
// WHAT IT ANSWERS: the thumbprint of the key the proof verified with, which the route hands the one statement it makes, so that the
// statement reads nothing and writes nothing for another key (session/ports.ts, SessionProof; keys/apiKeys.ts, ApiKeyProof); or the
// refusal the request alone decides, a code of its own on the wire, client_proof_stale with the response's Date, the instant the
// proof was held to, by which a client with its clock ahead corrects it. Only a `jwk` that is not the row's is `unauthorized`, which
// depends on the state: the statement's, its reason client_proof_invalid in the outcome. THE VERIFIER IS THE COMPOSITION'S
// (application.ts): no suite hands the application another, so that the real proofs the suites sign (testing/harness.ts) drive it.

import type { IncomingHttpHeaders } from 'node:http';
import { configuredOrigins, verifyRequestProof } from '../../../../packages/seal/src/index.ts';
import type { ProblemAnswer } from './problem.ts';
import { refusedProof } from './answers.ts';

/** The header a request's proof travels in, as Node names it. */
export const REQUEST_PROOF_HEADER = 'gb-request-proof';

/** What a route hands the verifier: its request, as the boundary handed it, and the bearer it presents. */
export type RequestUnderVerification = {
    readonly method: string;
    readonly target: string;
    readonly headers: IncomingHttpHeaders;
    readonly bytes?: Uint8Array;
    readonly bearer: string;
};

/** The thumbprint of the client's key the request's proof verified with, or the refusal the request alone decides. */
export type RequestProofOutcome = { readonly thumbprint: string } | { readonly refusal: ProblemAnswer };

export type RequestProofVerifier = (request: RequestUnderVerification) => RequestProofOutcome;

/** The 401 of a request that carries no proof at all, from its headers alone: what a route with a body refuses before it reads one. */
export function refusedNoRequestProof(headers: IncomingHttpHeaders): ProblemAnswer | null {
    const proof = headers[REQUEST_PROOF_HEADER];
    return proof === undefined || proof === '' ? refusedProof('client_proof_missing') : null;
}

export type RequestProofOptions = {
    /** The core's configured public origins, canonical or refused here: a misconfiguration fails the composition, never a request. */
    readonly origins: readonly string[];
    /** Epoch milliseconds, the instant a proof's window is held to, and the stale answer's Date. */
    readonly now: () => number;
};

/** The verifier of a composition. */
export function createRequestProofVerifier(options: RequestProofOptions): RequestProofVerifier {
    const origins = configuredOrigins(options.origins);
    return (request) => {
        const missing = refusedNoRequestProof(request.headers);
        if (missing !== null) return { refusal: missing };
        const at = options.now();
        const verdict = verifyRequestProof(request.headers[REQUEST_PROOF_HEADER], { method: request.method, target: request.target, bearer: request.bearer, body: request.bytes, headers: request.headers }, origins, at);
        if (verdict.ok) return { thumbprint: verdict.thumbprint };
        return { refusal: refusedProof(verdict.refusal, at) };
    };
}
