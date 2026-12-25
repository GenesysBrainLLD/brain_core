// The route table's reader (tools/indexer/routes.ts): the composition's handlers joined to the declaration, one row a
// served operation, a handler made by a factory or the member of its name of what a factory made; a handler for an operation
// the declaration does not serve, a served operation no handler serves, a handler made by no factory the composition imports,
// and a member of another operation's name, each refused.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Project } from 'ts-morph';
import { listFiles } from './generate.ts';
import { readAliases } from './modules.ts';
import { OPENED_TOOL_NAMES } from '../../packages/masker-wire/src/tools.ts';
import { COMPOSITION, EDGE_COMPOSITION, routeRows } from './routes.ts';

const REPO = join(import.meta.dirname, '..', '..');
const known = new Set(listFiles(REPO));
const aliases = readAliases(REPO);
const TEXT = readFileSync(join(REPO, COMPOSITION), 'utf8');

/** The composition's source, its text as given, at its own path, so that its imports resolve as the real one's. */
function composition(text: string) {
    const project = new Project({ useInMemoryFileSystem: true, skipAddingFilesFromTsConfig: true });
    return project.createSourceFile(join(REPO, COMPOSITION), text);
}

/** The edge's composition's source, its text as given, at its own path. */
function edgeComposition(text: string) {
    const project = new Project({ useInMemoryFileSystem: true, skipAddingFilesFromTsConfig: true });
    return project.createSourceFile(join(REPO, EDGE_COMPOSITION), text);
}

const EDGE_TEXT = readFileSync(join(REPO, EDGE_COMPOSITION), 'utf8');

/** The rows of a composition's text, the edge's composition beside it. */
const rowsOf = (text: string) => routeRows(REPO, composition(text), aliases, known, edgeComposition(EDGE_TEXT));

