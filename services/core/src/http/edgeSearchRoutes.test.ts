// The edge's search at the core (edgeSearchRoutes.ts), through the real boundary on the internal plane's mTLS, the composition's internal
// listener (application.ts), over a live Postgres: the search's admission, its read gate on every Space named and the statements it costs;
// the search under the ticket it mints, rows or an answer, and every ticket, peer and body it refuses. Each refusal beside the request that
// passes. The credentials are written by hand (repositories/testing/edgeCredentials.ts); the masker's completion is a double of the suite's.
// Every name invented.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
    ADMISSION_TICKET_HEADER, ANSWER_REQUEST_MS, NAME_KEYS_MOST, NO_ANSWER_TEXTS, SEARCH_MOST_FIELDS, SERVICE_IDENTITY, VETOES_CARRIED_MOST, WRITERS_MOST, type CompletionAnswer,
    type CompletionRequest,
    type CompletionStep, type ModelRefusal,
} from '../../../../packages/masker-wire/src/index.ts';
import { createAccountsClient } from '../accounts/client.ts';
import { accountServiceDouble } from '../accounts/testing/service.ts';
import { PROMPT_DIGEST } from '../answer/prompts.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import { insertRootWrap } from '../repositories/enclaveWraps.ts';
import { publishGeneration, type IdentityLink } from '../repositories/identityGenerations.ts';
import { KNOWN_IDENTITIES_BOUND } from '../repositories/sealedIngestFacts.ts';
import { TEST_CLIENT_ID, insertEdgeChild, insertEdgeMcpToken, insertRefreshFamily } from '../repositories/testing/edgeCredentials.ts';
import { spacePublicationOf } from '../../../../packages/kernel-authorization/src/index.ts';
import { lexicalText, lexiconOfSpace, spaceKeyOf } from '../search/lexical.ts';
import { embeddingDouble, type EmbeddingOutcome } from '../embedding/testing/transport.ts';
import { mintTicket } from './admissionTicket.ts';
import { countStructure, twice } from './bodyStructure.ts';
import { CARRIED_ROOTS_MOST, EDGE_SEARCH_LARGEST_STRUCTURE, anchorsOf, createEdgeSearchRoutes } from './edgeSearchRoutes.ts';
import { RETRY_AFTER_SECONDS } from './server.ts';
import { maskerWith, rows, startHarness, type Harness, type HarnessOptions } from './testing/harness.ts';
import { ANSWER_DOWN, ANSWER_MODEL_WAIT, PROJECT_READ_ONLY, QUOTA_SPENT } from '../../../../packages/surface/src/index.ts';

const WAITS = { timeout: 30_000 };
const masker = SERVICE_IDENTITY.masker;

let h: Harness;
/** What a question's vector meets, a lesson's own while it runs. */
let vectorsMeet: EmbeddingOutcome = { embed: true };
/** The vectors' double the searches embed their questions with, each request it was asked in order. */
const asked = embeddingDouble(() => vectorsMeet);
/** What comes between a request's gate and its vector, where a lesson says. */
let meanwhile: (() => Promise<unknown>) | null = null;
const vectors: typeof asked = { ...asked, embeddings: async (request, options) => { await meanwhile?.(); return asked.embeddings(request, options); } };
/** Every completion the masker was asked, in order; each answered by a lesson's `completing`, and with none of it the masker is unavailable. */
const completions: CompletionRequest[] = [];
let completing: ((request: CompletionRequest) => CompletionAnswer | Error) | null = null;

/** The suite's world on a harness of its own, `accounts` the account port's client where it is on. */
async function started(accounts?: HarnessOptions['accounts']): Promise<Harness> {
    const h = await startHarness({
        ...(accounts === undefined ? {} : { accounts }),
        embeddings: vectors,
        relay: { holding: 'cancel' },
        masker: maskerWith({
            completion: async (request) => {
                completions.push(request);
                const answer = completing?.(request) ?? new MaskerUnavailable();
                if (answer instanceof Error) throw answer;
                // An agent's call, answer or tool of no name comes back sealed as its model wrote it, as the masker hands it.
                const sealed = request.model.purpose === 'reason' && ['call', 'answer', 'unknown_tool'].includes(answer.step.kind);
                return sealed ? { ...answer, written: `TEST.${'A'.repeat(16)}.${'A'.repeat(8)}.${'B'.repeat(22)}` } : answer;
            },
        }),
    });
    const w = rows(h);
    await w.project('prj', 'owner');
    await w.space('prj', 'default');
    await w.space('prj', 'second');
    await w.space('prj', 'shut');
    await w.member('prj', 'default', 'member');
    await w.member('prj', 'second', 'member');
    await w.member('prj', 'shut', 'someone-else');
    await w.project('other', 'owner');
    await w.space('other', 'default');
    await w.member('other', 'default', 'member');
    // The root the core carries and never opens: TEST bytes of a wrap's length, under a kid of the grammar.
    await insertRootWrap(h.database.db, { projectId: 'prj', generation: 0, keyId: `${'A'.repeat(42)}A`, ciphertext: randomBytes(60) });
    return h;
}

before(async () => { h = await started(); });
after(async () => { await h?.close(); });

