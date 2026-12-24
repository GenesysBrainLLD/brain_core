// The read gate as the search, the opened tools and the edge's search ask it: the Spaces a request names compared, in memory, with the
// candidates its first statement read (repositories/spaceReadFacts.ts), and the kernel's request gate decided on the facts those hold
// (decideRequestRead). A Space the candidates do not hold is read as none, of no membership: for a subject no live Space of the project, for
// a key none of either of its cones. The scope admitted is the candidates' own ids, which the statements after it bind; a refusal names the positions, in
// the list the request named, of the Spaces it is about, and never one: their text is the client's.

import {
    decideRequestRead, type MemoryReadScope, type SpaceReadCaller, type SpaceReadRefusal, type SpaceReadSpaceFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import { PROJECT_READ_ONLY } from '../../../../packages/surface/src/index.ts';
import type { CandidateSpace, ProjectReadFacts, ViewCandidates } from '../repositories/spaceReadFacts.ts';
import { internal } from './answers.ts';
import { invalidRequest, refused, type ProblemAnswer } from './problem.ts';

/** What a request's Spaces are decided on: the facts and the candidates its first statement read, who asks, a key's operation, a search's unless named, and whether it calls no model. */
export type ReadOf = { readonly facts: ProjectReadFacts; readonly candidates: ViewCandidates; readonly caller: SpaceReadCaller; readonly operation?: 'search' | 'chat' | 'history'; readonly callsNoModel?: boolean };

/** The Spaces decided: the scope admitted, its project as the gate read it and its first Space's current epoch; or the route's answer. */
export type SpacesDecided =
    | { readonly admitted: true; readonly scope: MemoryReadScope; readonly incarnation: string; readonly currentEpoch: number }
    | { readonly admitted: false; readonly answer: ProblemAnswer };

/** The gate's refusals that travel as their own codes; the scope's are issues of invalid_request; any other is a defect. */
const REFUSED = new Set(['project_not_found', 'not_a_member', 'project_not_active', 'space_not_found', 'operation_not_permitted'] as const);
type RefusedCode = typeof REFUSED extends Set<infer T> ? T : never;

function gateRefused(reason: SpaceReadRefusal, positions: readonly number[], readOnly: boolean): ProblemAnswer {
    if (reason === 'no_scope' || reason === 'scope_too_large' || reason === 'malformed_space_id') return invalidRequest([{ path: '/spaces', code: reason }], 'invalid_body');
    if (!REFUSED.has(reason as RefusedCode)) return internal({ refusal: reason });
    return refused(reason as RefusedCode, { ...(positions.length === 0 ? {} : { spacePositions: positions }), ...(readOnly ? { detail: PROJECT_READ_ONLY } : {}) });
}

/** The gate's answer on the Spaces a request names, in its order, the facts of each the candidate's of its id: one decision, nothing read. */
export function decideSpaces({ facts, candidates, caller, operation = 'search', callsNoModel = false }: ReadOf, spaceIds: readonly string[]): SpacesDecided {
    const { projectId, subject, project } = facts;
    const asked = new Set(spaceIds);
    const held = new Map<string, CandidateSpace>();
    for (const candidate of candidates.spaces) if (asked.has(candidate.facts.spaceId)) held.set(candidate.facts.spaceId, candidate);
    const spaces = spaceIds.map((spaceId): SpaceReadSpaceFacts => held.get(spaceId)?.facts ?? { spaceId, subjectIsMember: false, live: false });
    const decision = decideRequestRead(project === null ? { projectId, subject, project } : { projectId, subject, project, spaces },
        { projectId, caller, spaceIds: spaces.map((space) => space.spaceId), callsNoModel, ...(caller.kind === 'api_key' ? { operation } : {}) });
    // The gate admits a live project's live Spaces alone: the first is a candidate, with its epoch.
    if (decision.admitted) return { admitted: true, scope: decision.scope, incarnation: project!.incarnationId, currentEpoch: held.get(spaceIds[0]!)!.currentEpoch! };
    const about = new Set(decision.spaceIds);
    return { admitted: false, answer: gateRefused(decision.reason, spaceIds.flatMap((spaceId, at) => (about.has(spaceId) ? [at] : [])), decision.readOnly === true) };
}