test('one row a served operation, its method and path the declaration\'s, its handler\'s module the factory\'s', () => {
    const rows = rowsOf(TEXT);
    assert.deepEqual(rows.map((r) => `${r.method} ${r.path} ${r.plane} ${r.handler_module}`).sort(), [
        'DELETE /v1/projects/{projectId} core services/core/src/http/deletionRoutes.ts',
        'DELETE /v1/projects/{projectId}/apps/{appId} core services/core/src/http/appRoutes.ts',
        'DELETE /v1/projects/{projectId}/closing-grants/{grantId} core services/core/src/http/closingGrantRoutes.ts',
        'DELETE /v1/projects/{projectId}/end-users/{endUserId} core services/core/src/http/endUserRoutes.ts',
        'DELETE /v1/projects/{projectId}/keys/{keyId} core services/core/src/http/keyRoutes.ts',
        'DELETE /v1/projects/{projectId}/spaces/{spaceId} core services/core/src/http/deletionRoutes.ts',
        'DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId} core services/core/src/http/chatDeletionRoutes.ts',
        'DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId} core services/core/src/http/chatDeletionRoutes.ts',
        'DELETE /v1/projects/{projectId}/spaces/{spaceId}/documents/{documentId} core services/core/src/http/deletionRoutes.ts',
        'DELETE /v1/sessions/current core services/core/src/http/logoutRoute.ts',
        'GET /.well-known/oauth-authorization-server core services/core/src/http/oauthRoutes.ts',
        `GET /.well-known/oauth-protected-resource/mcp edge ${EDGE_COMPOSITION}`,
        'GET /oauth/authorize core services/core/src/http/oauthRoutes.ts',
        'GET /oauth/callback core services/core/src/http/oauthRoutes.ts',
        'GET /v1/credentials/current core services/core/src/http/credentialRoute.ts',
        'GET /v1/masker/certificates core services/core/src/http/certificatesRoute.ts',
        'GET /v1/openapi.json core services/core/src/http/surfaceRoute.ts',
        `GET /v1/openapi.json edge ${EDGE_COMPOSITION}`,
        'GET /v1/projects core services/core/src/http/discoveryRoute.ts',
        'GET /v1/projects/{projectId}/apps core services/core/src/http/appRoutes.ts',
        'GET /v1/projects/{projectId}/apps/{appId} core services/core/src/http/appRoutes.ts',
        'GET /v1/projects/{projectId}/closing-grants core services/core/src/http/closingGrantRoutes.ts',
        'GET /v1/projects/{projectId}/conversations core services/core/src/http/conversationListRoute.ts',
        'GET /v1/projects/{projectId}/jobs/{jobId} core services/core/src/http/jobRoute.ts',
        `GET /v1/projects/{projectId}/jobs/{jobId} edge ${EDGE_COMPOSITION}`,
        'GET /v1/projects/{projectId}/administrators core services/core/src/http/peopleRoutes.ts',
        'GET /v1/projects/{projectId}/erasures/{erasureId} core services/core/src/http/erasureRoutes.ts',
        'GET /v1/projects/{projectId}/erasures/{erasureId}/recipients core services/core/src/http/erasureRoutes.ts',
        'GET /v1/projects/{projectId}/keys core services/core/src/http/keyRoutes.ts',
        'GET /v1/projects/{projectId}/keys/{keyId} core services/core/src/http/keyRoutes.ts',
        'GET /v1/projects/{projectId}/person-requests core services/core/src/http/personRequestRoutes.ts',
        'GET /v1/projects/{projectId}/person-requests/{requestId} core services/core/src/http/personRequestRoutes.ts',
        'GET /v1/projects/{projectId}/policy core services/core/src/http/policyRoute.ts',
        'GET /v1/projects/{projectId}/spaces core services/core/src/http/spacesRoute.ts',
        `GET /v1/projects/{projectId}/spaces edge ${EDGE_COMPOSITION}`,
        'GET /v1/projects/{projectId}/spaces/{spaceId}/members core services/core/src/http/peopleRoutes.ts',
        'GET /v1/projects/{projectId}/types core services/core/src/http/typeRoutes.ts',
        'PATCH /v1/projects/{projectId} core services/core/src/http/projectSettingsRoute.ts',
        'PATCH /v1/projects/{projectId}/apps/{appId} core services/core/src/http/appRoutes.ts',
        'POST /oauth/consent core services/core/src/http/oauthRoutes.ts',
        'POST /oauth/token core services/core/src/http/oauthRoutes.ts',
        'POST /v1/edge-tokens core services/core/src/http/edgeTokenRoute.ts',
        'POST /v1/edge/admission internal services/core/src/http/edgeRoutes.ts',
        'POST /v1/edge/credential internal services/core/src/http/edgeRoutes.ts',
        'POST /v1/edge/identity-list internal services/core/src/http/identityListRoute.ts',
        'POST /v1/edge/job internal services/core/src/http/edgeRoutes.ts',
        'POST /v1/edge/search internal services/core/src/http/edgeSearchRoutes.ts',
        'POST /v1/edge/search-admission internal services/core/src/http/edgeSearchRoutes.ts',
        'POST /v1/edge/spaces internal services/core/src/http/edgeRoutes.ts',
        'POST /v1/ingest internal services/core/src/http/ingestRoute.ts',
        'POST /v1/projects core services/core/src/http/creationRoutes.ts',
        'POST /v1/projects/{projectId}/administrator-removals core services/core/src/http/peopleRoutes.ts',
        'POST /v1/projects/{projectId}/administrators core services/core/src/http/peopleRoutes.ts',
        'POST /v1/projects/{projectId}/apps core services/core/src/http/appRoutes.ts',
        'POST /v1/projects/{projectId}/changes core services/core/src/http/feedRoute.ts',
        'POST /v1/projects/{projectId}/closing-grants core services/core/src/http/closingGrantRoutes.ts',
        'POST /v1/projects/{projectId}/end-users core services/core/src/http/endUserRoutes.ts',
        'POST /v1/projects/{projectId}/erasure-proposals core services/core/src/http/erasureRoutes.ts',
        'POST /v1/projects/{projectId}/erasure-requests core services/core/src/http/personRequestRoutes.ts',
        'POST /v1/projects/{projectId}/erasures core services/core/src/http/erasureRoutes.ts',
        'POST /v1/projects/{projectId}/identity-links core services/core/src/http/identityRoutes.ts',
        'POST /v1/projects/{projectId}/identity-lists core services/core/src/http/identityListRoute.ts',
        `POST /v1/projects/{projectId}/identity-lists edge ${EDGE_COMPOSITION}`,
        'POST /v1/projects/{projectId}/identity-unmerge-removals core services/core/src/http/identityRoutes.ts',
        'POST /v1/projects/{projectId}/identity-unmerges core services/core/src/http/identityRoutes.ts',
        'POST /v1/projects/{projectId}/identity-vetoes core services/core/src/http/identityRoutes.ts',
        'POST /v1/projects/{projectId}/key-revocations core services/core/src/http/keyRoutes.ts',
        'POST /v1/projects/{projectId}/keys core services/core/src/http/keyRoutes.ts',
        'POST /v1/projects/{projectId}/keys/{keyId}/adoptions core services/core/src/http/keyRoutes.ts',
        'POST /v1/projects/{projectId}/person-request-closures core services/core/src/http/personRequestRoutes.ts',
        'POST /v1/projects/{projectId}/search core services/core/src/http/searchRoute.ts',
        `POST /v1/projects/{projectId}/search edge ${EDGE_COMPOSITION}`,
        'POST /v1/projects/{projectId}/spaces core services/core/src/http/creationRoutes.ts',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations core services/core/src/http/conversationRoutes.ts',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history core services/core/src/http/turnRoute.ts',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked core services/core/src/http/historyRoutes.ts',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages core services/core/src/http/turnRoute.ts',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}/forget core services/core/src/http/chatDeletionRoutes.ts',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/member-removals core services/core/src/http/peopleRoutes.ts',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/members core services/core/src/http/peopleRoutes.ts',
        'POST /v1/projects/{projectId}/types core services/core/src/http/typeRoutes.ts',
        'POST /v1/projects/{projectId}/types/{typeId}/state core services/core/src/http/typeRoutes.ts',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/memories core services/core/src/http/sealedIngestRoute.ts',
        `POST /v1/projects/{projectId}/spaces/{spaceId}/memories edge ${EDGE_COMPOSITION}`,
        'POST /v1/projects/{projectId}/veto-requests core services/core/src/http/personRequestRoutes.ts',
        'PUT /v1/projects/{projectId}/policy core services/core/src/http/policyRoute.ts',
        'POST /v1/sessions core services/core/src/http/authenticationExchange.ts',
        'POST /v1/sessions/current/rotations core services/core/src/http/rotationRoute.ts',
        ...OPENED_TOOL_NAMES.map((name) => `POST /v1/projects/{projectId}/tools/${name.replaceAll('_', '-')} core services/core/src/http/toolRoute.ts`),
    ].sort());
    for (const row of rows) assert.ok(known.has(String(row.handler_module)), String(row.handler_module));
});