const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
/** A ticket's claims as its payload carries them: what the masker never reads, and a lesson does. */
const claimsOf = (ticket: string) => JSON.parse(Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;

/** A session's child for `subject`, under a bound session of the data plane the exchange minted, its life the child's 15 minutes. */
async function child(subject: string) {
    const { bearer: mother } = await h.signIn(subject);
    const [{ session_id: motherId }] = await h.scratch.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(mother)}`;
    const bearer = `gbe_TEST${randomBytes(30).toString('base64url').slice(0, 39)}`;
    await insertEdgeChild(h.database.db, motherId, { tokenHash: bearerSecretHash(bearer), subject, createdAt: new Date(h.clock.now()), expiresAt: new Date(h.clock.now() + 900_000) });
    return { bearer, mother };
}

/** An MCP host's credential for `subject`, its family open, its client the suites' unless given. */
async function mcpToken(subject: string, clientId: string = TEST_CLIENT_ID) {
    const now = new Date(h.clock.now());
    const family = await insertRefreshFamily(h.database.db, { subject, createdAt: now, expiresAt: new Date(h.clock.now() + 7 * 86_400_000), clientId });
    const bearer = `gbe_TEST${randomBytes(30).toString('base64url').slice(0, 39)}`;
    await insertEdgeMcpToken(h.database.db, family, { tokenHash: bearerSecretHash(bearer), subject, createdAt: now, expiresAt: new Date(h.clock.now() + 900_000) });
    return bearer;
}

/** The search's admission asked by the masker, or by `service`: its answer, the statements it sent and its line's outcome. */
async function admitSearch(
    bearer: string, spaceIds: readonly string[], over: { readonly projectId?: string; readonly service?: string; readonly audience?: 'edge-rest' | 'edge-mcp' } = {},
) {
    h.log.clear();
    const reply = await h.request('POST', '/v1/edge/search-admission', {
        service: over.service ?? masker, body: { credentialDigest: sha256(bearer), audience: over.audience ?? 'edge-rest', projectId: over.projectId ?? 'prj', spaceIds },
    });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}

/** What an answer's maskings carry as the masker hands it back: the admission's roots, no known name. */
const CARRY = Object.freeze({ roots: [{ purpose: 1, space: null, counter: 0, kid: `${'A'.repeat(42)}A`, blob: 'AAAA' }], knownIdentities: [], vetoes: { pairs: [], past: false } });
/** A continuation of gbcap/1's form: what the core carries and never opens. */
const CONTINUATION = 'eyJ2IjoxfQ.AAAAAAAAAAAAAAAA.AAAA.AAAAAAAAAAAAAAAAAAAAAA';

const NO_FAULTS = Object.freeze({ handles: [], tags: [], forms: 0 });
/** A step as the masker hands it back, in `asks` requests of the model's. */
const stepOf = (step: CompletionStep, asks = 1): CompletionAnswer => ({ step, asks });
/** A direct answer that is not the rows', then each of the agent's steps an answer from what the model knows: what an answer asked here comes to. */
const answering = (request: CompletionRequest): CompletionAnswer => stepOf(request.model.purpose === 'answer'
    ? { kind: 'answer', text: '', rows: [], from: 'knowledge', faults: NO_FAULTS } : { kind: 'answer', text: 'TEST the lease of the depot.', rows: [], from: 'knowledge', faults: NO_FAULTS });

/** The search asked under `ticket`: the masked question, its project and Spaces as the masker read them, and what it wants. */
async function search(ticket: string | undefined, body: Readonly<Record<string, unknown>> = {}, service: string = masker) {
    h.log.clear();
    const reply = await h.request('POST', '/v1/edge/search', {
        service, headers: ticket === undefined ? {} : { [ADMISSION_TICKET_HEADER]: ticket },
        body: { projectId: 'prj', spaceIds: ['default'], question: 'What did [PERSON_0123456789abcdef] sign?', nameKeys: [], limit: null, fields: null, want: 'rows', continuation: null, carry: null, clear: null, writers: null,
            source: null, marks: 0, ...body },
    });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}

test('@lesson the search\'s admission reads the credential, its project and the reader\'s candidates in one statement, decides the gate once, and only then reads the subject\'s view\'s summary, kept for the view after: its ticket names the subject, the project and the Spaces admitted, and what the masking carries comes with it', WAITS, async () => {
    const { bearer } = await child('member');
    const reply = await admitSearch(bearer, ['default', 'second']);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    const answer = reply.body as Record<string, unknown>;
    assert.deepEqual(Object.keys(answer).sort(), ['currentEpoch', 'host', 'knownIdentities', 'limits', 'policy', 'profile', 'registryGeneration', 'roots', 'subject', 'ticket', 'ticketExpiresAt', 'vetoes', 'vocabulary']);
    assert.deepEqual([answer.subject, answer.limits, answer.host, answer.knownIdentities, answer.vetoes, answer.registryGeneration, answer.vocabulary, (answer.roots as unknown[]).length, answer.currentEpoch],
        ['member', null, null, [], { pairs: [], past: false }, 0, { entries: [], keys: [], ids: [] }, 1, 0]);
    assert.deepEqual(answer.policy, { forbidden: [], released: [], key: null, app: null, host: null }, 'the policy, read in the same statement: no switch set, no key\'s level at the edge');
    const claims = claimsOf(String(answer.ticket));
    assert.deepEqual([claims.op, claims.sub, claims.aud, claims.ws, claims.sps, claims.exp, claims.rg], ['search', 'member', 'edge-rest', 'prj', ['default', 'second'], Math.floor(h.clock.now() / 1000) + 300, 0]);
    assert.equal(answer.ticketExpiresAt, claims.exp);
    assert.equal(reply.statements.length, 2, reply.statements.join('\n'));
    assert.match(reply.statements[0]!, /"edge_credential"[\s\S]*core"?\."?cluster_members/i, 'the credential and the memberships in one statement');
    assert.doesNotMatch(reply.statements[0]!, /for (update|share|no key update|key share)|insert into|update core|update "core"|delete from|pg_advisory/i, 'no lock, no write');
    assert.match(reply.statements[1]!, /"vocabulary_counts"/, 'the summary, once the gate admitted the read');
    assert.deepEqual(reply.outcome, { spaces: 2 });
    const kept = await admitSearch(bearer, ['default']);
    assert.deepEqual([kept.status, kept.statements.length, (kept.body as Record<string, unknown>).vocabulary], [200, 1, { entries: [], keys: [], ids: [] }],
        'the same view, whatever the Spaces asked, its summary kept: the one statement');
});

// @lesson -- red with the release left out of the admission's statement or of the policy it hands the masker (spaceReadFacts.ts,
// readEdgeSearchFacts; exitSwitches.ts): the masker told no name released where the project's switches release one.
test('@lesson the search\'s admission hands the masker the project\'s switches as its one statement reads them: the families they forbid and the names they release, each in its order; none released where no switch releases one', WAITS, async () => {
    const { bearer } = await child('member');
    const policyOf = async () => {
        const reply = await admitSearch(bearer, ['default']);
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        assert.match(reply.statements[0]!, /"edge_credential"[\s\S]*core"?\."?exit_switches/i, 'the switches in the admission\'s one statement');
        return (reply.body as { policy: unknown }).policy;
    };
    try {
        assert.deepEqual(await policyOf(), { forbidden: [], released: [], key: null, app: null, host: null }, 'no switch set');
        await h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy) VALUES ('prj', 'LOCATION', 'on_request', 'on_request'),
            ('prj', 'EMAIL', 'forbidden', 'forbidden'), ('prj', 'ORGANIZATION', 'on_request', 'forbidden'), ('prj', 'PERSON', 'forbidden', 'on_request')`;
        assert.deepEqual(await policyOf(), { forbidden: ['PERSON', 'EMAIL'], released: ['PERSON', 'LOCATION'], key: null, app: null, host: null }, 'set');
    } finally {
        await h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = 'prj'`;
    }
});

test('@lesson the hosted MCP\'s search admission reads its host\'s levels of the clear in its one statement: no app registered, unverified; its apps\' level and approval, the narrowest of two -- one forbidding forbids, one not approved leaves it unverified --; the REST edge none, and another client\'s apps nothing', WAITS, async () => {
    const clientId = 'https://levels.suite.example/client.json';
    const bearer = await mcpToken('member', clientId);
    const policyOf = async () => {
        const reply = await admitSearch(bearer, ['default'], { audience: 'edge-mcp' });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        assert.equal(reply.statements.length, 1, 'the host\'s levels in the one statement, its summary kept');
        return (reply.body as { policy: unknown }).policy;
    };
    const app = async (appId: string, clear: string, approval: string, client = clientId) => {
        await h.scratch.sql`INSERT INTO core.apps (app_id, project_id, name, kind, mcp_client_id, clear_policy, clear_approval, created_by, idempotency_key_digest, request_fingerprint)
            VALUES (${appId}, 'prj', 'TEST host', 'mcp_client', ${client}, ${clear}, ${approval}, 'owner', ${sha256(`TEST op ${appId}`)}, ${sha256(`TEST request ${appId}`)})`;
    };
    await admitSearch(bearer, ['default'], { audience: 'edge-mcp' });
    try {
        assert.deepEqual(await policyOf(), { forbidden: [], released: [], key: null, app: null, host: 'unverified' }, 'no app registered');
        await app(`app_${'e1'.repeat(12)}`, 'on_request', 'approved', 'https://another.suite.example/client.json');
        assert.deepEqual(await policyOf(), { forbidden: [], released: [], key: null, app: null, host: 'unverified' }, 'another client\'s app approved');
        await app(`app_${'e2'.repeat(12)}`, 'on_request', 'approved');
        assert.deepEqual(await policyOf(), { forbidden: [], released: [], key: null, app: 'on_request', host: 'approved' }, 'its app approved');
        await app(`app_${'e3'.repeat(12)}`, 'forbidden', 'approved');
        assert.deepEqual(await policyOf(), { forbidden: [], released: [], key: null, app: 'forbidden', host: 'approved' }, 'two apps, one forbidding');
        await h.scratch.sql`UPDATE core.apps SET clear_policy = 'on_request', clear_approval = 'unverified' WHERE app_id = ${`app_${'e3'.repeat(12)}`}`;
        assert.deepEqual(await policyOf(), { forbidden: [], released: [], key: null, app: 'on_request', host: 'unverified' }, 'two apps, one not approved');
        await h.scratch.sql`UPDATE core.apps SET deleted_at = created_at, deleted_by = 'owner' WHERE app_id = ${`app_${'e3'.repeat(12)}`}`;
        assert.deepEqual(await policyOf(), { forbidden: [], released: [], key: null, app: 'on_request', host: 'approved' }, 'the one not approved removed');
        const { bearer: rest } = await child('member');
        const restReply = await admitSearch(rest, ['default']);
        assert.deepEqual((restReply.body as { policy: unknown }).policy, { forbidden: [], released: [], key: null, app: null, host: null }, 'the REST edge, no host');
    } finally {
        await h.scratch.sql`DELETE FROM core.apps WHERE project_id = 'prj' AND name = 'TEST host'`;
    }
});

test('@lesson a Space the subject may not read refuses the whole search at its admission, by its position and never its name: 403 not_a_member, one statement, no summary read and no ticket; a project absent 404 project_not_found; the readable Spaces alone the control', WAITS, async () => {
    const { bearer } = await child('member');
    const shut = await admitSearch(bearer, ['default', 'shut', 'second', 'ilvana_torsk']);
    assert.deepEqual([shut.status, (shut.body as { code: string }).code, (shut.body as { spacePositions?: number[] }).spacePositions], [403, 'not_a_member', [1, 3]], JSON.stringify(shut.body));
    assert.deepEqual(shut.outcome, { refusal: 'not_a_member' });
    const own = await admitSearch(bearer, ['shut']);
    assert.deepEqual([own.status, (own.body as { spacePositions?: number[] }).spacePositions, own.statements.length], [403, [0], 1], JSON.stringify(own.body));
    const owner = await admitSearch((await child('owner')).bearer, ['default', 'ilvana_torsk', 'shut']);
    assert.deepEqual([owner.status, (owner.body as { code: string }).code, (owner.body as { spacePositions?: number[] }).spacePositions], [404, 'space_not_found', [1]], JSON.stringify(owner.body));
    assert.equal(shut.statements.length, 1, 'the one statement, no summary read');
    assert.doesNotMatch(JSON.stringify(shut.body), /gbtk1/, 'no ticket');
    assert.doesNotMatch(JSON.stringify([shut.body, shut.outcome, own.body, owner.body]), /shut|ilvana_torsk/, 'no Space named');
    const absent = await admitSearch(bearer, ['default'], { projectId: 'prj-absent' });
    assert.deepEqual([absent.status, (absent.body as { code: string }).code, absent.statements.length], [404, 'project_not_found', 1]);
    assert.equal((await admitSearch(bearer, ['default', 'second'])).status, 200, 'the control');
});

test('@lesson a dead credential and a bound one at the search\'s admission: 401 unauthorized, and bound_credential_requires_request_proof by its own code, one statement and nothing past it read; a peer that is not the masker 401 before the body', WAITS, async () => {
    const { bearer, mother } = await child('member');
    const dead = await admitSearch(`gbe_TEST${'A'.repeat(39)}`, ['default']);
    assert.deepEqual([dead.status, (dead.body as { code: string }).code, dead.outcome, dead.statements.length], [401, 'unauthorized', { reason: 'no_live_session' }, 1]);
    const bound = await admitSearch(mother, ['default']);
    assert.deepEqual([bound.status, (bound.body as { code: string }).code, bound.statements.length], [401, 'bound_credential_requires_request_proof', 1]);
    const stranger = await admitSearch(bearer, ['default'], { service: SERVICE_IDENTITY.core });
    assert.deepEqual([stranger.status, stranger.outcome, stranger.statements], [401, { reason: 'no_service_identity' }, []]);
});

test('@lesson the edge\'s search refuses before its body a peer that is not the masker and a ticket that is no live search ticket of the core\'s -- none, an ingest\'s, one past its end --, and once its body is read a ticket of another project or other Spaces: 401 channel_refused, nothing searched; the honest ticket searches, one statement', WAITS, async () => {
    const { bearer } = await child('member');
    const admitted = await admitSearch(bearer, ['default']);
    assert.equal(admitted.status, 200, JSON.stringify(admitted.body));
    const ticket = String((admitted.body as { ticket: string }).ticket);
    const honest = await search(ticket);
    assert.deepEqual([honest.status, honest.body, honest.statements.length], [200, { data: [], partial: false }, 1], JSON.stringify(honest.body));
    assert.deepEqual(honest.outcome, { rows: 0, spaces: 1 });
    // An ingest's ticket of the same subject, project and Space, of the core's key: it admits a write, never a read.
    h.log.clear();
    const ingestAdmission = await h.request('POST', '/v1/edge/admission', {
        service: masker, body: { credentialDigest: sha256(bearer), audience: 'edge-rest', projectId: 'prj', spaceId: 'default', operation: 'ingest', idempotencyKeyDigest: sha256(randomUUID()) },
    });
    assert.equal(ingestAdmission.status, 200, JSON.stringify(ingestAdmission.body));
    const ingestTicket = String((ingestAdmission.body as { ticket: string }).ticket);
    const refusals: Array<[string, Awaited<ReturnType<typeof search>>, string]> = [
        ['no ticket', await search(undefined), 'no_ticket'],
        ['a peer that is not the masker', await search(ticket, {}, SERVICE_IDENTITY.core), 'no_service_identity'],
        ['an ingest\'s ticket', await search(ingestTicket), 'ticket_scope'],
        ['a ticket forged', await search(`${ticket.slice(0, -4)}${ticket.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`), 'ticket_forged'],
        ['another project', await search(ticket, { projectId: 'other' }), 'ticket_scope'],
        ['other Spaces, the subject\'s too', await search(ticket, { spaceIds: ['second'] }), 'ticket_scope'],
        ['more Spaces than admitted', await search(ticket, { spaceIds: ['default', 'second'] }), 'ticket_scope'],
    ];
    for (const [what, reply, reason] of refusals) {
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.outcome, reply.statements], [401, 'channel_refused', { reason }, []], `${what}: ${JSON.stringify(reply.body)}`);
    }
    h.clock.advance(300_000);
    const expired = await search(ticket);
    assert.deepEqual([expired.status, expired.outcome, expired.statements], [401, { reason: 'ticket_expired' }, []]);
});

// @lesson -- red with the composition's embedder handed no project (application.ts, queryEmbedding): a gateway in front of the vectors' model
// read no project on a question's call, and could tell neither whose configuration nor whose budget it was.
test('@lesson a search question\'s vector is asked for its project: its id and its incarnation, the pair a document\'s vectors carry', WAITS, async () => {
    const { bearer } = await child('member');
    const admitted = await admitSearch(bearer, ['default']);
    assert.equal(admitted.status, 200, JSON.stringify(admitted.body));
    const before = vectors.requests.length;
    const asked = await search(String((admitted.body as { ticket: string }).ticket));
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    const [{ incarnation }] = await h.scratch.sql<Array<{ incarnation: string }>>`SELECT incarnation_id AS incarnation FROM core.projects WHERE project_id = 'prj'`;
    assert.deepEqual(vectors.requests.slice(before).map((request) => request.project), [{ id: 'prj', incarnation }]);
});

// @lesson -- red with a quota answered as any call that did not answer (answers.ts, noVector): a search whose vectors' quota is spent says to
// ask again after five seconds, for as long as nobody pays, and not that somebody has to.
test('@lesson a question whose vectors\' quota is spent is 503 unavailable, its detail saying who renews it; a vector that merely did not come, the same with no detail', WAITS, async () => {
    const { bearer } = await child('member');
    const ticket = String(((await admitSearch(bearer, ['default'])).body as { ticket: string }).ticket);
    const seen = async (meet: EmbeddingOutcome) => {
        vectorsMeet = meet;
        const reply = await search(ticket);
        const body = reply.body as { code?: unknown; detail?: unknown; retryable?: unknown };
        return [reply.status, body.code, body.detail, body.retryable, reply.headers.get('retry-after'), reply.outcome];
    };
    try {
        for (const defer of [null, 30_000]) assert.deepEqual(await seen({ defer }), [503, 'unavailable', QUOTA_SPENT, true, String(RETRY_AFTER_SECONDS), { failure: 'no_vector', provider: { outcome: 'deferred', status: 429, code: 'insufficient_quota' } }], `a wait of ${defer}`);
        assert.deepEqual(await seen({ fail: '503' }), [503, 'unavailable', undefined, true, String(RETRY_AFTER_SECONDS), { failure: 'no_vector', provider: { outcome: 'retry', status: 503 } }], 'the control');
    } finally {
        vectorsMeet = { embed: true };
    }
});

// @lesson -- red with a gateway's 401 answered alike whatever the installation (http/application.ts, queryEmbedding): the first search of a project
// its gateway has not learned of yet is 503 model_provider_refused, which nobody asks again.
test('@lesson where the account port is on, a gateway\'s 401 on a question\'s vector is a project it has not learned of yet: 503 unavailable and its wait; with the port off it is the installation\'s own key, 503 model_provider_refused', WAITS, async () => {
    const seen = async () => {
        const { bearer } = await child('member');
        const reply = await search(String(((await admitSearch(bearer, ['default'])).body as { ticket: string }).ticket));
        return [reply.status, (reply.body as { code?: unknown }).code, reply.headers.get('retry-after'), reply.outcome];
    };
    const off = h;
    const service = await accountServiceDouble(() => ({ status: 201, body: { account: 'org_1' } }));
    vectorsMeet = { misconfigured: '401: the project is not known' };
    try {
        assert.deepEqual(await seen(), [503, 'model_provider_refused', null, { failure: 'ModelCallMisconfigured', provider: { outcome: 'configuration', status: 401, code: 'invalid_api_key' } }], 'the port off');
        h = await started(createAccountsClient({ service: service.service, callMs: 1_000 }));
        assert.deepEqual(await seen(), [503, 'unavailable', String(RETRY_AFTER_SECONDS), { failure: 'ProjectNotAdmitted' }], 'the port on');
        // @lesson -- red with that 401 answered alike whatever the project's standing: a search of a project suspended after its gate read it
        // was told to ask again, and before that was an internal error.
        for (const [status, detail] of [['suspended', undefined], ['inactive', undefined], ['read_only', PROJECT_READ_ONLY]] as const) {
            const { bearer } = await child('member');
            const { ticket } = (await admitSearch(bearer, ['default'])).body as { ticket: string };
            meanwhile = async () => h.scratch.sql`UPDATE core.projects SET status = ${status}`;
            const reply = await search(String(ticket));
            meanwhile = null;
            await h.scratch.sql`UPDATE core.projects SET status = 'active'`;
            const body = reply.body as { code?: unknown; detail?: unknown };
            assert.deepEqual([reply.status, body.code, body.detail, reply.outcome], [403, 'project_not_active', detail, { failure: 'ProjectNotAdmitted' }], status);
        }
    } finally {
        vectorsMeet = { embed: true };
        if (h !== off) await h.close();
        h = off;
        await service.close();
    }
});

// @lesson -- one embedder serves every request of its process: a question's text cut to what one input holds is said on a line of the
// request it is for, with its trace, never on a line of the process.
test('@lesson a question past what one input of the vectors holds is embedded cut, and said so on its request\'s line: the purpose query, the request\'s trace', WAITS, async () => {
    const { bearer } = await child('member');
    const admitted = await admitSearch(bearer, ['default']);
    assert.equal(admitted.status, 200, JSON.stringify(admitted.body));
    const before = h.lines.length;
    const question = `What did [PERSON_0123456789abcdef] sign? ${'Which depot, and which lease? '.repeat(300)}`;
    const asked = await search(String((admitted.body as { ticket: string }).ticket), { question });
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    const lines = h.lines.slice(before);
    const trace = (line: Record<string, unknown> | undefined) => line?.['logging.googleapis.com/trace'];
    const searched = lines.find((line) => line.message === 'http_answered');
    assert.equal(typeof trace(searched), 'string', 'the search\'s own line, its trace on it');
    assert.deepEqual(lines.filter((line) => line.message === 'embedding_truncated').map((line) => [trace(line), line.purpose]), [[trace(searched), 'query']]);
});

// @lesson -- red with the summary's read and the search's statement failing past the routes' mapping (edgeSearchRoutes.ts): each a 500
// whose line names the driver's error and no code, a failure a retry may meet no more never answered as one.
test('@lesson a statement of the edge\'s search that fails is answered by its code: the admission\'s summary and the search\'s statement each a 500 naming its failure and its code', WAITS, async () => {
    // A reader whose view nothing kept yet, so that the admission reads its summary.
    await rows(h).member('prj', 'default', 'reader-of-a-failure');
    const { bearer } = await child('reader-of-a-failure');
    const sql = h.scratch.sql;
    const { partition } = lexiconOfSpace(spaceKeyOf('prj', 'default'));
    await sql.unsafe('ALTER TABLE core.vocabulary_counts RENAME TO vocabulary_counts_away');
    let admitted;
    try {
        admitted = await admitSearch(bearer, ['default']);
    } finally {
        await sql.unsafe('ALTER TABLE core.vocabulary_counts_away RENAME TO vocabulary_counts');
    }
    assert.deepEqual([admitted.status, admitted.outcome], [500, { failure: 'VocabularySummaryFailure', code: '42P01' }]);
    const ticket = String(((await admitSearch(bearer, ['default'])).body as Record<string, unknown>).ticket);
    await sql.unsafe(`ALTER TABLE core."${partition}" RENAME TO "${partition}_away"`);
    let searched;
    try {
        searched = await search(ticket);
    } finally {
        await sql.unsafe(`ALTER TABLE core."${partition}_away" RENAME TO "${partition}"`);
    }
    assert.equal(searched.status, 500, JSON.stringify(searched.body));
    assert.equal((searched.outcome as { failure?: unknown } | undefined)?.failure, 'PassageSearchFailure', JSON.stringify(searched.outcome));
    assert.match(String((searched.outcome as { code?: unknown }).code), /^[0-9A-Z]{5}$/, 'its SQLSTATE');
    assert.equal((await search(ticket)).status, 200, 'the control: the index back, the search served');
});

// @lesson -- red with the admission's answer without the first Space's epoch (readGate.ts, decideSpaces): the masker has no epoch to bind an
// answer's continuation to, and a computation of the answer compares none.
test('@lesson the search\'s admission answers the first Space\'s current epoch, read in its one statement: what an answer\'s continuation binds, the epoch moved read again', WAITS, async () => {
    const { bearer } = await child('member');
    const before = await admitSearch(bearer, ['second', 'default']);
    assert.deepEqual([before.status, (before.body as { currentEpoch?: unknown }).currentEpoch], [200, 0], JSON.stringify(before.body));
    await h.scratch.sql`UPDATE core.clusters SET current_epoch = 3 WHERE project_id = 'prj' AND cluster_id = 'second'`;
    try {
        const moved = await admitSearch(bearer, ['second', 'default']);
        assert.deepEqual([moved.status, (moved.body as { currentEpoch?: unknown }).currentEpoch, moved.statements.length], [200, 3, 1], 'the first Space\'s, in the one statement');
        assert.equal(((await admitSearch(bearer, ['default', 'second'])).body as { currentEpoch?: unknown }).currentEpoch, 0, 'another first Space, its own');
    } finally {
        await h.scratch.sql`UPDATE core.clusters SET current_epoch = 0 WHERE project_id = 'prj' AND cluster_id = 'second'`;
    }
});

/** A document of the member's, published to the Space `default`, at its third stage. */
const PAGE = `doc_${'5'.repeat(32)}`;

/**
 * PAGE's one passage as a first stage writes it: the document's row moved to its version in the transaction that writes the passage, and
 * the passage's words in the Space's partition, which the search reads. The document's delete takes them all.
 */
async function pageWritten(text: string) {
    const { sql } = h.scratch;
    const publication = spacePublicationOf({ projectId: 'prj', clusterId: 'default', ownerId: 'member', memoryId: PAGE, sourceDigest: 'c'.repeat(64) });
    const spaceKey = spaceKeyOf('prj', 'default');
    await sql`INSERT INTO core.documents ${sql({
        project_id: 'prj', cluster_id: 'default', document_id: PAGE, owner_kind: 'subject', owner_id: 'member', source_doc: `pdf_${'5'.repeat(16)}`, received_version: 1,
    })}`;
    await sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document',
                     source_fingerprint = ${'d'.repeat(64)}, erasure_mark = ${[1, 3, 0]}, records_mark = 0, coverage = ${tx.json({})}, space_publication = ${tx.json(publication)},
                     records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                     brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })}
                 WHERE project_id = 'prj' AND document_id = ${PAGE}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: 'prj', document_id: PAGE, version: 1, ordinal: 1, page: 1, text, is_table: false,
            tags: [...new Set(text.match(/\[PERSON_[0-9a-f]{16}\]/gu) ?? [])], space_key: spaceKey })}`;
        await tx`INSERT INTO core.passage_lexicon ${tx({ space_key: spaceKey, project_id: 'prj', cluster_id: 'default', document_id: PAGE, ordinal: 1, owner_kind: 'subject',
            owner_id: 'member', space_publication: tx.json(publication), lexicon: lexicalText(text), source: 'document' })}`;
    });
}

