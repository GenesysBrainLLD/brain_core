// The routes of a deletion: deleteDocument, deleteSpace and deleteProject, each a handler the composition serves on the public listener
// (application.ts), in the order of every administration's route (administrationRoute.ts): the bearer and the request's proof before any
// statement, then the deletion's own statements, its caller read in the first of them and its write conditioned on that caller. A
// document goes in the request with every row of it (storeErasure.ts, eraseDocument); a Space and a project are marked deleted in it and
// their rows left to the worker (repositories/deletions.ts); each writes its audit line in its own statements. Once it committed, the
// masker is told, as a person's erasure tells it (erasureForget), so that its sessions of the workspace drop what the deletion took. Each
// answers 204; what it names, gone or deleted already, its 404.

import { DeletionFailure, deleteProject, deleteSpace } from '../repositories/deletions.ts';
import { AdministrationReadFailure } from '../repositories/administration.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { eraseDocument } from '../repositories/storeErasure.ts';
import { callerRefused, provenRequest, type AdministrationRouteOptions } from './administrationRoute.ts';
import { statementFailure, thrown } from './answers.ts';
import { refused } from './problem.ts';
import type { MaskerChannel } from '../masker/channel.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** What the deletions' routes are made of: the administration's, and the channel their tell goes on. */
export type DeletionRouteOptions = AdministrationRouteOptions & { readonly masker: Pick<MaskerChannel, 'erasureForget'> };

/** A statement's failure as a route answers it. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof DeletionFailure || error instanceof AdministrationReadFailure) return statementFailure(error.name, error.code);
    const code = failureCode(error);
    return code === null ? thrown(error) : statementFailure('DeletionFailure', code);
}

/**
 * The masker told that a deletion of the workspace committed, within what is left of the request's deadline and never past it, whatever
 * the client does meanwhile; its failure is no answer's, the deletion being done: a session the masker keeps ends at its idle end.
 */
export async function tell(options: Pick<DeletionRouteOptions, 'masker'>, request: RouteRequest, workspace: string): Promise<void> {
    const budgetMs = Math.floor(request.timeLeft());
    if (budgetMs < 1) return;
    await options.masker.erasureForget({ workspace }, AbortSignal.timeout(budgetMs), request.traceId, budgetMs).catch(() => undefined);
}

/** The routes of the deletions, by operationId. */
export function createDeletionRoutes(options: DeletionRouteOptions): Readonly<Record<'deleteDocument' | 'deleteSpace' | 'deleteProject', Handler>> {
    const deleteDocumentRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const erased = await eraseDocument(proven.db, {
                    projectId: request.params.projectId as string, documentId: request.params.documentId as string,
                    asked: { proof: proven.proof, clusterId: request.params.spaceId as string },
                }, () => new Date(proven.at));
                const refusal = erased.caller === undefined ? refused('internal') : callerRefused(erased.caller, 'admin');
                if (refusal !== null) return refusal;
                if (!erased.erased) return refused('document_not_found');
                await tell(options, request, request.params.projectId as string);
                return { status: 204, outcome: { rows: 1 } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const deleteSpaceRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const deletion = await deleteSpace(proven.db, proven.proof, request.params.projectId as string, request.params.spaceId as string, proven.at);
                const refusal = callerRefused(deletion.caller, 'admin');
                if (refusal !== null) return refusal;
                if (!deletion.deleted) return refused('space_not_found');
                await tell(options, request, request.params.projectId as string);
                return { status: 204, outcome: { revoked: deletion.keysRevoked > 0, rows: deletion.keysRevoked } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const deleteProjectRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const deletion = await deleteProject(proven.db, proven.proof, request.params.projectId as string, proven.at);
                const refusal = callerRefused(deletion.caller, 'admin');
                if (refusal !== null) return refusal;
                if (!deletion.owner) return refused('operation_not_permitted');
                if (!deletion.deleted) return refused('project_not_found');
                await tell(options, request, request.params.projectId as string);
                return { status: 204, outcome: { rows: 1 } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    return Object.freeze({ deleteDocument: deleteDocumentRoute, deleteSpace: deleteSpaceRoute, deleteProject: deleteProjectRoute });
}
