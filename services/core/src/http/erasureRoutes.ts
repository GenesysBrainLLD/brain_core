// The routes of a person's erasure: proposeErasure, confirmErasure, listErasures, getErasure and getErasureRecipients, each a handler the composition
// serves on the public listener (application.ts), in the order of every administration's route (administrationRoute.ts): the bearer and the request's proof
// before any statement, the body held to its schema, then the statements of repositories/personErasures.ts, each refusal a problem. The
// proposal answers content, the masked passage each candidate stands in: encrypted for the body's reply key, held to its grammar before
// any statement, as an edge token is (edgeTokenRoute.ts); the identities the step read beside her class and did not link are the masker's
// to tell, asked once a proposal, and of a confirmation only where an id is not proposed otherwise. The confirmation is a creation, as an
// app's (appRoutes.ts): asked again with its key and its body, the erasure of the first time; with another body, 422; one that met another
// of its operation in flight reads the operation again, its caller first. An identity is named in the bodies and in the proposal's
// plaintext, never in an outcome.

import { randomBytes } from 'node:crypto';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { encryptReply, readReplyKey } from '../../../../packages/seal/src/index.ts';
import { CONFIRMED_MOST, ERASURE_ID, ErasureConfirmationRequest, ErasureProposalBodyRead } from '../../../../packages/surface/src/index.ts';
import { PAGE_UNSAID } from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { refusalAnswer } from '../masker/refusals.ts';
import { ERASURE_STEPS } from '../repositories/erasureInventory.ts';
import {
    PersonErasureFailure, byCandidate, confirmErasure, listPersonErasures, readErasureOperation, readErasureProposal, readPersonErasure, unlinkedTypes,
    type ConfirmationWritten, type ErasureCandidate, type ErasureProposalRead, type ErasureStateName, type ListedErasure, type PersonErasureState, type UnlinkedInputs,
} from '../repositories/personErasures.ts';
import type { ChangeOwners } from '../repositories/changeOwners.ts';
import { PERSON_ERASURE_IDENTITIES_MOST } from '../schema/person-erasures.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { candidatePassages, type CandidatePassage } from '../repositories/storeErasure.ts';
import { idempotencyKeyDigest, operationFingerprint, readIdempotencyKey } from './administrationOperation.ts';
import { callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { internal, maskerDeadline, maskerUnavailable, statementFailure, thrown } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues, type BodyIssue } from './problem.ts';
import { MALFORMED_SUBJECT } from './peopleRoutes.ts';
import { REQUEST_PROOF_HEADER } from './requestProof.ts';
import { storableSubject } from '../session/sessions.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** The most bytes a proposal's body may hold: a reply key and an identity, each character written as six. */
export const PROPOSAL_BODY_LIMIT_BYTES = 1024;

/** The most bytes a confirmation's body may hold: an identity, a generation, CONFIRMED_MOST ids and a subject's 2,048 bytes, each character written as six. */
export const CONFIRMATION_BODY_LIMIT_BYTES = 48 * 1024;

/** Twice the structure of a proposal's body, { identity, replyKey: { kty, crv, x, y } }, and of a confirmation's, { identity, generation, identities, account }. */
const PROPOSAL_STRUCTURE = twice({ depth: 2, values: 7, keys: 6 });
const CONFIRMATION_STRUCTURE = twice({ depth: 2, values: CONFIRMED_MOST + 5, keys: 4 });

/** A new erasure's id: 'era_' and 32 lowercase hex from the CSPRNG, the surface's ERASURE_ID. */
const mintErasureId = (): string => `era_${randomBytes(16).toString('hex')}`;

const issue = (path: string, code: string, message: string): BodyIssue => ({ path, code, message });

/** A confirmation as its body names it: her identities -- the one proposed of, the generation and the ids --, her account, or both. */
type Confirmation = { readonly account?: string }
    & ({ readonly identity: string; readonly generation: number; readonly identities: readonly string[] } | { readonly identity: null; readonly account: string });

/**
 * The confirmation a body names, or the 400 of one that names none: an id named twice, the identity proposed of not among the ids, or an account
 * no row can hold.
 */