// @lesson -- red with the edge's search answering rows alone (edgeSearchRoutes.ts): an answer asked through the edge comes back as rows; red
// with a direct answer the model says is the memory's served on no row the search found.
test('@lesson an answer asked at the edge\'s search: the rows, then the direct answer on them as the sealed search answers it, bound to the request, its line counting each completion and the model\'s requests the masker made; the memory\'s on no row found is none, the agent reading on, its step declined ending with no answer and what to do next; one taken on the row it rests on, the rows\' one statement and none more', WAITS, async () => {
    const { bearer } = await child('member');
    const admission = (await admitSearch(bearer, ['default'])).body as { ticket: string; registryGeneration: number };
    const ticket = String(admission.ticket);
    // The model asked twice by the masker for the direct answer, an answer of no JSON asked again; its answer the memory's on no row found.
    completing = (request) => (request.model.purpose === 'answer'
        ? stepOf({ kind: 'answer', text: 'TEST the lease of the depot.', rows: [1], from: 'memory', faults: NO_FAULTS }, 2) : new MaskerRefused('model_refused', 1));
    const before = completions.length;
    try {
        const answered = await search(ticket, { want: 'answer', continuation: CONTINUATION, carry: CARRY });
        assert.equal(answered.status, 200, JSON.stringify(answered.body));
        assert.deepEqual(answered.body, {
            data: [], partial: false,
            answer: {
                want: 'answer', text: NO_ANSWER_TEXTS.model_declined, stated: false, complete: false, partialReads: [], reasoned: true, steps: 1, restsOn: [], handles: [],
                noAnswer: { cause: 'model_declined', action: 'fix_request' },
            },
        });
        assert.deepEqual(answered.outcome, { rows: 0, spaces: 1, want: 'answer', modelCalls: 4, steps: 1, toolCalls: 0, handles: 0, maskerCalls: 2, declined: 'model_refused', prompt: PROMPT_DIGEST });
        const asked = completions.slice(before);
        assert.deepEqual(asked.map((c) => c.model.purpose), ['answer', 'reason'], 'the direct answer, then the agent\'s one step');
        const [completion] = asked;
        assert.deepEqual([completion!.model.purpose, completion!.model.project.id, completion!.catalog, completion!.workspace, completion!.space, completion!.request],
            ['answer', 'prj', null, 'prj', 'default', { continuation: CONTINUATION, question: 'What did [PERSON_0123456789abcdef] sign?' }], 'bound to the request: its continuation, its masked question');
        assert.deepEqual([completion!.roots, completion!.knownIdentities, completion!.vetoes, completion!.registryGeneration], [CARRY.roots, CARRY.knownIdentities, CARRY.vetoes, admission.registryGeneration],
            'what its maskings carry, the admission\'s generation');
        // The same request for rows: no completion, no answer member (the control).
        const rowsOnly = await search(ticket);
        assert.deepEqual([rowsOnly.status, rowsOnly.body, completions.length - before], [200, { data: [], partial: false }, 2]);
        // A page the search finds, the direct answer resting on its row 1: taken, read in the rows' one statement, which reads their source too.
        await pageWritten('TEST [PERSON_0123456789abcdef] signed the lease of the depot.');
        completing = (request) => (request.model.purpose === 'answer'
            ? stepOf({ kind: 'answer', text: 'TEST the lease of the depot.', rows: [1], from: 'memory', faults: NO_FAULTS }) : new MaskerUnavailable());
        const found = await search(ticket);
        const taken = await search(ticket, { want: 'answer', continuation: CONTINUATION, carry: CARRY });
        const { data, answer } = taken.body as { data?: unknown[]; answer?: { stated?: unknown; restsOn?: unknown } };
        assert.deepEqual([taken.status, data?.length, answer?.stated, answer?.restsOn], [200, 1, true, [{ documentId: PAGE, ordinal: 1 }]], JSON.stringify(taken.body));
        assert.deepEqual([found.statements.length, taken.statements.length, completions.length - before], [1, 1, 3],
            'the rows\' one statement, and the direct answer taken on its row none more, one completion');
    } finally {
        completing = null;
        await h.scratch.sql`DELETE FROM core.documents WHERE project_id = 'prj' AND document_id = ${PAGE}`;
    }
});