test('a handler for an operation not served, one on the other plane\'s listener, a served operation with no handler, a handler of no imported factory, and a member of another operation\'s name are refused', () => {
    const elsewhere = TEXT.replace('getSurface: createSurfaceRoute(options.accountsPublicUrl),', 'getSurface: createSurfaceRoute(options.accountsPublicUrl),\n                internalEdgeAdmit: edge.internalEdgeAdmit,')
        .replace(/ {16}internalEdgeAdmit: edge\.internalEdgeAdmit,\n(?=\s*internalEdgeGetJob)/, '');
    assert.notEqual(elsewhere, TEXT, 'the mutation applied');
    assert.throws(() => rowsOf(elsewhere), /a handler for internalEdgeAdmit, of the internal plane, on the core plane's listener/);
    const stray = TEXT.replace('getSurface: createSurfaceRoute(options.accountsPublicUrl),', 'getSurface: createSurfaceRoute(options.accountsPublicUrl),\n                listMessages: createSurfaceRoute(),');
    assert.notEqual(stray, TEXT, 'the mutation applied');
    assert.throws(() => rowsOf(stray), /a handler for listMessages, which the declaration does not serve/);
    const missing = TEXT.replace('getSurface: createSurfaceRoute(options.accountsPublicUrl),', '');
    assert.notEqual(missing, TEXT, 'the mutation applied');
    assert.throws(() => rowsOf(missing), /serves getSurface, which no handler of the composition serves/);
    const unknown = TEXT.replace('getSurface: createSurfaceRoute(options.accountsPublicUrl),', 'getSurface: madeElsewhere(),');
    assert.throws(() => rowsOf(unknown), /getSurface's handler is made by no factory the composition imports/);
    const another = TEXT.replace('listApps: apps.listApps,', 'listApps: apps.getApp,');
    assert.notEqual(another, TEXT, 'the mutation applied');
    assert.throws(() => rowsOf(another), /listApps is bound to the handler of getApp/);
    const nowhere = TEXT.replace('listApps: apps.listApps,', 'listApps: madeElsewhere.listApps,');
    assert.notEqual(nowhere, TEXT, 'the mutation applied');
    assert.throws(() => rowsOf(nowhere), /listApps's handler is made by no factory the composition imports/);
});

test('the edge\'s plane, read off the masker\'s edge composition: a row each edge operation served, at its route of the same method; an edge operation served with no route refused, and every one without the edge\'s composition', () => {
    // One row each operation the edge serves, the hosted MCP's POST /mcp no operation's.
    assert.deepEqual(rowsOf(TEXT).filter((row) => row.plane === 'edge').map((row) => `${row.method} ${row.path} ${row.handler_module}`).sort(), [
        `GET /.well-known/oauth-protected-resource/mcp ${EDGE_COMPOSITION}`,
        `GET /v1/openapi.json ${EDGE_COMPOSITION}`,
        `GET /v1/projects/{projectId}/jobs/{jobId} ${EDGE_COMPOSITION}`,
        `GET /v1/projects/{projectId}/spaces ${EDGE_COMPOSITION}`,
        `POST /v1/projects/{projectId}/identity-lists ${EDGE_COMPOSITION}`,
        `POST /v1/projects/{projectId}/search ${EDGE_COMPOSITION}`,
        `POST /v1/projects/{projectId}/spaces/{spaceId}/memories ${EDGE_COMPOSITION}`,
    ]);
    // A route taken out of the table: the operation it served is served by none, as a core operation with no handler is.
    const without = EDGE_TEXT.replace(/\n\s*\{ route: 'edge_job', operationId: 'edgeGetJob'[^\n]*/, '');
    assert.notEqual(without, EDGE_TEXT, 'the mutation applied');
    assert.throws(() => routeRows(REPO, composition(TEXT), aliases, known, edgeComposition(without)), /the declaration serves edgeGetJob, which no handler of the composition serves/);
    // And without the edge's composition, the edge's operations are served by none.
    assert.throws(() => routeRows(REPO, composition(TEXT), aliases, known),
        /the declaration serves edgeGetJob, edgeIngestMemory, edgeListIdentities, edgeListSpaces, edgeSearch, getEdgeSurface, getProtectedResourceMetadata, which no handler of the composition serves/);
});

test('@lesson an edge route\'s segments are its operation\'s path: a segment or a parameter changed in the table alone refuses the generation, where the row kept the declaration\'s path', () => {
    const changed = (from: string, to: string) => {
        const text = EDGE_TEXT.replace(from, to);
        assert.notEqual(text, EDGE_TEXT, `the mutation applied: ${to}`);
        return () => routeRows(REPO, composition(TEXT), aliases, known, edgeComposition(text));
    };
    // The control: the table as it is gives the seven rows, each its operation's path.
    assert.equal(rowsOf(TEXT).filter((row) => row.plane === 'edge').length, 7);
    assert.throws(changed("segments: ['v1', 'projects', ':projectId', 'jobs', ':jobId']", "segments: ['v1', 'projects', ':projectId', 'wrong-jobs', ':jobId']"),
        /the route of edgeGetJob is \/v1\/projects\/\{projectId\}\/wrong-jobs\/\{jobId\}, where the declaration serves it at \/v1\/projects\/\{projectId\}\/jobs\/\{jobId\}/);
    assert.throws(changed("'spaces', ':spaceId', 'memories']", "'spaces', ':space', 'memories']"),
        /the route of edgeIngestMemory is \/v1\/projects\/\{projectId\}\/spaces\/\{space\}\/memories, where the declaration serves it at/);
    assert.throws(changed("segments: ['v1', 'openapi.json']", "segments: ['v1', 'openapi.json', 'more']"), /the route of getEdgeSurface is \/v1\/openapi\.json\/more/);
});
