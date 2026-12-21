// The client's package: what a client that seals holds and signs, on WebCrypto alone (globalThis.crypto.subtle), with no dependency
// and no module of Node's, a document's pages sent one envelope each (packages/client/src/document.ts), and the reply the core
// encrypts for it, opened (packages/client/src/reply.ts), its rendering's values beside their tags and what a person reads of them
// (packages/client/src/rendering.ts). The CLI, the SDKs and the local MCP seal with it. The anchor's verifier is
// packages/client/src/anchor.ts; the normative text is docs/architecture/formats/client.md, with packages/client/vectors.json, which the Python
// twin (packages/anchor/python/genesysbrain_client/) passes too; the client format's table of each function in both clients names what this
// entry exports.

export { htuOf, originProblem } from '../../seal/src/htu.ts';
export { newNonceSalt, nonceCommitment } from './commitment.ts';
export { credentialDigest, fromBase64url, toBase64url } from './encoding.ts';
export {
    DEFAULT_MAX_ATTEMPTS, DEFAULT_RETRY_DELAY_MS, DocumentStopped, MAX_CONTENT_UNITS, MAX_PAGE_LIST_RUNS, MAX_PAGE_NUMBER, PageAttemptsSpent, PageRefused, PageUnsendable,
    WHITE_SPACE, ingestDocument, newDocumentId, type DocumentAnswer, type DocumentIngest, type DocumentIngested, type DocumentPage, type DocumentRequest, type DocumentVersion,
    type PageIngested, type PageProblem,
} from './document.ts';
export { sealEnvelope, type EnvelopeRequest, type IngressKey } from './envelope.ts';
export { inClientForm, newMemoryId } from '../../masker-wire/src/index.ts';
export {
    exportClientKey, generateClientKey, generateReplyKey, importClientKey, importClientKeyPkcs8, thumbprintOf, type KeyHeld, type PrivateKeyJwk, type PublicKeyJwk,
} from './keys.ts';
export { openReply, type ReplyExpectation, type ReplyOpened } from './reply.ts';
export { SEALED_CLEAR, render, rendered, shownText, tagsIn, type HeldReason, type TagValue, type UnsurePair } from './rendering.ts';
export { REPLY_REFUSALS, type ReplyRefusal } from '../../seal/src/formats.ts';
export {
    effectHeadersDigest, envelopeProof, exchangeProof, keyProof, requestProof, rotationProofs,
    type EnvelopeProofInput, type ExchangeProofInput, type KeyProofInput, type RequestProofInput, type RotationProofInput, type RotationRequest,
} from './proofs.ts';