// @lesson -- red with a completion its model refused answered as the masker's failure, or as the request's end where the model declined
// (searchRoute.ts, answerFailure; direct.ts; agent.ts): a model a later call may reach is no 503, a model its operator fixes answers no
// action an agent can follow, a step the model declined fails the request, and none says what to do next.
test('@lesson a completion refused by its model\'s outcome answers the edge\'s search by that outcome: unavailable and deferred 503 and its wait, the second\'s text saying who renews the quota, misconfigured or stopped answer_unavailable and the rows alone, each named on its line and saying what to do next, in its action and its text; declined, the direct answer and the agent\'s step, the request answered with no answer, its cause and its next step, its line naming the refusal and counting each completion and the model\'s requests', WAITS, async () => {
    const { bearer } = await child('member');
    const ticket = String(((await admitSearch(bearer, ['default'])).body as { ticket: string }).ticket);
    const refusedBy = (refusal: ModelRefusal) => {
        completing = () => new MaskerRefused(refusal, 2);
        return search(ticket, { want: 'answer', continuation: CONTINUATION, carry: CARRY });
    };
    try {
        // Each says what to do next, the same text for an agent's JSON and a person's: ask again after the wait, or ask for the rows alone.
        const failures: ReadonlyArray<readonly [ModelRefusal, string, string | undefined, string, Readonly<Record<string, unknown>>]> = [
            ['model_unavailable', 'unavailable', ANSWER_MODEL_WAIT, 'retry', { refusal: 'model_unavailable' }], ['model_deferred', 'unavailable', QUOTA_SPENT, 'retry', { refusal: 'model_deferred' }],
            ['model_misconfigured', 'answer_unavailable', ANSWER_DOWN, 'ask_rows', { maskerRefusal: 'model_misconfigured' }],
            ['model_stopped', 'answer_unavailable', ANSWER_DOWN, 'ask_rows', { maskerRefusal: 'model_stopped' }],
        ];
        for (const [refusal, code, detail, action, outcome] of failures) {
            const reply = await refusedBy(refusal);
            const body = reply.body as { code?: unknown; detail?: unknown; action?: unknown };
            assert.deepEqual([reply.status, body.code, body.detail, body.action, reply.outcome], [503, code, detail, action, outcome], refusal);
        }
        assert.ok(ANSWER_DOWN.includes('"want": "rows"'), 'the text says the action: the rows alone');
        const before = completions.length;
        const declined = await refusedBy('model_refused');
        assert.equal(declined.status, 200, JSON.stringify(declined.body));
        assert.deepEqual((declined.body as { answer?: unknown }).answer, {
            want: 'answer', text: NO_ANSWER_TEXTS.model_declined, stated: false, complete: false, partialReads: [], reasoned: true, steps: 1, restsOn: [], handles: [],
            noAnswer: { cause: 'model_declined', action: 'fix_request' },
        });
        assert.deepEqual(declined.outcome, { rows: 0, spaces: 1, want: 'answer', modelCalls: 5, steps: 1, toolCalls: 0, handles: 0, maskerCalls: 2, declined: 'model_refused', prompt: PROMPT_DIGEST });
        assert.deepEqual(completions.slice(before).map((completion) => completion.model.purpose), ['answer', 'reason'], 'the direct answer, then the agent\'s one step');
    } finally {
        completing = null;
    }
});

