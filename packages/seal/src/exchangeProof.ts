// The proof of possession an exchange carries (docs/architecture/formats/client.md): an ES256 JWS of the key the body presents, `typ`
// gbexch-proof+jws, over the canonical JSON { htm, htu, iat, ath, closure? }, `ath` the SHA-256 of the provider's token, `htu` in
// a request proof's form and under its comparison, on a route that declares no query. The key is the body's, `clientKey`, and the
// header carries none: a proof verifies under the key it is presented with or it proves nothing.
//
// THE CLOSURE OF A COMPROMISE IS UNDER THE PROOF: `closure`, EXCHANGE_CLOSURE, exactly when the body asks for one (a string: the
// canonical form every proof is written in holds no boolean, packages/anchor/src/canonicalJson.ts). Outside it, whoever saw one
// exchange's body within its window could revoke every session of its subject by adding the member, or take it away from an
// honest closure and still be answered 201, its client believing the thief closed out. EVERY FAILURE IS ONE ANSWER at the route,
// exchange_proof_invalid: the action, restart_login, is the same for each.

import type { EcPublicJwk } from '../../anchor/src/index.ts';
import { EXCHANGE_PROOF_TYP, withinProofWindow } from './formats.ts';
import { htuNamesWithNoQuery } from './htu.ts';
import { sha256Base64url } from './requestProof.ts';
import { readSignedProof, signedProofVerifies, type ProofForm } from './signedProof.ts';

export { EXCHANGE_PROOF_TYP } from './formats.ts';

const FORM: ProofForm = { typ: EXCHANGE_PROOF_TYP, carriesKey: false, required: { htm: 'method', htu: 'url', iat: 'instant', ath: 'digest' }, optional: { closure: 'closure' } };

/** The exchange a proof is compared with. */
export type ExchangeUnderProof = {
    readonly method: string;
    /** The request target as received. */
    readonly target: string;
    /** The provider's token the body presents. */
    readonly providerToken: string;
    /** The key the body presents, held to its grammar already. */
    readonly clientKey: EcPublicJwk;
    /** Whether the body asks for the closure of a compromise. */
    readonly closeCompromise?: boolean;
};

/** Whether `proof` holds for this exchange: its form, its method, URL, token and window, then its signature, in memory. */
export function exchangeProofHolds(proof: unknown, exchange: ExchangeUnderProof, origins: readonly string[], nowMs: number): boolean {
    const read = readSignedProof(proof, FORM);
    if (!read.ok) return false;
    const { htm, htu, iat, ath, closure } = read.payload;
    return htm === exchange.method && htuNamesWithNoQuery(htu, origins, exchange.target) && ath === sha256Base64url(exchange.providerToken)
        && (closure !== undefined) === (exchange.closeCompromise === true)
        && withinProofWindow(iat as number, nowMs) && signedProofVerifies(read, exchange.clientKey);
}
