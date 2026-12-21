// What the installation in memory answers a plain HTTPS request: the surface its edge serves and the edge's REST plane; the hosted MCP, its
// messages JSON-RPC's; the pages of the core's authorization server, from a host's request, through the person's consent, to the token; and
// what the core says to a request no client of its own sends, one with no proof, or an envelope a program sealed by itself.

import { APP_REDIRECT_URI } from '../../idp/keycloak.ts';
import { MCP_PROTOCOL_VERSION, PROBLEMS } from '../../../packages/sdk/src/index.ts';
import { MCP_WRITING } from '../../../packages/masker-wire/src/index.ts';
import { MCP_VIEW, asJson, type Json } from '../contracts.ts';
import { SERVED_EDGE } from '../coverage.ts';
import type { Request, Requested } from '../doors.ts';
import { problemOf } from './client.ts';
import { Refused, type Presented } from './core.ts';
import { openedFrom } from './sealed.ts';
import { CORE, EDGE, ISSUER, at, digest, mintedSecret, mintedUuid, type Refresh, type State } from './state.ts';
import { toolResult, type Outcome, type World } from './world.ts';

const json = (status: number, body: unknown): Requested => ({ status, headers: { 'content-type': 'application/json' }, text: JSON.stringify(body) });

/** What a request comes to: the operation's answer, or the problem it is refused with; a call the edge puts off is not made. */
async function outcomeOf({ manner: { busy } }: State, call: string, answer: () => Promise<unknown>): Promise<Outcome> {
    const putOff = busy.indexOf(call);
    try {
        if (putOff >= 0) {
            busy.splice(putOff, 1);
            throw new Refused(call.startsWith('hosted_mcp') ? 'masker_unavailable' : 'unavailable');
        }
        return { answer: await answer() };
    } catch (error) {
        if (!(error instanceof Refused)) throw error;
        return { problem: problemOf(error) };
    }
}

/** The caller of a request at the edge, on a credential of one of its planes: a person's session and an app's key ask the core, with their proof. */
function atTheEdge({ tokens }: State, bearer: string, plane: string): Presented {
    if (/^gb[sk]_/.test(bearer)) throw new Refused('bound_credential_requires_request_proof');
    if (tokens[bearer] !== undefined && tokens[bearer].audience !== plane) throw new Refused('unauthorized');
    return { bearer, thumbprint: null };
}

/** The caller of a request at the core that carries a bearer alone: one of the edge's has no business there, any other wants its proof. */
function withNoProof(bearer: string): never {
    throw new Refused(bearer.startsWith('gbe_') ? 'unbound_credential_edge_only' : 'client_proof_missing');
}

/** An operation a plain request names by its path, at the edge or at the core: its name, and what its answer is. */
function operationAt(world: World, { origin, pathname, searchParams }: URL, { method = 'GET', headers = {}, body = '' }: Request): { readonly name: string; readonly status: number; answer(): Promise<unknown> } | null {
    const { state } = world;
    const bearer = (headers.authorization ?? '').replace(/^Bearer /, '');
    const of = /^\/v1\/projects\/([^/]+)\/(spaces|identity-lists)(?:\/([^/]+)\/memories)?$/.exec(pathname);
    const projectId = of?.[1];
    if (origin === EDGE && pathname === '/v1/openapi.json') return { name: 'getEdgeSurface', status: 200, answer: async () => SERVED_EDGE };
    if (origin === EDGE && of?.[2] === 'spaces') return { name: 'edgeListSpaces', status: 200, answer: async () => world.ask(atTheEdge(state, bearer, 'edge-rest'), 'listSpaces', { projectId }) };
    if (origin === EDGE && of?.[2] === 'identity-lists') {
        return { name: 'edgeListIdentities', status: 200, answer: async () => world.ask(atTheEdge(state, bearer, 'edge-rest'), 'listIdentities', { projectId, limit: Number(searchParams.get('limit') ?? 25), ...asJson(JSON.parse(body)) }) };
    }
    if (origin !== CORE || !pathname.startsWith('/v1/')) return null;
    if (method === 'POST' && of?.[3] !== undefined) {
        const key = state.projects.flatMap((p) => p.keys).find((k) => k.keyId === state.bearers[bearer]);
        const answer = async () => world.ask({ bearer, thumbprint: key?.clientKeyThumbprint ?? null }, 'ingestMemory', { projectId, spaceId: of[3], idempotencyKey: headers['idempotency-key'], ...openedFrom(body, state.now) });
        return { name: 'ingestMemory', status: 202, answer };
    }
    return { name: pathname === '/v1/projects' ? 'listProjects' : 'listSpaces', status: 200, answer: async () => withNoProof(bearer) };
}

/** The operations of the hosted MCP's tools, and what one of them asks the core for a call of its own. */
const TOOLS: Readonly<Record<string, (call: Json) => readonly [string, Json]>> = {
    genesysbrain_search: (call) => ['search', call], genesysbrain_ingest: (call) => ['ingestMemory', { ...MCP_WRITING, ...call }], genesysbrain_get_job: (call) => ['getJob', call],
    genesysbrain_spaces: (call) => ['listSpaces', call],
};