// @lesson -- red with an agent's search asking the masker beside its step's completion (answer/tools.ts): every search the agent called takes
// a masker's call more, its words masked a second time.
test('@lesson a reason asked at the edge\'s search: one completion a step, each carrying the catalog; a step that calls a search takes the vector of the words its completion masked and no call of the masker\'s: its line counts each completion, each vector and each request of the model\'s', WAITS, async () => {
    const { bearer } = await child('member');
    const ticket = String(((await admitSearch(bearer, ['default'])).body as { ticket: string }).ticket);
    const before = completions.length;
    // A search, then an answer the model says is the memory's on no row, sent back once and given again: no answer, its cause named.
    completing = () => stepOf(completions.length - before === 1 ? { kind: 'call', tool: 'search', call: { query: 'TEST the lease of the depot' }, nameKeys: [] }
        : { kind: 'answer', text: 'TEST the lease of the depot.', rows: [], from: 'memory', faults: NO_FAULTS });
    try {
        const reasoned = await search(ticket, { want: 'reason', continuation: CONTINUATION, carry: CARRY });
        assert.equal(reasoned.status, 200, JSON.stringify(reasoned.body));
        assert.deepEqual(reasoned.outcome, { rows: 0, spaces: 1, want: 'reason', modelCalls: 5, steps: 3, toolCalls: 1, handles: 0, maskerCalls: 3, prompt: PROMPT_DIGEST },
            'three completions and no other masker\'s call; the question\'s vector and the search\'s, and a request of the model\'s a step');
        assert.deepEqual(completions.slice(before).map((completion) => [completion.model.purpose, completion.catalog === null]), Array(3).fill(['reason', false]));
    } finally {
        completing = null;
    }
});

