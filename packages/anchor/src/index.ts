// The anchor's verifier, as a client takes it: the format gbkey/1 and the checks a client runs before it trusts a key of the masker,
// and the reply-signing keys looked up by kid with one reread. The CLI and the TypeScript SDK import this entry; the Python SDK takes
// its twin, packages/anchor/python/genesysbrain_anchor/, which passes the same vectors.

export {
    AnchorRefused, CERTIFICATE_TYPE, ENVS, MAX_INSTANT, MAX_NESTING, MAX_PAYLOAD_BYTES, MAX_VERSION, REVOCATION_TYPE, SIGNATURE_BYTES, USES,
    canonicalJson, decodeBase64url, ecPublicKey, encodeBase64url, isKid, nesting, parseCertificate, parseRevocation, thumbprint,
    type AnchorCode, type CertificateBody, type EcPublicJwk, type Env, type RevocationBody, type Slot, type Use,
} from './gbkey.ts';
export {
    SLOTS, acceptRevocation, compileAnchor, memoryAnchorState, unraisedState, verifyCertificate,
    type AnchorSpec, type AnchorState, type AnchorStateSnapshot, type CompiledAnchor, type Expectation, type PinnedRoot,
    type VerifiedKey,
} from './verify.ts';
export { PENDING_LIMIT, REREAD_INTERVAL_S, ReplyKeyDirectory, SharedRereads, type CertificateDocument, type FetchCertificates, type TakeDocument } from './replyKeys.ts';
export { withinDepth } from './jsonDepth.ts';