function confirmationOf(body: unknown): { readonly confirmation: Confirmation } | { readonly answer: RouteAnswer } {
    const parsed = ErasureConfirmationRequest.safeParse(body ?? {});
    if (!parsed.success) return { answer: invalidRequest(schemaIssues(parsed.error.issues, body ?? {}), 'invalid_body') };
    const { identity, generation, identities, account } = parsed.data;
    if (account !== undefined && !storableSubject(account)) return { answer: invalidRequest([issue('/account', 'malformed_subject', MALFORMED_SUBJECT)], 'invalid_body') };
    // The three together or not at all, and the account where they are not: the schema's rule, which its types do not carry.
    if (identity === undefined || generation === undefined || identities === undefined) return { confirmation: { identity: null, account: account as string } };
    if (new Set(identities).size !== identities.length) return { answer: invalidRequest([issue('/identities', 'identity_twice', 'Each id once')], 'invalid_body') };
    if (!identities.includes(identity)) return { answer: invalidRequest([issue('/identities', 'identity_not_confirmed', 'The identity proposed of is one of the ids')], 'invalid_body') };
    return { confirmation: { identity, generation, identities, ...(account === undefined ? {} : { account }) } };
}

/** A candidate's tag, as the passages it stands in hold it. */
const tagOf = (candidate: ErasureCandidate): string => `[${candidate.type}_${candidate.id}]`;

/** The masked passage each candidate stands in, its statement's failure reduced to its code as the proposal's own statement reduces its. */
async function passagesOf(db: Executor, projectId: string, candidates: readonly ErasureCandidate[]): Promise<CandidatePassage[]> {
    try {
        return await candidatePassages(db, projectId, candidates.map((c) => ({ tag: tagOf(c), ns: c.ns })));
    } catch (error) {
        throw new PersonErasureFailure(failureCode(error));
    }
}

/** The masker's call of an erasure: the identities the step read beside her class and did not link. */
type UnlinkedMasker = Pick<MaskerChannel, 'identityUnlinked'>;

/** What the request keeps of its time for its statements after the masker's call. */
const AFTER_THE_UNLINKED_MS = 2_000;

/** The identities the masker finds unlinked beside her class in `inputs`, on the request's time; none where no state is kept. */
async function unlinkedOf(masker: UnlinkedMasker, projectId: string, inputs: UnlinkedInputs | null, request: RouteRequest): Promise<readonly string[]> {
    if (inputs === null) return [];
    const budgetMs = Math.floor(request.timeLeft() - AFTER_THE_UNLINKED_MS);
    if (budgetMs < 1) throw new MaskerRefused('deadline_passed');
    const { unlinked } = await masker.identityUnlinked({ workspace: projectId, roots: inputs.roots, identities: inputs.identities, states: inputs.states },
        request.signal, request.traceId, budgetMs);
    return unlinked;
}

/**
 * The proposal's candidates, the identities unlinked beside her class after those its statement read, each under the type the registry
 * saved, a statement more where the masker names one; cut, as the statement cuts, at what a confirmation takes.
 */
async function proposedOf(db: Executor, masker: UnlinkedMasker, projectId: string, read: ErasureProposalRead, request: RouteRequest):
    Promise<{ readonly candidates: readonly ErasureCandidate[]; readonly truncated: boolean }> {
    const proposedIds = new Set(read.candidates.map((c) => c.id));
    const ids = (await unlinkedOf(masker, projectId, read.unlinked, request)).filter((id) => !proposedIds.has(id));
    if (ids.length === 0) return { candidates: read.candidates, truncated: read.truncated };
    const types = await unlinkedTypes(db, projectId, ids);
    const more = ids.filter((id) => types.has(id)).map((id): ErasureCandidate => ({ id, type: types.get(id)!, relation: 'unlinked', ns: null }));
    const room = Math.max(0, PERSON_ERASURE_IDENTITIES_MOST - read.candidates.length);
    return { candidates: [...read.candidates, ...more.slice(0, room)].sort(byCandidate), truncated: read.truncated || more.length > room };
}

/** The proposal's plaintext, ErasureProposal: each candidate in the order the proposal read them, with the passage it stands in or none. */
function proposalOf(generation: number, identity: string, proposed: Awaited<ReturnType<typeof proposedOf>>, passages: readonly CandidatePassage[]):
    Record<string, unknown> {
    const byPassage = new Map(passages.map((p) => [`${p.tag} ${p.ns ?? ''}`, p]));
    return {
        generation,
        identity,
        candidates: proposed.candidates.map((c) => {
            const found = byPassage.get(`${tagOf(c)} ${c.ns ?? ''}`);
            const passage = found === undefined ? null : { documentId: found.documentId, ordinal: found.ordinal, text: found.text };
            return { identity: c.id, type: c.type, relation: c.relation, passage };
        }),
        truncated: proposed.truncated,
    };
}

