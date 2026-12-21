// PATCH /v1/projects/{projectId}, updateProject: a project's settings -- its records' switch, which every version's third stage reads
// (core.projects.record_extraction), and its masking profile, which every masking request reads (masking_off, masking_version) --, set by
// whoever administers the project. A handler the composition serves on the public listener.
//
// THE ORDER, as every administration write's (administrationRoute.ts): the bearer and the request's proof, then the body held to
// ProjectUpdate, before any statement; then the records' switch alone in ONE STATEMENT, two round trips, a profile in a transaction whose
// first statement reads the caller (repositories/projects.ts): the caller's refusal in its order, or the settings written with their audit lines.

import { SWITCHABLE_CATEGORIES } from '../../../../packages/masker-wire/src/index.ts';
import { ProjectUpdate } from '../../../../packages/surface/src/index.ts';
import { AdministrationReadFailure } from '../repositories/administration.ts';
import { ProjectSettingsFailure, updateProjectSettings } from '../repositories/projects.ts';
import { callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { statementFailure, thrown } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import type { Handler } from './server.ts';

/** The most bytes a project's settings' body may hold: the records' switch and every category a profile may leave in clear, with room. */
export const PROJECT_SETTINGS_BODY_LIMIT_BYTES = 1024;

/** Twice the structure of the largest settings' body, { recordExtraction, masking: { off: [<every category a profile may leave in clear>] } }. */
export const PROJECT_SETTINGS_BODY_STRUCTURE = twice({ depth: 3, values: 4 + SWITCHABLE_CATEGORIES.length, keys: 3 });

/** The route of a project's settings, updateProject. */
export function createProjectSettingsRoute(options: AdministrationRouteOptions): Handler {
    return Object.freeze({
        bodyLimitBytes: PROJECT_SETTINGS_BODY_LIMIT_BYTES,
        bodyStructure: PROJECT_SETTINGS_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const parsed = ProjectUpdate.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            try {
                const asked = {
                    ...(parsed.data.recordExtraction === undefined ? {} : { recordExtraction: parsed.data.recordExtraction }),
                    ...(parsed.data.masking === undefined ? {} : { maskingOff: parsed.data.masking.off }),
                };
                const update = await updateProjectSettings(proven.db, proven.proof, request.params.projectId as string, asked);
                const refusal = callerRefused(update.caller, 'admin');
                if (refusal !== null) return refusal;
                // Admitted on the statement's snapshot, and nothing written: the project deleted while the update waited on its row.
                if (update.settings === null) return refused('project_not_found');
                const { projectId, recordExtraction, masking, withheld } = update.settings;
                return { status: 200, body: { projectId, recordExtraction, masking, withheld } };
            } catch (error) {
                return error instanceof ProjectSettingsFailure || error instanceof AdministrationReadFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
        },
    });
}