/** A message to the hosted MCP answered: what it is and its tools to whoever asks, a tool's call to a host's credential. */
async function rpc(world: World, { headers = {}, body = '' }: Request): Promise<Requested> {
    const { id, method, params } = JSON.parse(body) as { readonly id: number; readonly method: string; readonly params: Json };
    const bearer = (headers.authorization ?? '').replace(/^Bearer /, '');
    const token = world.state.tokens[bearer];
    if (token === undefined || token.audience !== 'edge-mcp' || token.ended || token.expiresAt <= at(world.state)) return json(PROBLEMS.unauthorized.status, problemOf(new Refused('unauthorized')));
    const answered = (result: unknown): Requested => json(200, { jsonrpc: '2.0', id, result });
    if (method !== 'tools/call') {
        const said = world.says('hosted_mcp', method, { answer: method === 'server/discover' ? { resultType: 'complete', supportedVersions: [MCP_PROTOCOL_VERSION], capabilities: { tools: {} } }
            : { resultType: 'complete', tools: MCP_VIEW.filter((t) => t.server === 'hosted').map(({ server: _server, operations: _operations, ...tool }) => tool) } });
        return answered('problem' in said ? said.problem : said.answer);
    }
    const name = String(params.name);
    const [operation, input] = TOOLS[name]?.(asJson(params.arguments)) ?? [name, {}];
    const said = world.says('hosted_mcp', name, await outcomeOf(world.state, `hosted_mcp ${name}`, () => world.ask({ bearer, thumbprint: null }, operation, input)));
    if (!('problem' in said)) return answered(toolResult(said));
    const { status: _status, ...problem } = said.problem;
    return answered(toolResult({ problem }));
}

const redirected = (to: string, cookies: readonly string[] = []): Requested => ({ status: 302, headers: { location: to, 'set-cookie': [...cookies] }, text: '' });

/** How long an MCP host's bearer lives, in seconds. */
const HOST_LIFE = 900;

/** A host's next bearer, for whoever let it in, and what renews it once. */
function issued(state: State, { subject, client }: Omit<Refresh, 'ended'>): Requested {
    const [token, refresh] = [mintedSecret(state, 'gbe_'), mintedSecret(state, 'gbr_')];
    state.tokens[token] = { audience: 'edge-mcp', session: null, subject, client, expiresAt: at(state, HOST_LIFE * 1_000), ended: false };
    state.refreshes[refresh] = { subject, client, ended: false };
    return json(200, { access_token: token, token_type: 'Bearer', expires_in: HOST_LIFE, refresh_token: refresh, scope: 'genesysbrain' });
}

/** The token endpoint's two grants: a code's, to whoever began it, and a refresh token's, each good once. */
function granted(state: State, form: URLSearchParams): Requested {
    const refused = json(400, { error: 'invalid_grant' });
    if (form.get('grant_type') === 'authorization_code') {
        const held = begun(state, form.get('code'));
        if (held.challenge !== digest(form.get('code_verifier') ?? '').toString('base64url')) return refused;
        return issued(state, { subject: String(held.subject), client: String(held.client) });
    }
    const held = state.refreshes[form.get('refresh_token') ?? ''];
    if (held === undefined || held.ended || held.client !== form.get('client_id')) return refused;
    held.ended = true;
    return issued(state, held);
}

/** What a sign-in's pages hand on under a value of their own, kept; and what was begun under one, taken once. */
function kept(state: State, held: Json): string {
    const name = mintedUuid(state);
    state.signIns[name] = { ...held };
    return name;
}
function begun(state: State, name: string | null): Json {
    const held = state.signIns[name ?? ''] ?? {};
    delete state.signIns[name ?? ''];
    return held;
}

/** The authorization server's pages: a host's request sent on to the issuer, the person back from it asked her consent, the host given its code and then its tokens. */
function signingIn(state: State, { pathname, searchParams }: URL, body: string): Requested | null {
    const form = new URLSearchParams(body);
    if (pathname === '/.well-known/oauth-authorization-server') return json(200, { issuer: CORE, authorization_endpoint: `${CORE}/oauth/authorize`, token_endpoint: `${CORE}/oauth/token` });
    if (pathname === '/oauth/authorize') {
        const name = kept(state, { client: searchParams.get('client_id'), state: searchParams.get('state'), challenge: searchParams.get('code_challenge') });
        return redirected(`${ISSUER}/protocol/openid-connect/auth?${new URLSearchParams({ client_id: 'genesysbrain-core', redirect_uri: `${CORE}/oauth/callback`, state: name })}`, [`__Host-gb_state=${name}; Secure; HttpOnly; Path=/`]);
    }
    if (pathname === '/oauth/callback') {
        const name = kept(state, { ...begun(state, searchParams.get('state')), ...begun(state, searchParams.get('code')) });
        return { status: 200, headers: { 'set-cookie': [`__Host-gb_consent=${name}; Secure; HttpOnly; Path=/`] }, text: `<form method="post" action="/oauth/consent"><input type="hidden" name="consent_token" value="${name}"></form>` };
    }
    if (pathname === '/oauth/consent') {
        const held = begun(state, form.get('consent_token'));
        return redirected(`${APP_REDIRECT_URI}?${new URLSearchParams({ code: kept(state, held), state: String(held.state), iss: CORE })}`);
    }
    return pathname === '/oauth/token' ? granted(state, form) : null;
}

/** A request answered, its redirect as it is. */
export async function pagesOf(world: World, url: URL, request: Request): Promise<Requested> {
    if (url.origin === EDGE && url.pathname === '/mcp') return rpc(world, request);
    if (url.origin === EDGE && url.pathname === '/.well-known/oauth-protected-resource/mcp') return json(200, { resource: `${EDGE}/mcp`, authorization_servers: [CORE] });
    const operation = operationAt(world, url, request);
    if (operation !== null) {
        const said = world.says('edge_rest', operation.name, await outcomeOf(world.state, `edge_rest ${operation.name}`, operation.answer));
        return 'problem' in said ? json(Number(said.problem.status), said.problem) : json(operation.status, said.answer);
    }
    const page = url.origin === CORE ? signingIn(world.state, url, request.body ?? '') : null;
    if (page === null) throw new Error(`the installation in memory serves nothing at ${url.origin}${url.pathname}`);
    return page;
}