// @lesson -- red with the body's keys left out of the search (edgeSearchRoutes.ts): a partial name asked at the edge reaches no class
// by the keys the masker read of it, where the core's route and the agent's search reach it.
test('@lesson the edge\'s search hands the masked question\'s keys to its one statement, beside its tags, at its admission\'s generation', WAITS, async () => {
    const { bearer } = await child('member');
    const [key, id] = [`nk1_${'7'.repeat(64)}`, randomBytes(8).toString('hex')];
    await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        VALUES ('prj', ${id}, 'name', 'PERSON', ${id + randomBytes(24).toString('hex')}) ON CONFLICT DO NOTHING`;
    const [next] = await h.scratch.sql<Array<{ g: number }>>`SELECT (COALESCE(max(generation), 0) + 1)::int AS g FROM core.identity_generations WHERE project_id = 'prj'`;
    await h.database.db.transaction((tx) => publishGeneration(tx, 'prj', [], undefined, { at: next!.g, keys: [{ key, entity: id }] }));
    const admission = (await admitSearch(bearer, ['default'])).body as { ticket: string };
    const reply = await search(admission.ticket, { nameKeys: [key] });
    const read = h.log.logged().filter(({ statement }) => /bm25/u.test(statement));
    assert.deepEqual([reply.status, read.length, read.every(({ statement, detail }) => /identity_names/u.test(statement) && detail.includes(key))], [200, 1, true]);
});

// @lesson -- red with a search step's keys left out of the agent's search (answer/agent.ts, answer/tools.ts): a partial name the agent's
// masking tags reaches no class by its key, where the question's reaches it.
test('@lesson an agent\'s search at the edge hands the keys its step carries to its one statement, at its admission\'s generation; the question\'s search none of them', WAITS, async () => {
    const { bearer } = await child('member');
    const [key, id] = [`nk1_${'8'.repeat(64)}`, randomBytes(8).toString('hex')];
    await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        VALUES ('prj', ${id}, 'name', 'PERSON', ${id + randomBytes(24).toString('hex')}) ON CONFLICT DO NOTHING`;
    const [next] = await h.scratch.sql<Array<{ g: number }>>`SELECT (COALESCE(max(generation), 0) + 1)::int AS g FROM core.identity_generations WHERE project_id = 'prj'`;
    await h.database.db.transaction((tx) => publishGeneration(tx, 'prj', [], undefined, { at: next!.g, keys: [{ key, entity: id }] }));
    const ticket = String(((await admitSearch(bearer, ['default'])).body as { ticket: string }).ticket);
    const before = completions.length;
    completing = () => stepOf(completions.length - before === 1 ? { kind: 'call', tool: 'search', call: { query: 'TEST the lease of [PERSON_0123456789abcdef]' }, nameKeys: [key] }
        : { kind: 'answer', text: 'TEST the lease of the depot.', rows: [], from: 'unknown', faults: NO_FAULTS });
    try {
        const reasoned = await search(ticket, { want: 'reason', continuation: CONTINUATION, carry: CARRY });
        assert.equal(reasoned.status, 200, JSON.stringify(reasoned.body));
        const read = h.log.logged().filter(({ statement }) => /bm25/u.test(statement));
        assert.deepEqual(read.map(({ statement, detail }) => [/identity_names/u.test(statement), detail.includes(key)]), [[true, false], [true, true]],
            'the question\'s search, expanding its tag, then the agent\'s, expanding its step\'s key too');
    } finally {
        completing = null;
    }
});

