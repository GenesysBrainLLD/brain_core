// The TypeScript SDK of GenesysBrain, what a program uses of it: the client of the operations the core serves, made from the table the
// generator writes from the surface's emissions (generated.ts), sealing and signing with the client's package (packages/client); a secret
// in a type that does not print; one class of refusal. On Node: the anchor's verifier is on node:crypto. The package a release holds has
// this entry and is made of what it reaches (tools/release/packages.ts); index.ts, a clone's, gives the tables of the CLI and of the local
// MCP server besides.

export { GenesysBrain, answersPage, connectProblem, fieldsRefused, mergedAnchorState, resumptionProblem, wholeProblem, type AnchorStateStore, type CallOptions, type CertificateStore, type ClientOptions, type Credential, type DocumentInput, type OperationMethods, type PageOptions, type PagedOperationId } from './client.ts';
export { GenesysBrainError, refusedHere, stepOfCode, type DocumentPageAdmitted, type DocumentStop, type GenesysBrainErrorInit, type ProblemAction, type RefusalCode, type WriteSent } from './errors.ts';
export { CLIENT_PROBLEMS, CLIENT_STEPS, OPERATIONS, PROBLEMS, RELEASE, SCHEMAS } from './generated.ts';
export type * from './generated.ts';
export { REDACTED, SECRET_MIN_LENGTH, Secret, knowSecret, redact, redactJson } from './secret.ts';
export type * from './table.ts';
export { exportClientKey, generateClientKey, importClientKey, importClientKeyPkcs8, newNonceSalt, nonceCommitment, type KeyHeld } from '../../client/src/index.ts';
export { SEALED_CLEAR, render, shownText, tagsIn, type HeldReason, type TagValue, type UnsurePair } from '../../client/src/rendering.ts';
export type { HandleResult, UndefinedResult } from '../../seal/src/frame.ts';
