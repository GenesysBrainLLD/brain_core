// GET and PUT /v1/projects/{projectId}/policy, getPolicy and putPolicy: a project's switches, a family of tags' exit each and a name's
// release to a model, which whoever administers the project reads with either session and changes with the administrator's. Handlers the
// composition serves on the public listener.
//
// THE ORDER, as every administration route's (administrationRoute.ts): the bearer and the request's proof -- an API key's bearer refused by
// its prefix --, then the body held to PolicyUpdate, before any statement; then ONE STATEMENT, two round trips (repositories/policy.ts):
// the caller's refusal in its order -- a data session's change refused there, the statement having written nothing --, or the policy.

import { PolicyUpdate } from '../../../../packages/surface/src/index.ts';
import { AdministrationReadFailure } from '../repositories/administration.ts';
import { PolicyStoreFailure, changePolicy, readPolicy, type PolicySwitches } from '../repositories/policy.ts';
import { callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { refusedBearer, statementFailure, thrown } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** The most bytes a change's body may hold: every family and its level, every name and its release, with room. */
export const POLICY_BODY_LIMIT_BYTES = 2048;

/** Twice the structure of the largest change's body, { families: { <eleven families> }, release: { <three names> } }. */
export const POLICY_BODY_STRUCTURE = twice({ depth: 2, values: 17, keys: 16 });

/** The policy as the surface's Policy writes it. */
const policyAnswer = (projectId: string, switches: PolicySwitches): RouteAnswer => ({ status: 200, body: { projectId, families: switches.families, release: switches.release } });

function failed(error: unknown): RouteAnswer {
    return error instanceof PolicyStoreFailure || error instanceof AdministrationReadFailure ? statementFailure(error.name, error.code) : thrown(error);
}

/** The routes of a project's policy, by operationId. */
export function createPolicyRoutes(options: AdministrationRouteOptions): Readonly<Record<'getPolicy' | 'putPolicy', Handler>> {
    const getPolicy: Handler = Object.freeze({
        bodyLimitBytes: 0,
        refuseUnread: refusedBearer,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const projectId = request.params.projectId as string;
            try {
                const read = await readPolicy(proven.db, proven.proof, projectId);
                return callerRefused(read.caller, 'any') ?? policyAnswer(projectId, read.switches);
            } catch (error) {
                return failed(error);
            }
        },
    });

    const putPolicy: Handler = Object.freeze({
        bodyLimitBytes: POLICY_BODY_LIMIT_BYTES,
        bodyStructure: POLICY_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const parsed = PolicyUpdate.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const projectId = request.params.projectId as string;
            try {
                const change = await changePolicy(proven.db, proven.proof, projectId, parsed.data);
                const refusal = callerRefused(change.caller, 'admin');
                if (refusal !== null) return refusal;
                // Admitted on the statement's snapshot, and nothing written: the project deleted while the change waited on its row.
                if (change.switches === null) return refused('project_not_found');
                return { ...policyAnswer(projectId, change.switches), outcome: { rows: change.changed.length } };
            } catch (error) {
                return failed(error);
            }
        },
    });

    return Object.freeze({ getPolicy, putPolicy });
}