// @lesson -- red with the edge's search admitted under no masking profile, or its answer masked under another than its admission read
// (edgeSearchRoutes.ts: the answer's profile, the ticket's pf, the completions'): the masker's question and answer at the edge masking every
// category whatever the project's administrators switched off; red with a ticket of no profile admitted.
test('@lesson the edge\'s search carries the project\'s masking profile its admission read: its answer and its ticket name it, and its answer\'s completions run under it', async () => {
    const { bearer } = await child('member');
    await h.scratch.sql`UPDATE core.projects SET masking_off = ARRAY['city', 'person']::text[], masking_version = 4 WHERE project_id = 'prj'`;
    try {
        const profile = { version: 4, off: ['person', 'city'] };
        const admission = (await admitSearch(bearer, ['default'])).body as { ticket: string; profile: unknown };
        assert.deepEqual([admission.profile, claimsOf(admission.ticket).pf], [profile, profile], 'the admission\'s profile, its ticket\'s');
        completing = answering;
        try {
            assert.equal((await search(admission.ticket, { want: 'answer', continuation: CONTINUATION, carry: CARRY })).status, 200);
            assert.deepEqual(completions.at(-1)?.profile, profile, 'its completions: the admission\'s');
        } finally {
            completing = null;
        }
        const { pf: _, ...none } = claimsOf(admission.ticket);
        for (const claims of [none, { ...none, pf: { version: -1, off: [] } }, { ...none, pf: { version: 4, off: ['card'] } }, { ...none, pf: 'person' }]) {
            const reply = await search(mintTicket(h.ticketKey, claims as never));
            assert.deepEqual([reply.status, reply.outcome, reply.statements], [401, { reason: 'ticket_forged' }, []], JSON.stringify(claims));
        }
    } finally {
        await h.scratch.sql`UPDATE core.projects SET masking_off = '{}', masking_version = 0 WHERE project_id = 'prj'`;
    }
});

