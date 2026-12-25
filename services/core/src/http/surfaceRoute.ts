// GET /v1/openapi.json: the core's public description as it is served (packages/surface/src/operations/jobs.ts,
// getSurface) -- the operations built, each with the requirements in force --, its bytes and their ETag made once, at the
// process's first listener (services/core/src/http/surface.ts), and answered as they are: no statement, no credential,
// nothing computed for a request. The edge serves its own; the internal document is never served.

import type { Handler, RouteAnswer } from './server.ts';
import { servedDescription } from './surface.ts';

/** The description's route, getSurface, telling the account service's address where the installation gives one. */
export function createSurfaceRoute(accountsPublicUrl: string | null): Handler {
    const { bytes, etag } = servedDescription(accountsPublicUrl);
    const answer: RouteAnswer = Object.freeze({ status: 200, headers: Object.freeze({ etag }), bytes, outcome: Object.freeze({ described: true }) });
    return Object.freeze({
        bodyLimitBytes: 0,
        async handle(): Promise<RouteAnswer> {
            return answer;
        },
    });
}
