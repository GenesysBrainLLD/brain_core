// GET /v1/projects/{projectId}/spaces: the Spaces the caller may read in the project, each by its id, its name and its project's release
// of names to a model, as the surface declares it (packages/surface/src/operations/projects.ts, listSpaces) -- what an agent asks first,
// so that it names in a search the Spaces the search admits and knows which name it may mark. THE VERY SET A SEARCH ADMITS: the statement
// reads the credential, the project and the search's own candidates (repositories/spaceCandidates.ts, candidatesColumn), and each is
// decided by the search's read gate alone, in memory, the one copy the reader's view reads too (search/readerView.ts, admittedSpaces).
// ONE STATEMENT, the credential's, the candidates' and the project's switches', each conditioned on the key the request's proof verified
// with; nothing else, no call. A request that presents no bearer of a session's or a key's shape is 401 before it, and a proof the request
// alone refuses its own 401 before it, as the job's state is read (jobRoute.ts).

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import type { SpaceReadCaller } from '../../../../packages/kernel-authorization/src/index.ts';
import { nameRelease, type ExitFamily } from '../../../../packages/masker-wire/src/index.ts';
import { isApiKeyBearer, proveApiKey } from '../keys/apiKeys.ts';
import type { NamedCandidate } from '../repositories/spaceCandidates.ts';
import { readSpacesUnderApiKey, readSpacesUnderSession, SpaceReadFactsFailure, type ProjectReadFacts } from '../repositories/spaceReadFacts.ts';
import { admittedSpaces } from '../search/readerView.ts';
import type { SessionReader } from '../session/sessions.ts';
import { pastAppRate, refusedSessionOrKey, statementFailure, thrown, unauthorized } from './answers.ts';
import type { CredentialLimiter } from './credentialLimits.ts';
import { refused } from './problem.ts';
import type { RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer } from './server.ts';

export type SpacesRouteOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The session layer's read interface: its proof alone, which the statement carries. */
    readonly reader: Pick<SessionReader, 'prove'>;
    /** Epoch milliseconds, the instant a key must hold at: `Date.now` unless given. */
    readonly now?: () => number;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
    /** The core's limiter: a key's request under its app's rate, once its statement read the key (credentialLimits.ts, takeApp). */
    readonly limiter?: CredentialLimiter;
};

const byId = (a: { readonly spaceId: string }, b: { readonly spaceId: string }): number => (a.spaceId < b.spaceId ? -1 : a.spaceId > b.spaceId ? 1 : 0);

/**
 * The Spaces a search admits the caller to, by id, each beside the release of the names the project's switches release (`released`): 404
 * for a project absent or deleted, as a search answers it.
 */
export function readableAnswer(facts: ProjectReadFacts, candidates: readonly NamedCandidate[], caller: SpaceReadCaller, released: readonly ExitFamily[]): RouteAnswer {
    if (facts.project === null) return refused('project_not_found');
    const release = nameRelease(released);
    const data = admittedSpaces(facts, candidates, caller, 'search', true).map((candidate) => ({ spaceId: candidate.facts.spaceId, name: candidate.name ?? '', release })).sort(byId);
    return { status: 200, body: { data }, outcome: { spaces: data.length } };
}

/** The list of the Spaces a caller may read, listSpaces. */
export function createSpacesRoute(options: SpacesRouteOptions): Handler {
    const { database, reader } = options;
    const now = options.now ?? Date.now;
    return Object.freeze({
        bodyLimitBytes: 0,
        async handle({ method, target: url, headers, bytes, params, signal, calledWith }): Promise<RouteAnswer> {
            const refusedEarly = refusedSessionOrKey(headers);
            if (refusedEarly !== null) return refusedEarly;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target: url, headers, bearer, ...(bytes === undefined ? {} : { bytes }) });
            if ('refusal' in verified) return verified.refusal;
            const { thumbprint } = verified;
            const scope = { projectId: params.projectId as string };
            try {
                if (isApiKeyBearer(bearer)) {
                    const keyProof = proveApiKey(bearer, thumbprint, now());
                    if (keyProof === null) return unauthorized('malformed_bearer');
                    const read = await readSpacesUnderApiKey(database.forRequest(signal), scope, keyProof);
                    if (read.key === null) return unauthorized(read.reason);
                    const { key } = read;
                    calledWith?.(key.keyId);
                    const pastApp = pastAppRate(options.limiter, key);
                    if (pastApp !== null) return pastApp;
                    return readableAnswer(read.facts, read.spaces, { kind: 'api_key', projectId: key.projectId, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, operations: key.operations },
                        read.released);
                }
                const proof = reader.prove(bearer, thumbprint);
                if (proof === null) return unauthorized('malformed_bearer');
                const read = await readSpacesUnderSession(database.forRequest(signal), scope, proof);
                if (read.session === null) return unauthorized(read.reason);
                // The data plane's session alone, as a search's: an administrator's is refused, read in the statement the route makes anyway.
                if (read.session.use !== 'data') return refused('data_session_required');
                return readableAnswer(read.facts, read.spaces, { kind: 'subject', subject: read.session.subject }, read.released);
            } catch (error) {
                return error instanceof SpaceReadFactsFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
        },
    });
}