// @lesson -- red with the edge's search expanding by no generation (edgeSearchRoutes.ts, a generation of 0), with its rows or its answer
// read at another generation than the one its admission read and its ticket names, and with a search's ticket of no generation admitted.
test('@lesson the edge\'s search fixes its view at its admission: its ticket names the generation the admission read, and its rows and its answer each expand the question\'s identity by it in their one statement, whatever is published after; a ticket of no generation is forged', WAITS, async () => {
    const { bearer } = await child('member');
    const [asked, linked, later] = ['0123456789abcdef', randomBytes(8).toString('hex'), randomBytes(8).toString('hex')];
    for (const id of [asked, linked, later]) {
        await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            VALUES ('prj', ${id}, 'name', 'PERSON', ${id + randomBytes(24).toString('hex')}) ON CONFLICT DO NOTHING`;
    }
    const publish = (links: readonly IdentityLink[]) => h.database.db.transaction((tx) => publishGeneration(tx, 'prj', links));
    const admitted = await publish([{ id: linked, root: asked }]);
    const admission = (await admitSearch(bearer, ['default'])).body as { ticket: string; registryGeneration: number };
    assert.deepEqual([admission.registryGeneration, claimsOf(admission.ticket).rg], [admitted, admitted], 'the admission\'s generation, its ticket\'s');
    const newest = await publish([{ id: later, root: asked }]);
    // The generation each search statement since the log's last clear expands by: the int8 its expansion binds; null where it expands none.
    const expandedAt = () => h.log.logged().filter(({ statement }) => /bm25/u.test(statement)).map(({ statement, detail }) => {
        const at = /\$(\d+)::pg_catalog\.int8/u.exec(statement)?.[1];
        return at === undefined ? null : Number(new RegExp(`\\$${at} = '(\\d+)'`, 'u').exec(detail)?.[1]);
    });
    assert.equal((await search(admission.ticket)).status, 200);
    assert.deepEqual(expandedAt(), [admitted], `rows: the admission's, never the newest, ${newest}`);
    completing = answering;
    try {
        assert.equal((await search(admission.ticket, { want: 'answer', continuation: CONTINUATION, carry: CARRY })).status, 200);
        assert.deepEqual(expandedAt(), [admitted], 'an answer: the admission\'s');
        assert.equal(completions.at(-1)?.registryGeneration, admitted, 'its completions: the admission\'s');
    } finally {
        completing = null;
    }
    // The ticket's claims minted again under the core's key, with no generation or one of no count's form: refused before the body.
    const { rg: _, ...none } = claimsOf(admission.ticket);
    for (const claims of [none, { ...none, rg: -1 }, { ...none, rg: 1.5 }, { ...none, rg: String(admitted) }]) {
        const reply = await search(mintTicket(h.ticketKey, claims as never));
        assert.deepEqual([reply.status, reply.outcome, reply.statements], [401, { reason: 'ticket_forged' }, []], JSON.stringify(claims));
    }
});

// @lesson -- red with the clear's families read without their minimum (packages/masker-wire/src/edge.ts, isFamilyList): a request in
// clear of no family searches.
test('@lesson the edge\'s search reads what it wants with what that needs: an answer without its continuation or its carry, rows with either, a want of none of the three, a carry past its bounds, the clear asked of no family or of one twice, each 400 invalid_request before any statement; the honest bodies the control', WAITS, async () => {
    const { bearer } = await child('member');
    const ticket = String(((await admitSearch(bearer, ['default'])).body as { ticket: string }).ticket);
    const roots = Array.from({ length: CARRIED_ROOTS_MOST + 1 }, () => CARRY.roots[0]);
    const known = Array.from({ length: KNOWN_IDENTITIES_BOUND + 1 }, (_, at) => ({ id: at.toString(16).padStart(16, '0'), type: 'PERSON' }));
    const pairs = Array.from({ length: VETOES_CARRIED_MOST + 1 }, (_, at) => [at.toString(16).padStart(16, '0'), 'f'.repeat(16)]);
    const refused: Array<[string, Readonly<Record<string, unknown>>]> = [
        ['an answer without its continuation', { want: 'answer', carry: CARRY }],
        ['a reason without its carry', { want: 'reason', continuation: CONTINUATION }],
        ['rows with a continuation', { continuation: CONTINUATION }],
        ['rows with a carry', { carry: CARRY }],
        ['rows with a mark', { marks: 1 }],
        ['a mark past its most names', { want: 'answer', continuation: CONTINUATION, carry: CARRY, marks: 9 }],
        ['a want of none of the three', { want: 'all', continuation: CONTINUATION, carry: CARRY }],
        ['a continuation of another form', { want: 'answer', continuation: 'not a continuation', carry: CARRY }],
        ['a known name of no name\'s type', { want: 'answer', continuation: CONTINUATION, carry: { ...CARRY, knownIdentities: [{ id: '0123456789abcdef', type: 'EMAIL' }] } }],
        ['roots past their bound', { want: 'answer', continuation: CONTINUATION, carry: { ...CARRY, roots } }],
        ['known names past their bound', { want: 'answer', continuation: CONTINUATION, carry: { ...CARRY, knownIdentities: known } }],
        ['vetoes past their bound', { want: 'answer', continuation: CONTINUATION, carry: { ...CARRY, vetoes: { pairs, past: false } } }],
        ['a veto its larger id first', { want: 'answer', continuation: CONTINUATION, carry: { ...CARRY, vetoes: { pairs: [['f'.repeat(16), '0'.repeat(16)]], past: false } } }],
        ['the clear asked of no family', { clear: [] }],
        ['the clear asked of a family twice', { clear: ['PERSON', 'PERSON'] }],
    ];
    for (const [what, body] of refused) {
        const reply = await search(ticket, body);
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.statements], [400, 'invalid_request', []], `${what}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    }
    const atTheBound = { want: 'answer', continuation: CONTINUATION, carry: { ...CARRY, roots: roots.slice(1), knownIdentities: known.slice(1), vetoes: { pairs: pairs.slice(1), past: false } } };
    completing = answering;
    try {
        assert.equal((await search(ticket, { want: 'reason', continuation: CONTINUATION, carry: CARRY })).status, 200, 'the control: a reason with what it needs');
        assert.equal((await search(ticket, atTheBound)).status, 200, 'the control: a carry at its bounds');
        assert.equal((await search(ticket, { clear: ['PERSON', 'AMOUNT'] })).status, 200, 'the control: rows in clear of two families in their order');
    } finally {
        completing = null;
    }
});

test('@lesson the edge\'s search\'s budget of structure is twice its largest valid body\'s, counted off that body: 50 Spaces, every field, its writers and source, its names\' keys, an answer\'s carry at its bounds, its vetoes too; its anchors are the masked question\'s names, each once, in order', () => {
    const body = {
        projectId: 'p', spaceIds: Array.from({ length: 50 }, (_, at) => `s${at}`), question: 'q', limit: 10, fields: Array.from({ length: SEARCH_MOST_FIELDS }, (_, at) => `f${at}`),
        nameKeys: Array.from({ length: NAME_KEYS_MOST }, (_, at) => `nk1_${at.toString(16).padStart(64, '0')}`),
        writers: Array.from({ length: WRITERS_MOST }, (_, at) => `w${at}`), source: 'said', want: 'answer', continuation: CONTINUATION,
        carry: {
            roots: Array.from({ length: CARRIED_ROOTS_MOST }, () => CARRY.roots[0]),
            knownIdentities: Array.from({ length: KNOWN_IDENTITIES_BOUND }, () => ({ id: '0123456789abcdef', type: 'ORGANIZATION' })),
            vetoes: { pairs: Array.from({ length: VETOES_CARRIED_MOST }, () => ['0123456789abcdee', '0123456789abcdef']), past: false },
        },
    };
    assert.deepEqual(countStructure(new TextEncoder().encode(JSON.stringify(body))).count, EDGE_SEARCH_LARGEST_STRUCTURE);
    const routes = createEdgeSearchRoutes({
        database: { forRequest: () => { throw new Error('TEST: no statement'); } }, ticketKey: {} as never, embed: async () => null, embeddingModel: 'TEST', vocabulary: { of: async () => { throw new Error('TEST'); } },
        masker: {
            completion: async () => { throw new Error('TEST'); }, compute: async () => { throw new Error('TEST'); }, releaseAdmit: async () => { throw new Error('TEST'); },
            release: async () => { throw new Error('TEST'); },
        },
    });
    assert.deepEqual(routes.internalEdgeSearch.bodyStructure, twice(EDGE_SEARCH_LARGEST_STRUCTURE));
    assert.equal(routes.internalEdgeSearch.extendedDeadlineMs, ANSWER_REQUEST_MS, 'an answer\'s deadline, the sealed search\'s');
    assert.deepEqual(anchorsOf('Did [PERSON_0123456789abcdef] pay [ORGANIZATION_0123456789abcdee] [AMOUNT_0123456789abcdef_1] as [PERSON_0123456789abcdef] said?'),
        ['[PERSON_0123456789abcdef]', '[ORGANIZATION_0123456789abcdee]']);
});
