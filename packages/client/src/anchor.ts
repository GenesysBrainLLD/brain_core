// The anchor's verifier, as a client of this package takes it: called, never copied (packages/anchor). A client seals only to a
// key this verifier returned. A module of its own, outside the package's entry: the anchor is on node:crypto, so the CLI and the
// TypeScript SDK import it here, and the console in a browser needs its WebCrypto build, held to the same vectors, when it is built.

export {
    AnchorRefused, ENVS, ReplyKeyDirectory, SharedRereads, acceptRevocation, compileAnchor, memoryAnchorState, nesting, parseCertificate, unraisedState, verifyCertificate,
    withinDepth,
    type AnchorCode, type AnchorSpec, type AnchorState, type AnchorStateSnapshot, type CertificateDocument, type CompiledAnchor, type Env, type Expectation,
    type VerifiedKey,
} from '../../anchor/src/index.ts';