/** A confirmation's 202: the erasure's state at Location, its record the first time's where the operation is asked again. */
const accepted = (projectId: string, erasureId: string, repeated: boolean): RouteAnswer => ({
    status: 202,
    headers: { location: `/v1/projects/${projectId}/erasures/${erasureId}` },
    body: { status: 'Accepted', erasureId, state: 'confirmed', repeated },
    ...(repeated ? { outcome: { repeated: true } } : {}),
});

/** An operation asked again: its erasure for the same request, and 422 for another under its key, where the key names none, or once the erasure ended. */
const askedAgain = (projectId: string, named: ConfirmationWritten['named'], fingerprint: string): RouteAnswer =>
    (named === null || named.fingerprint !== fingerprint ? refused('idempotency_key_reused') : accepted(projectId, named.erasureId, true));

/** An erasure's instants as each answer writes them: its end null until then. */
const instantsOf = ({ confirmedAt, finishedAt }: ListedErasure) => ({ confirmedAt: confirmedAt.toISOString(), finishedAt: finishedAt?.toISOString() ?? null });

/** An erasure as ErasureState writes it. */
const stateOf = (erasure: PersonErasureState): Record<string, unknown> => ({
    erasureId: erasure.erasureId,
    generation: erasure.generation,
    state: erasure.state,
    steps: ERASURE_STEPS.map((name, i) => ({ name, done: i < erasure.step })),
    attempts: erasure.attempts,
    lastFailure: erasure.lastFailure,
    ...instantsOf(erasure),
    outcome: erasure.outcome,
});

