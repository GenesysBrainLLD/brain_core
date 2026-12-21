// The routes of a project's apps: listApps, createApp, getApp, updateApp and
// deleteApp, each a handler the composition serves on the public listener (services/core/src/http/application.ts), each one statement,
// two round trips, its caller's read carried beside its write (services/core/src/repositories/apps.ts).
//
// ORDER OF THE ANSWERS. From the request alone, before any statement: the bearer and the request's proof (administrationRoute.ts); the
// Idempotency-Key of a creation, If-Match of an update; the body held to its schema. Then the statement: the caller's refusal in its order;
// then the app's own -- app_not_found, and for an update an approval of an agent's app, then revision_mismatch. A creation asked again with
// its key answers the app it created, 201, another request under it 422 idempotency_key_reused; one that met another of its operation in
// flight reads it again with its caller, which answers first (keyRoutes.ts). A removal asked again answers 204 as the first did.

import { randomBytes } from 'node:crypto';
import { AppCreate, AppUpdate } from '../../../../packages/surface/src/index.ts';
import { APP_ID_FORMAT } from '../../../../packages/kernel-authorization/src/index.ts';
import {
    AppStoreFailure, createApp, deleteApp, getApp, listApps, readAppOperation, updateApp, type App, type AppPatch,
} from '../repositories/apps.ts';
import { AdministrationReadFailure, readAdministrationCaller } from '../repositories/administration.ts';
import { idempotencyKeyDigest, operationFingerprint, readIdempotencyKey } from './administrationOperation.ts';
import { callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions, type ProvenRequest } from './administrationRoute.ts';
import { statementFailure, thrown } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** The most bytes an app's body may hold: a name of 100 characters, a URL of 2,048, and a few members. */
export const APP_BODY_LIMIT_BYTES = 8 * 1024;

/** Twice the structure of an app's largest body: { name, kind, mcpClientId, clear, limits: { requestsPerMinute } }. */
export const APP_BODY_STRUCTURE = twice({ depth: 2, values: 7, keys: 6 });

/** A new app's id: 'app_' and 24 lowercase hex from the CSPRNG, the kernel's APP_ID_FORMAT. */
export function mintAppId(): string {
    return `app_${randomBytes(12).toString('hex')}`;
}

/** An app as the surface's App writes it. */
export function appAnswer(app: App): Record<string, unknown> {
    return {
        appId: app.appId, name: app.name, kind: app.kind, mcpClientId: app.mcpClientId, clear: app.clear, approval: app.approval,
        limits: app.requestsPerMinute === null ? {} : { requestsPerMinute: app.requestsPerMinute }, revision: app.revision, createdAt: app.createdAt.toISOString(),
    };
}

/** A statement's failure as a route answers it. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof AppStoreFailure || error instanceof AdministrationReadFailure) return statementFailure(error.name, error.code);
    return thrown(error);
}

/** The page's size a request asks for: the declared default, 25, unless given. */
const limitOf = (query: Readonly<Record<string, string>>): number => (query.limit === undefined ? 25 : Number(query.limit));

