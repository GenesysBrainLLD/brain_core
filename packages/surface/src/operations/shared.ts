// What the operations' declarations share: the problem response, the boundary's common one, the media types, the
// headers a response with a secret carries, and the CLI's store for a secret it does not print.

import { z } from '../zod.ts';
import type { CliProjection, CliStore, Header, MediaType, Reference } from '../model.ts';

/** The problem response every refusal answers (components.responses.Problem). */
export const PROBLEM: Reference = { $ref: '#/components/responses/Problem' };

/** The problem response at each of `statuses`. */
export function problems(...statuses: string[]): Record<string, Reference> {
    return Object.fromEntries(statuses.map((status) => [status, PROBLEM]));
}

/**
 * The boundary's common response (components.responses.BoundaryProblem): the codes the core's boundary answers on any
 * of its operations, before the operation's route or around it, described once.
 */
export const BOUNDARY_PROBLEM: Reference = { $ref: '#/components/responses/BoundaryProblem' };

/**
 * The boundary's common response at `default`, beside an operation's own responses by status: spread once into the
 * responses of every operation of a plane the core's boundary serves, the core's and the internal one, built or
 * planned. An edge operation takes the edge's own (edgeProblem): the edge is the masker's boundary.
 */
export function boundaryProblem(): { readonly default: Reference } {
    return { default: BOUNDARY_PROBLEM };
}

/** The edge's common response (components.responses.EdgeProblem): the codes the masker's boundary answers on any of the edge's operations. */
export const EDGE_PROBLEM: Reference = { $ref: '#/components/responses/EdgeProblem' };

/** The edge's common response at `default`, spread once into the responses of every operation of the edge's plane, built or planned. */
export function edgeProblem(): { readonly default: Reference } {
    return { default: EDGE_PROBLEM };
}

/** A JSON body or answer of `schema`. */
export function json(schema: z.ZodType): Record<string, MediaType> {
    return { 'application/json': { schema } };
}

/** The header an answer that carries a secret, or an encrypted reply, carries. */
export function noStore(): Record<string, Header> {
    return { 'Cache-Control': { schema: z.literal('no-store') } };
}

/** The ETag of a description served as it was emitted. */
export function etag(): Record<string, Header> {
    return { ETag: { schema: z.string() } };
}

/** Where the CLI puts a secret it does not print: the keychain by default, or a 0600 file at --out. */
export const SECRET_STORE: CliStore = { kinds: ['keychain', 'file-0600'], default: 'keychain', fileFlag: '--out <path>' };

/** The CLI's view of a response whose secret is `secret`: the rest of it, and where the secret went. */
export function projection(secret: string): CliProjection {
    return { kind: 'projection', omit: [secret], store: SECRET_STORE };
}

/** The codes of the request proof, which each operation that takes one lists among its errors. */
export const REQUEST_PROOF_CODES = ['client_proof_missing', 'client_proof_stale', 'client_proof_invalid'] as const;

/** What a key does where it reads no further: the next step of the operations that read through its two cones. */
export const KEY_CONES_READ = "A key reads its app's rows in its spaces and what is published in its readSpaces, masked there unless readClear lets it "
    + 'out: for another Space or level, ask an administrator for a new key.';

/** What whoever wrote does with what the write wrote: the one part of the two steps below. */
const CITED = 'Cite what a write wrote by the documentId and version its 202 and its job name, which outlive the job: a version of 0 is a '
    + 'page that no reader will see, and a job read past its end and the day after it is 404 job_not_found';

/** What a writer does once its write is received: the next step of the edge's ingest. */
export const WRITE_RECEIVED = `${CITED}.`;

/**
 * What whoever reads a job does next: cites what its write wrote; asks how far its version has come, which the job says to whoever names it
 * (x-gb-fields-asked); or, where it failed because the model provider refuses the installation's calls, which the job says by its failure's name
 * alone, since its answer holds no step (JobOutcome), stops, and writes again once that is put right, under another key: the write's own names
 * the failed job for a day.
 */
export const JOB_READ = `${CITED}; a job that succeeded, asked with fields state,outcome,laterStages, says how far its brief and its records have come; `
    + 'where a job failed with ModelCallMisconfigured or ModelCallStopped, stop, tell whoever runs the installation that its model provider refuses its calls, '
    + 'and once the provider takes them again send the write anew, under a new idempotency key where you give one, since the same key gives the failed job back.';

/** What a member does where the edge's search reads no further: the next step of the edge's search. */
export const MEMBER_READ = "A member reads her own rows and what is published in the Spaces she belongs to, narrowed by writers and source: for "
    + "another Space, ask its project's administrator to add her.";