/** A statement's failure as the routes answer it; the masker absent or past its budget, 503, a refusal of what the core sent its own defect. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof PersonErasureFailure) return statementFailure(error.name, error.code);
    if (error instanceof MaskerUnavailable) return maskerUnavailable('masker_unavailable');
    if (error instanceof MaskerRefused) {
        const answer = refusalAnswer(error.refusal);
        if (answer.kind === 'deadline') return maskerDeadline(error.refusal);
        if (answer.kind === 'unavailable') return maskerUnavailable(error.refusal);
        return internal({ maskerRefusal: error.refusal });
    }
    return thrown(error);
}

/** The routes of a person's erasure, by operationId. */
export function createErasureRoutes(options: AdministrationRouteOptions & { readonly masker: UnlinkedMasker; readonly changeOwners: ChangeOwners }):
    Readonly<Record<'proposeErasure' | 'confirmErasure' | 'listErasures' | 'getErasure' | 'getErasureRecipients', Handler>> {
    const proposeErasure: Handler = {
        bodyLimitBytes: PROPOSAL_BODY_LIMIT_BYTES,
        bodyStructure: PROPOSAL_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const body = ErasureProposalBodyRead.safeParse(request.body ?? {});
            if (!body.success) return invalidRequest(schemaIssues(body.error.issues, request.body ?? {}), 'invalid_body');
            const replyKey = readReplyKey(body.data.replyKey, proven.thumbprint);
            if (replyKey === null) return refused('reply_key_invalid');
            const projectId = request.params.projectId as string;
            try {
                const read = await readErasureProposal(proven.db, proven.proof, projectId, body.data.identity);
                const refusal = callerRefused(read.caller, 'any');
                if (refusal !== null) return refusal;
                if (!read.found) return refused('identity_not_found');
                const proposed = await proposedOf(proven.db, options.masker, projectId, read, request);
                const plaintext = JSON.stringify(proposalOf(read.generation, body.data.identity, proposed, await passagesOf(proven.db, projectId, proposed.candidates)));
                const reply = encryptReply({ replyKey, operationId: 'proposeErasure', proof: String(request.headers[REQUEST_PROOF_HEADER]), plaintext });
                return { status: 200, body: { reply }, outcome: { rows: proposed.candidates.length } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const confirmErasureRoute: Handler = {
        bodyLimitBytes: CONFIRMATION_BODY_LIMIT_BYTES,
        bodyStructure: CONFIRMATION_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const key = readIdempotencyKey(request.headers);
            if (!key.ok) return refused(key.reason);
            const asked = confirmationOf(request.body);
            if ('answer' in asked) return asked.answer;
            const named = asked.confirmation;
            const projectId = request.params.projectId as string;
            const operation = {
                keyDigest: idempotencyKeyDigest(key.key),
                fingerprint: operationFingerprint('confirmErasure', [projectId, ...(named.identity === null ? [null] : [named.identity, named.generation, [...named.identities].sort()]),
                    ...(named.account === undefined ? [] : [named.account])]),
            };
            try {
                const confirmation = { ...named, projectId, erasureId: mintErasureId(), at: proven.at, operation };
                let written = await confirmErasure(proven.db, proven.proof, confirmation, options.changeOwners);
                const refusal = callerRefused(written.caller, 'admin');
                if (refusal !== null) return refusal;
                // An id its statement found in no proposal may be one the step read beside her class and did not link, which the masker alone
                // tells, at both generations: confirmed again with those, the caller read again behind their lock.
                if (written.created === null && written.named === null && written.refused === 'not_proposed' && written.unlinked !== null) {
                    const unlinked = await unlinkedOf(options.masker, projectId, written.unlinked, request);
                    if (unlinked.length > 0) {
                        written = await confirmErasure(proven.db, proven.proof, { ...confirmation, unlinked }, options.changeOwners);
                        const again = callerRefused(written.caller, 'admin');
                        if (again !== null) return again;
                    }
                }
                if (written.created !== null) return accepted(projectId, written.created, false);
                // The operation named already, in this statement's snapshot: its key answers first, before any refusal of the request.
                if (written.named !== null) return askedAgain(projectId, written.named, operation.fingerprint);
                if (written.refused !== null) return refused(written.refused);
                // Another of the operation committed while this statement ran: read again with its caller, which answers first.
                const again = await readErasureOperation(proven.db, proven.proof, projectId, (written.caller.session as { subject: string }).subject, operation.keyDigest);
                return callerRefused(again.caller, 'admin') ?? askedAgain(projectId, again.named, operation.fingerprint);
            } catch (error) {
                return failed(error);
            }
        },
    };

    const listErasures: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const after = request.query.cursor ?? null;
            const noSuchCursor = () => invalidRequest([{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]);
            if (after !== null && !ERASURE_ID.test(after)) return noSuchCursor();
            // The states the boundary held to their names (listErasures, state).
            const states = (request.query.state?.split(',') ?? null) as readonly ErasureStateName[] | null;
            const limit = request.query.limit === undefined ? PAGE_UNSAID : Number(request.query.limit);
            try {
                const page = await listPersonErasures(proven.db, proven.proof, request.params.projectId as string, states, after, limit);
                const refusal = callerRefused(page.caller, 'any');
                if (refusal !== null) return refusal;
                if (!page.known) return noSuchCursor();
                return {
                    status: 200, body: { data: page.entries.map((entry) => ({ erasureId: entry.erasureId, state: entry.state, ...instantsOf(entry) })), nextCursor: page.more ? page.entries.at(-1)?.erasureId ?? null : null },
                    outcome: { rows: page.entries.length },
                };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const getErasure: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const read = await readPersonErasure(proven.db, proven.proof, request.params.projectId as string, request.params.erasureId as string);
                const refusal = callerRefused(read.caller, 'any');
                if (refusal !== null) return refusal;
                return read.erasure === null ? refused('erasure_not_found') : { status: 200, body: stateOf(read.erasure) };
            } catch (error) {
                return failed(error);
            }
        },
    };

    // The destinations a release showed her names to, as her identities' step read them before it wrote her tags [REDACTED]: the record's own
    // statement, read for an administrator alone; none yet before that step, an empty list where no release showed her.
    const getErasureRecipients: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const read = await readPersonErasure(proven.db, proven.proof, request.params.projectId as string, request.params.erasureId as string);
                const refusal = callerRefused(read.caller, 'any');
                if (refusal !== null) return refusal;
                if (read.erasure === null) return refused('erasure_not_found');
                return { status: 200, body: { erasureId: read.erasure.erasureId, recipients: read.erasure.recipients } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    return Object.freeze({ proposeErasure, confirmErasure: confirmErasureRoute, listErasures, getErasure, getErasureRecipients });
}