/** The routes of a project's apps, by operationId. */
export function createAppRoutes(options: AdministrationRouteOptions): Readonly<Record<'listApps' | 'createApp' | 'getApp' | 'updateApp' | 'deleteApp', Handler>> {
    const listAppsRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const after = request.query.cursor ?? null;
            if (after !== null && !APP_ID_FORMAT.test(after)) return invalidRequest([{ in: 'query', name: 'cursor', code: 'malformed_parameter' }]);
            const limit = limitOf(request.query);
            try {
                const page = await listApps(proven.db, proven.proof, request.params.projectId as string, after, limit + 1);
                const refusal = callerRefused(page.caller, 'any');
                if (refusal !== null) return refusal;
                const apps = page.apps ?? [];
                const shown = apps.slice(0, limit);
                return { status: 200, body: { data: shown.map(appAnswer), nextCursor: apps.length > limit ? shown.at(-1)?.appId ?? null : null }, outcome: { rows: shown.length } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const createAppRoute: Handler = {
        bodyLimitBytes: APP_BODY_LIMIT_BYTES,
        bodyStructure: APP_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const key = readIdempotencyKey(request.headers);
            if (!key.ok) return refused(key.reason);
            const parsed = AppCreate.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const body = parsed.data;
            if ((body.kind === 'mcp_client') !== (body.mcpClientId !== undefined)) {
                return invalidRequest([{ path: '/mcpClientId', code: 'custom', message: 'An mcp_client names its client id, and an agent none' }], 'invalid_body');
            }
            const projectId = request.params.projectId as string;
            if (request.query.dryRun === 'true') return dryRun(proven, projectId);
            const operation = {
                keyDigest: idempotencyKeyDigest(key.key),
                fingerprint: operationFingerprint('createApp', [projectId, body.name, body.kind, body.mcpClientId ?? null, body.clear ?? null, body.limits?.requestsPerMinute ?? null]),
            };
            try {
                const creation = await createApp(proven.db, proven.proof, {
                    appId: mintAppId(), projectId, name: body.name, kind: body.kind, mcpClientId: body.mcpClientId ?? null, clear: body.clear ?? 'on_request',
                    requestsPerMinute: body.limits?.requestsPerMinute ?? null, at: proven.at, operation,
                });
                const refusal = callerRefused(creation.caller, 'admin');
                if (refusal !== null) return refusal;
                if (creation.created !== null) return { status: 201, body: appAnswer(creation.created) };
                // The operation named already: in this statement's snapshot, beside its caller; or by a creation of it that committed
                // meanwhile, read again with its caller, which answers first.
                let named = creation.named;
                if (named === null) {
                    const again = await readAppOperation(proven.db, proven.proof, projectId, (creation.caller.session as { subject: string }).subject, operation.keyDigest);
                    const changed = callerRefused(again.caller, 'admin');
                    if (changed !== null) return changed;
                    named = again.named;
                }
                // A removed app's operation names nothing the key can make again: 422 for any request under it, as a creation's
                // whose project or Space is gone (creationRoutes.ts, answerFound).
                if (named === null || named.app.removed || named.app.projectId !== projectId || named.fingerprint !== operation.fingerprint) return refused('idempotency_key_reused');
                return { status: 201, body: appAnswer(named.app), outcome: { repeated: true } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    /** A dry run: the caller's read alone, its refusals in their order, and nothing written. */
    async function dryRun(proven: ProvenRequest, projectId: string): Promise<RouteAnswer> {
        try {
            return callerRefused(await readAdministrationCaller(proven.db, proven.proof, projectId), 'admin') ?? { status: 200, body: { wouldAccept: true } };
        } catch (error) {
            return failed(error);
        }
    }

    const getAppRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const read = await getApp(proven.db, proven.proof, request.params.projectId as string, request.params.appId as string);
                const refusal = callerRefused(read.caller, 'any');
                if (refusal !== null) return refusal;
                return read.app === null ? refused('app_not_found') : { status: 200, body: appAnswer(read.app) };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const updateAppRoute: Handler = {
        bodyLimitBytes: APP_BODY_LIMIT_BYTES,
        bodyStructure: APP_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const revision = ifMatchRevision(request.headers['if-match']);
            if (revision === 'absent') return refused('if_match_required');
            const parsed = AppUpdate.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const patch: AppPatch = {
                ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
                ...(parsed.data.clear === undefined ? {} : { clear: parsed.data.clear }),
                ...(parsed.data.limits === undefined ? {} : { limits: { requestsPerMinute: parsed.data.limits.requestsPerMinute ?? null } }),
                ...(parsed.data.approval === undefined ? {} : { approval: parsed.data.approval }),
            };
            try {
                const update = await updateApp(proven.db, proven.proof, request.params.projectId as string, request.params.appId as string,
                    revision === 'malformed' ? -1 : revision, patch);
                const refusal = callerRefused(update.caller, 'admin');
                if (refusal !== null) return refusal;
                if (update.updated !== null) return { status: 200, body: appAnswer(update.updated) };
                if (update.currentRevision === null) return refused('app_not_found');
                if (update.noHost) return invalidRequest([{ path: '/approval', code: 'custom', message: 'An mcp_client\'s host alone is approved, and an agent has none' }], 'invalid_body');
                return refused('revision_mismatch');
            } catch (error) {
                return failed(error);
            }
        },
    };

    const deleteAppRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const removal = await deleteApp(proven.db, proven.proof, request.params.projectId as string, request.params.appId as string, proven.at);
                const refusal = callerRefused(removal.caller, 'admin');
                if (refusal !== null) return refusal;
                if (!removal.present) return refused('app_not_found');
                return { status: 204, outcome: { revoked: removal.removed, rows: removal.keysRevoked } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    return Object.freeze({ listApps: listAppsRoute, createApp: createAppRoute, getApp: getAppRoute, updateApp: updateAppRoute, deleteApp: deleteAppRoute });
}

/**
 * The revision If-Match names: absent, 428; `*`, any revision of the live app (RFC 9110, 13.1.1), null; a revision, bare or as a
 * quoted entity tag; anything else names no revision the app can have, and is answered revision_mismatch.
 */
export function ifMatchRevision(value: string | string[] | undefined): number | null | 'absent' | 'malformed' {
    if (value === undefined || value === '') return 'absent';
    if (typeof value !== 'string') return 'malformed';
    if (value.trim() === '*') return null;
    const match = /^\s*(?:"([1-9][0-9]{0,8})"|([1-9][0-9]{0,8}))\s*$/.exec(value);
    return match === null ? 'malformed' : Number(match[1] ?? match[2]);
}
