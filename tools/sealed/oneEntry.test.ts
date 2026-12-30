// The one entry of the sealed reads (services/core/src/http/sealedRead.ts) on the real path, each lesson on the search and on an opened tool:
// what it refuses before any statement, what it refuses from its first, and what it hands the masker, each beside the honest request of the
// same world. A condition of the entry taken out is red here by its own lesson, for both. Every name here is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateClientKey, generateReplyKey, importClientKey, openReply, sealEnvelope, type EnvelopeRequest, type KeyHeld } from '../../packages/client/src/index.ts';
import { toolOperationId, type QuestionMaskRequest, type ToolMaskRequest, familyExits } from '../../packages/masker-wire/src/index.ts';
import { ENVELOPE_SKEW_SECONDS, KEY_OVERLAP_SECONDS } from '../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { PROJECT_READ_ONLY } from '../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { vectorOf } from '../../services/core/src/embedding/testing/transport.ts';
import { CREDENTIAL_LIMITS } from '../../services/core/src/http/credentialLimits.ts';
import { AFTER_THE_MASKER_MS, SEALED_READ_BODY_LIMIT_BYTES, createSealedRead, type SealedCall } from '../../services/core/src/http/sealedRead.ts';
import { REQUEST_DEADLINE_MS, type RouteRequest } from '../../services/core/src/http/server.ts';
import { CONFIGURED_ORIGINS, ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { apiKeyWorld } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { EMBEDDING_DIMENSIONS } from '../../services/core/src/schema/columns.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SEARCH_TARGET, SPACE, SUBJECT, sealedWorld, toolTarget, type SealedAnswer, type SealedWorld } from './testing/world.ts';

/** What a reply asked in clear says where no level forbids a family: each family on request, masked until the clear is rendered. */
const OPEN_FAMILIES = familyExits({ forbidden: [], key: null, app: null, host: null });
/** What a reply asked in clear says where no level forbids a family: the search's rows rendered and sealed for their reader, a tool's masked all the same. */
const CLEAR_ASKED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'masked', degradedReason: 'MODE_UNSUPPORTED', families: OPEN_FAMILIES });
const CLEAR_RENDERED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: OPEN_FAMILIES });

const WAITS = { timeout: 120_000 };
const NAME = 'Ilvana Torsk';
const ner = () => nerDouble({ names: [{ surface: NAME, category: 'person' }] });
/** Another project, and Spaces of the lessons' own beside the world's: a second, one shut to the reader, one gone, one no row holds. */
const OTHER_PROJECT = projectIdOf('other');
const [TWO, SHUT, GONE, ABSENT] = [spaceIdOf('two'), spaceIdOf('shut'), spaceIdOf('gone'), spaceIdOf('absent')];

type Session = { readonly bearer: string; readonly key: KeyHeld };
type Seal = Partial<EnvelopeRequest>;

/** A route of the entry's: its operation, its path, the payload of an honest call, and the masker's calls it makes. */
type Route = {
    readonly operation: 'search' | 'record_search'; readonly operationId: SealedCall; readonly target: string;
    readonly payload: (spaces: readonly string[]) => unknown; readonly called: (world: SealedWorld) => number;
};
const ROUTES: readonly Route[] = [
    { operation: 'search', operationId: 'search', target: SEARCH_TARGET, payload: (spaces) => ({ question: `What did ${NAME} sign?`, spaces }), called: (world) => world.calls.question },
    { operation: 'record_search', operationId: toolOperationId('record_search'), target: toolTarget('record_search'), payload: (spaces) => ({ spaces, query: `What did ${NAME} sign?` }), called: (world) => world.calls.tool },
];

/** A lesson, once a route, each in a world of its own. */
const lesson = (what: string, body: (route: Route, t: TestContext) => Promise<void>) => {
    for (const route of ROUTES) test(`@lesson ${route.operation}: ${what}`, WAITS, (t) => body(route, t));
};

type Sent = {
    readonly seal?: Seal; readonly key?: KeyHeld; readonly proof?: string; readonly sealer?: string; readonly endUser?: string; readonly target?: string; readonly spaces?: readonly string[];
    /** A text the envelope's header names as its own Space, written by hand: the package seals none but an id the server minted. */
    readonly ownByHand?: string;
};

/** The envelope, the Space its header names rewritten as a client that seals by hand may write it: the core reads that header first. */
const headedBy = (envelope: string, space: string) => {
    const [head, ...rest] = envelope.split('.');
    const header = JSON.parse(Buffer.from(head!, 'base64url').toString('utf8')) as Record<string, unknown>;
    return [Buffer.from(JSON.stringify({ ...header, sp: [space] }), 'utf8').toString('base64url'), ...rest].join('.');
};

/** A call of the route, sealed and signed as its honest client does but for what `over` changes; its answer, the statements it sent and whether the masker was asked. */
async function sent(world: SealedWorld, route: Route, by: Session, over: Sent = {}) {
    const spaces = over.spaces ?? [SPACE];
    const replyKey = await generateReplyKey();
    const sealed = await world.seal(over.sealer ?? by.bearer, route.payload(spaces), {
        operation: route.operation, idempotencyKey: undefined, replyKey: replyKey.publicJwk, spaces: [spaces[0]!], ...over.seal,
    });
    const envelope = over.ownByHand === undefined ? sealed : headedBy(sealed, over.ownByHand);
    const proof = over.proof ?? await envelopeProof(over.key ?? by.key, envelope, { origin: ORIGIN, target: over.target ?? route.target, ...(over.endUser === undefined ? {} : { endUser: over.endUser }) });
    world.h.log.clear();
    const before = route.called(world);
    const answer = await world.post({
        bearer: by.bearer, envelope, proof, target: route.target, idempotencyKey: null, ...(over.endUser === undefined ? {} : { endUser: over.endUser }),
    });
    return { answer, statements: world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)), masked: route.called(world) - before, replyKey, proof };
}

/** The refusal as its status, its code, its outcome's reason, its statements and the masker's calls. */
const refusal = ({ answer, statements, masked }: { readonly answer: SealedAnswer; readonly statements: readonly string[]; readonly masked: number }) => {
    const outcome = answer.outcome as { readonly refusal?: string; readonly reason?: string } | undefined;
    return [answer.status, answer.body.code, outcome?.refusal ?? outcome?.reason, statements.length, masked];
};

const positionsOf = (answer: SealedAnswer) => (answer.body as { readonly spacePositions?: readonly number[] }).spacePositions;

const detailOf = (answer: SealedAnswer) => (answer.body as { readonly detail?: string }).detail;

const honest = async (world: SealedWorld, route: Route, by: Session, over: Sent = {}) => {
    const { answer, masked } = await sent(world, route, by, over);
    assert.deepEqual([answer.status, masked], [200, 1], `the control, the honest request: ${JSON.stringify(answer.body)}`);
};

const worldOf = (t: TestContext, options: Parameters<typeof sealedWorld>[1] = {}) => sealedWorld(t, { ner: ner(), ...options });

lesson('no bearer, and an edge\'s credential, are refused from the headers, and so is a request with no proof, its body never read', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const unread = async (headers: Record<string, string>) => {
        world.h.log.clear();
        // A body past the route's bound: read, it would be 413 body_too_large.
        const answer = await world.post({ bearer: null, envelope: 'x'.repeat(SEALED_READ_BODY_LIMIT_BYTES + 1), proof: null, target: route.target, idempotencyKey: null, headers });
        return [answer.status, answer.body.code, (answer.outcome as { reason?: string }).reason, world.h.log.statements().length];
    };
    assert.deepEqual(await unread({ 'gb-envelope-proof': 'x' }), [401, 'unauthorized', 'no_bearer', 0]);
    assert.deepEqual(await unread({ 'gb-envelope-proof': 'x', authorization: 'Bearer gbs_short' }), [401, 'unauthorized', 'malformed_bearer', 0]);
    assert.deepEqual(await unread({ 'gb-envelope-proof': 'x', authorization: `Bearer gbe_${'A'.repeat(43)}` }), [401, 'unbound_credential_edge_only', 'edge_credential', 0]);
    assert.deepEqual(await unread({ authorization: `Bearer ${session.bearer}` }), [401, 'client_proof_missing', 'client_proof_missing', 0]);
    const large = await world.post({ bearer: session.bearer, envelope: 'x'.repeat(SEALED_READ_BODY_LIMIT_BYTES + 1), proof: 'x', target: route.target, idempotencyKey: null });
    assert.deepEqual([large.status, large.body.code], [413, 'body_too_large'], 'the control: the body of a request with a bearer and a proof is read');
    await honest(world, route, session);
});

lesson('a bearer the session\'s reader proves nothing of is 401 before any statement', async (route) => {
    const origins = CONFIGURED_ORIGINS;
    const key = await generateClientKey();
    const replyKey = await generateReplyKey();
    const reached = () => { throw new Error('TEST: no statement'); };
    const ingress = await generateReplyKey();
    const entry = createSealedRead({ database: { forRequest: reached }, reader: { prove: () => null }, vocabulary: { of: reached }, origins, ingress: new Set([ingress.thumbprint]) },
        { operation: route.operation, operationId: route.operationId, masks: true, catalog: false, callsNoModel: false });
    const bearer = `gbs_${'A'.repeat(43)}`;
    const envelope = await sealEnvelope({
        ingressKey: { kid: ingress.thumbprint, jwk: ingress.publicJwk }, workspace: PROJECT, spaces: [SPACE], bearer, operation: route.operation, consent: { mode: 'masked' },
        replyKey: replyKey.publicJwk, iat: 1, payload: '{}',
    });
    const proof = await envelopeProof(key, envelope, { origin: ORIGIN, target: route.target });
    const entered = await entry.enter({
        target: route.target, headers: { authorization: `Bearer ${bearer}`, 'gb-envelope-proof': proof }, params: { projectId: PROJECT }, bytes: new TextEncoder().encode(envelope),
        signal: new AbortController().signal, timeLeft: () => REQUEST_DEADLINE_MS,
    } as unknown as RouteRequest);
    assert.ok(!entered.ok);
    assert.deepEqual([entered.answer.status, entered.answer.outcome], [401, { reason: 'malformed_bearer' }]);
});

/** What a client writes as an end user that no server minted: each refused by the header's name before any statement, its value nowhere. */
const NOT_MINTED = [['a name', 'tessa.coppervale'], ['an amount', '1250000'], ['an e-mail', 'tessa.coppervale@example.com'],
    ['a name padded to 43 characters', `tessacoppervale${'0'.repeat(28)}`], ['an id of no minted form', 'TEST-user-42']] as const;

lesson('an end user is a key\'s alone and the id the server minted, each held before any statement; a key\'s honest end user reads in her own namespace, one other than the app\'s', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const minted = await world.endUser();
    const ofASession = await sent(world, route, session, { endUser: minted });
    assert.deepEqual(refusal(ofASession), [400, 'invalid_request', 'end_user_of_a_key', 0, 0]);
    const agent = await world.issueKey({ operations: ['search'] });
    for (const [what, value] of [['words', 'an end user'], ...NOT_MINTED] as const) {
        const malformed = await sent(world, route, agent, { endUser: value });
        assert.deepEqual(refusal(malformed), [400, 'invalid_request', 'malformed_end_user', 0, 0], what);
        assert.deepEqual((malformed.answer.body as { readonly issues?: unknown }).issues, [{ in: 'header', name: 'gb-end-user', code: 'malformed_end_user' }], `${what}: named by its header`);
        assert.ok(!JSON.stringify([malformed.answer.body, malformed.answer.outcome, world.h.lines]).includes(value), `${what}: its value in no problem and on no line`);
    }
    const named = await sent(world, route, agent, { endUser: minted });
    assert.equal(named.answer.status, 200, JSON.stringify(named.answer.body));
    assert.ok(world.h.log.details()[0]?.includes(`'${minted}'`), 'the first statement finds her row');
    assert.ok(world.h.log.details().at(-1)?.includes(`/${minted}`), 'and the last, the route\'s own read, is in her namespace');
    await honest(world, route, agent);
    assert.ok(!world.h.log.details().some((detail) => detail.includes(minted)), 'and in its app\'s with none named');
    await honest(world, route, session);
    assert.ok(world.h.log.details().at(-1)?.includes(`'${SUBJECT}'`), 'a session reads as its subject');
});

lesson('an end user of the minted form that no row of the key\'s app holds -- never minted, or another app\'s -- is refused by the first statement, and no namespace of hers is read', async (route, t) => {
    const world = await worldOf(t);
    const agent = await world.issueKey({ operations: ['search'] });
    const another = await world.endUser(await world.newApp());
    for (const [what, endUser] of [['never minted', `eu_${'0d'.repeat(12)}`], ['another app\'s', another]] as const) {
        const refused = await sent(world, route, agent, { endUser });
        assert.deepEqual(refusal(refused), [404, 'end_user_not_found', 'end_user_not_found', 1, 0], what);
        assert.ok(!world.h.log.details().some((detail) => detail.includes(`/${endUser}`)), `${what}: no statement reads her namespace`);
    }
    await honest(world, route, agent, { endUser: await world.endUser() });
});

lesson('the envelope\'s proof is held to the request before any statement: of no form, for another path, or of another end user', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const agent = await world.issueKey({ operations: ['search'] });
    assert.deepEqual(refusal(await sent(world, route, session, { proof: 'x.y.z' })), [401, 'client_proof_invalid', 'client_proof_invalid', 0, 0]);
    assert.deepEqual(refusal(await sent(world, route, session, { target: `${route.target}/other` })), [401, 'client_proof_stale', 'client_proof_stale', 0, 0]);
    const envelope = await world.seal(agent.bearer, route.payload([SPACE]), { operation: route.operation, idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk });
    const [signed, other] = [await world.endUser(), await world.endUser()];
    const proof = await envelopeProof(agent.key, envelope, { origin: ORIGIN, target: route.target, endUser: signed });
    world.h.log.clear();
    const answer = await world.post({ bearer: agent.bearer, envelope, proof, target: route.target, idempotencyKey: null, endUser: other });
    assert.deepEqual([answer.status, answer.body.code, world.h.log.statements().length], [400, 'end_user_mismatch', 0]);
    await honest(world, route, agent, { endUser: signed });
});

lesson('the reply key is read before the envelope and any statement: none, one that is no public P-256 key, and the proof\'s own', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const none = await sent(world, route, session, { seal: { replyKey: undefined } });
    assert.deepEqual(refusal(none), [400, 'reply_key_required', 'reply_key_required', 0, 0]);
    const odd = await sent(world, route, session, { seal: { replyKey: { kty: 'EC', crv: 'P-256', x: 'AA', y: 'AA' } } });
    assert.deepEqual(refusal(odd), [400, 'reply_key_invalid', 'reply_key_invalid', 0, 0]);
    const own = await sent(world, route, session, { seal: { replyKey: session.key.publicJwk } });
    assert.deepEqual(refusal(own), [400, 'reply_key_invalid', 'reply_key_invalid', 0, 0], 'the key the proof names');
    await honest(world, route, session);
});

lesson('a body that is no envelope, and one whose header names another project, two Spaces or another operation, is refused before any statement', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const proof = await envelopeProof(session.key, 'no envelope', { origin: ORIGIN, target: route.target });
    world.h.log.clear();
    const none = await world.post({ bearer: session.bearer, envelope: 'no envelope', proof, target: route.target, idempotencyKey: null });
    assert.deepEqual([none.status, none.body.code, none.outcome, world.h.log.statements().length], [400, 'envelope_invalid', { refusal: 'envelope_malformed' }, 0]);
    const headers: ReadonlyArray<readonly [string, Seal]> = [
        ['another project', { workspace: OTHER_PROJECT }], ['two Spaces', { spaces: [SPACE, TWO] }], ['another operation', { operation: 'entity' }],
    ];
    for (const [what, seal] of headers) {
        assert.deepEqual(refusal(await sent(world, route, session, { seal })), [400, 'envelope_header_mismatch', 'envelope_header_mismatch', 0, 0], what);
    }
    const other = await world.signIn();
    assert.deepEqual(refusal(await sent(world, route, session, { sealer: other.bearer })), [400, 'session_mismatch', 'session_mismatch', 0, 0], 'sealed for another credential');
    await honest(world, route, session);
});

lesson('an envelope sealed to an ingress key the core serves no certificate of is ingress_key_rotated before any statement, the masker not asked; the served one\'s, the control', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const stranger = await generateReplyKey();
    const unserved = await sent(world, route, session, { seal: { ingressKey: { kid: stranger.thumbprint, jwk: stranger.publicJwk } } });
    assert.deepEqual(refusal(unserved), [400, 'ingress_key_rotated', 'ingress_key_unknown', 0, 0]);
    await honest(world, route, session);
});

lesson('a key that does not hold, and one whose proof another key signed, is 401 at the first statement, the masker not asked', async (route, t) => {
    const world = await worldOf(t);
    const agent = await world.issueKey({ operations: ['search'] });
    const thief = await generateClientKey();
    const revoked = await world.issueKey({ operations: ['search'] });
    await apiKeyWorld(world.h.scratch).revoke(revoked.written.keyId, new Date(world.h.clock.now()));
    assert.deepEqual(refusal(await sent(world, route, revoked)), [401, 'unauthorized', 'no_live_key', 1, 0]);
    assert.deepEqual(refusal(await sent(world, route, agent, { key: thief })), [401, 'unauthorized', 'client_proof_invalid', 1, 0]);
    assert.deepEqual(refusal(await sent(world, route, agent, { key: { ...thief, thumbprint: agent.key.thumbprint } })), [401, 'unauthorized', 'client_proof_invalid', 1, 0], 'the key\'s kid, signed by another');
    await honest(world, route, agent);
});

lesson('a session that is not live, one of no client\'s key, one whose proof another key signed and an administrator\'s are refused at the first statement, the masker not asked', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const thief = await generateClientKey();
    const nobody = { bearer: `gbs_${'A'.repeat(43)}`, key: session.key };
    assert.deepEqual(refusal(await sent(world, route, nobody)), [401, 'unauthorized', 'no_live_session', 1, 0]);
    const unbound = { bearer: `gbs_${'B'.repeat(43)}`, key: session.key };
    const sql = world.h.scratch.sql;
    await sql`INSERT INTO core.authentication_sessions (subject, token_hash, created_at, expires_at, profile, session_use, audience, parent_session_id)
        SELECT subject, ${bearerSecretHash(unbound.bearer)}, created_at, created_at + interval '15 minutes', 'unbound', 'data', 'edge-rest', session_id
        FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(session.bearer)}`;
    assert.deepEqual(refusal(await sent(world, route, unbound)), [401, 'unbound_credential_edge_only', 'unbound_credential_edge_only', 1, 0]);
    assert.deepEqual(refusal(await sent(world, route, session, { key: thief })), [401, 'unauthorized', 'client_proof_invalid', 1, 0]);
    const admin = await world.h.signIn(SUBJECT, { use: 'admin' });
    assert.deepEqual(refusal(await sent(world, route, admin)), [403, 'data_session_required', 'data_session_required', 1, 0]);
    assert.deepEqual(refusal(await sent(world, route, admin, { key: thief })), [401, 'unauthorized', 'client_proof_invalid', 1, 0], 'its use told to its proven holder alone');
    await honest(world, route, session);
});

lesson('a session\'s previous key is judged at the server\'s instant, whatever instant its envelope is dated: read to its window\'s last and dated up to the tolerance after the rotation, 401 at the first statement past either, the masker not asked; the new key is read beside each', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const key = await generateClientKey();
    const rotatedAt = Math.floor(world.h.clock.now() / 1000);
    const rotated = await world.h.request('POST', '/v1/sessions/current/rotations', {
        headers: { authorization: `Bearer ${session.bearer}` }, body: await world.h.rotationBody(session.bearer, key), proof: false,
    });
    assert.equal(rotated.status, 204, JSON.stringify(rotated.body));
    const dated = (seconds: number): Sent => ({ seal: { iat: rotatedAt + seconds } });
    const refused = [401, 'unauthorized', 'client_proof_invalid', 1, 0];
    world.h.clock.advance(KEY_OVERLAP_SECONDS * 1000);
    for (const seconds of [0, ENVELOPE_SKEW_SECONDS]) await honest(world, route, session, dated(seconds));
    assert.deepEqual(refusal(await sent(world, route, session, dated(ENVELOPE_SKEW_SECONDS + 1))), refused, 'in the window, dated past the tolerance');
    await honest(world, route, { ...session, key }, dated(ENVELOPE_SKEW_SECONDS + 1));
    world.h.clock.advance(1);
    for (const seconds of [0, ENVELOPE_SKEW_SECONDS, ENVELOPE_SKEW_SECONDS + 1]) {
        assert.deepEqual(refusal(await sent(world, route, session, dated(seconds))), refused, `past the window, dated ${seconds} s after the rotation`);
    }
    await honest(world, route, { ...session, key }, dated(ENVELOPE_SKEW_SECONDS));
});

lesson('a first statement that fails, and a view\'s summary that fails, are answered by their codes, the masker not asked', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const sql = world.h.scratch.sql;
    for (const [table, failure] of [['vocabulary_parts', 'SpaceReadFactsFailure'], ['vocabulary_counts', 'VocabularySummaryFailure']] as const) {
        await sql.unsafe(`ALTER TABLE core.${table} RENAME TO ${table}_away`);
        try {
            const { answer, masked } = await sent(world, route, session);
            assert.deepEqual([answer.status, answer.body.code, answer.outcome, masked], [500, 'internal', { failure, code: '42P01' }, 0]);
        } finally {
            await sql.unsafe(`ALTER TABLE core.${table}_away RENAME TO ${table}`);
        }
    }
    await honest(world, route, session);
});

lesson('the search\'s bucket, taken once the proof has verified and before the masker: past its burst 429, a thief\'s request spending none of the credential\'s', async (route, t) => {
    const world = await worldOf(t, { limits: { ...CREDENTIAL_LIMITS, search: { burst: 2, perSecond: 1 / 60 } } });
    const session = await world.signIn();
    const thief = await generateClientKey();
    for (let n = 0; n < 3; n++) assert.deepEqual(refusal(await sent(world, route, session, { key: thief })), [401, 'unauthorized', 'client_proof_invalid', 1, 0], 'a thief\'s');
    await honest(world, route, session);
    await honest(world, route, session);
    const limited = await sent(world, route, session);
    assert.deepEqual([limited.answer.status, limited.answer.body.code, limited.answer.headers.get('retry-after'), limited.statements.length, limited.masked], [429, 'rate_limited', '60', 1, 0]);
    // The bucket is the credential's: another session's, and that of a key beside another of the same client's.
    await honest(world, route, await world.signIn());
    const agent = await world.issueKey({ operations: ['search'] });
    const beside = await world.issueKey({ operations: ['search'], client: agent.written.client });
    for (let n = 0; n < 2; n++) await honest(world, route, agent);
    assert.equal((await sent(world, route, agent)).answer.status, 429);
    await honest(world, route, beside);
});

lesson('the gate on the envelope\'s Space, from the first statement alone: a stranger, a Space of others, an absent one, a key\'s read it was not given and a project that is not active are refused before the masker, by the Space\'s position, no summary read', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    const scratch = searchWorld(world.h.scratch);
    await scratch.space(PROJECT, SHUT);
    const owner = await world.signIn('owner');
    // A key of another project, whose Space has the id of one of this.
    await scratch.project(OTHER_PROJECT, 'owner-other');
    const keys = apiKeyWorld(world.h.scratch);
    const other = await keys.key({ projectId: OTHER_PROJECT, appId: await keys.app(OTHER_PROJECT), heldBy: 'owner-other', spaceIds: [SPACE], operations: ['search'], createdAt: new Date(world.h.clock.now()) });
    const cases: ReadonlyArray<readonly [string, Session, string, number, string]> = [
        ['a key of another project', { bearer: other.bearer, key: await importClientKey(other.client.privateJwk) }, SPACE, 403, 'not_a_member'],
        ['a stranger', await world.signIn('TEST-stranger'), SPACE, 403, 'not_a_member'], ['a Space of others', session, SHUT, 403, 'not_a_member'],
        ['an absent Space', owner, ABSENT, 404, 'space_not_found'], ['a key of other Spaces', await world.issueKey({ operations: ['search'], spaceIds: [SHUT] }), SPACE, 403, 'not_a_member'],
        ['a key not given the search', await world.issueKey({ operations: ['ingest'] }), SPACE, 403, 'operation_not_permitted'],
    ];
    for (const [what, by, space, status, code] of cases) {
        const refused = await sent(world, route, by, { spaces: [space] });
        assert.deepEqual(refusal(refused), [status, code, code, 1, 0], what);
        assert.deepEqual(positionsOf(refused.answer), code === 'operation_not_permitted' ? undefined : [0], what);
        assert.ok(!refused.statements.some((text) => /"vocabulary_counts"/.test(text)), `${what}: no summary read`);
    }
    await world.h.scratch.sql`UPDATE core.projects SET status = 'suspended' WHERE project_id = ${PROJECT}`;
    const suspended = await sent(world, route, session);
    assert.deepEqual([refusal(suspended), detailOf(suspended.answer)], [[403, 'project_not_active', 'project_not_active', 1, 0], undefined]);
    await world.h.scratch.sql`UPDATE core.projects SET status = 'read_only' WHERE project_id = ${PROJECT}`;
    const closing = await sent(world, route, session);
    assert.deepEqual([refusal(closing), detailOf(closing.answer)], [[403, 'project_not_active', 'project_not_active', 1, 0], PROJECT_READ_ONLY], 'each asks a model: refused in its words');
    await world.h.scratch.sql`UPDATE core.projects SET status = 'active' WHERE project_id = ${PROJECT}`;
    await honest(world, route, session);
});

lesson('the masker is given what is left of the request\'s time less the route\'s own, and is not asked where none is left', async (route, t) => {
    const world = await worldOf(t);
    const session = await world.signIn();
    await honest(world, route, session);
    assert.equal(world.budgets.at(-1), REQUEST_DEADLINE_MS - AFTER_THE_MASKER_MS);
    world.hooks.beforeFacts = () => { world.hooks.beforeFacts = undefined; world.h.clock.advance(REQUEST_DEADLINE_MS - AFTER_THE_MASKER_MS); };
    const none = await sent(world, route, session);
    assert.deepEqual([none.answer.status, none.answer.body.code, none.answer.outcome, none.masked], [503, 'deadline_exceeded', { refusal: 'deadline_passed' }, 0]);
});

lesson('what the masker is handed: the envelope and its proof, the credential\'s subject, Space, operation and session, the Space\'s current epoch, the client\'s key, the roots and the view\'s vocabulary; and the reply opens under the request\'s own proof', async (route, t) => {
    const embedded: Array<{ readonly id: string; readonly incarnation: string }> = [];
    const world = await worldOf(t, { epochs: 2, embed: (_masked, project) => { embedded.push(project); return Promise.resolve(vectorOf('TEST', EMBEDDING_DIMENSIONS)); } });
    const session = await world.signIn();
    // A key's heir: its lineage is the first key's.
    const { written: first } = await world.issueKey({ operations: ['search'] });
    const at = new Date(world.h.clock.now());
    const heir = await apiKeyWorld(world.h.scratch).replace(first, 'rotation', { heldBy: 'owner', spaceIds: [SPACE], operations: ['search'], createdAt: at }, new Date(at.getTime() + 60_000));
    const agent = { bearer: heir.bearer, key: await importClientKey(heir.client.privateJwk) };
    const handed: Array<QuestionMaskRequest | ToolMaskRequest> = [];
    world.hooks.onQuestion = (request) => { handed.push(request); };
    world.hooks.onTool = (request) => { handed.push(request); };
    for (const [by, subject] of [[session, SUBJECT], [agent, first.keyId]] as const) {
        const { answer, replyKey, proof } = await sent(world, route, by);
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        const { envelope, context, roots, vocabulary, proof: handedProof } = handed.at(-1)!;
        assert.deepEqual({ ...context, clientKey: context.clientKey.x }, {
            subject, workspace: PROJECT, spaces: [SPACE], operation: route.operation, phase: 'create', sid: bearerSecretHash(by.bearer), currentEpoch: 2,
            clientKey: by.key.publicJwk.x, policy: { locale: 'en', forbidden: [], released: [], key: by === agent ? 'on_request' : null, app: by === agent ? 'on_request' : null, host: null },
        });
        assert.deepEqual([handedProof, envelope.split('.').length, roots.length, vocabulary], [proof, 5, 1, { entries: [], keys: [], ids: [] }]);
        assert.equal(answer.headers.get('cache-control'), 'no-store');
        const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: route.operationId, proof });
        assert.ok(opened.ok, JSON.stringify(opened));
        assert.deepEqual((JSON.parse(new TextDecoder().decode(opened.plaintext)) as { presentation: unknown }).presentation, { requested: 'masked', effective: 'masked' });
    }
    const [{ incarnation_id: incarnation }] = await world.h.scratch.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`;
    assert.deepEqual(embedded, [{ id: PROJECT, incarnation }, { id: PROJECT, incarnation }], 'the project its vector is asked for, as the gate read it');
    const clear = await sent(world, route, session, { seal: { consent: { mode: 'clear' } } });
    const opened = await openReply(JSON.stringify(clear.answer.body), { replyKey: clear.replyKey, operationId: route.operationId, proof: clear.proof, rendering: { signingKey: world.signingKey } });
    assert.ok(opened.ok);
    assert.deepEqual((JSON.parse(new TextDecoder().decode(opened.plaintext)) as { presentation: unknown }).presentation,
        route.operation === 'search' ? CLEAR_RENDERED : CLEAR_ASKED);
    assert.equal((clear.answer.outcome as { degraded?: string }).degraded, route.operation === 'search' ? undefined : 'MODE_UNSUPPORTED');
});

lesson('the Spaces past the envelope\'s own are decided from the first statement alone, once the masker read the payload: one the reader may not read refuses the call by its position, whatever its place; a member\'s two, and a key\'s, are read', async (route, t) => {
    const world = await worldOf(t);
    const scratch = searchWorld(world.h.scratch);
    for (const space of [TWO, SHUT]) await scratch.space(PROJECT, space);
    await scratch.member(PROJECT, TWO, SUBJECT);
    const [session, owner] = [await world.signIn(), await world.signIn('owner')];
    const key = await world.issueKey({ operations: ['search'], spaceIds: [SPACE, TWO, GONE] });
    for (const by of [session, owner, key]) await honest(world, route, by, { spaces: [SPACE, TWO] });
    const cases: ReadonlyArray<readonly [string, Session, readonly string[], number, string, readonly number[]]> = [
        ['a Space of others', session, [SPACE, SHUT], 403, 'not_a_member', [1]],
        ['two, among one read', session, [SPACE, SHUT, TWO, ABSENT], 403, 'not_a_member', [1, 3]],
        ['one the project does not hold, to its owner', owner, [SPACE, SHUT, ABSENT], 404, 'space_not_found', [2]],
        ['one not the key\'s', key, [SPACE, SHUT], 403, 'not_a_member', [1]], ['one of the key\'s, gone', key, [SPACE, TWO, GONE], 404, 'space_not_found', [2]],
    ];
    for (const [what, by, spaces, status, code, positions] of cases) {
        const refused = await sent(world, route, by, { spaces });
        assert.deepEqual([...refusal(refused).slice(0, 4), positionsOf(refused.answer)], [status, code, code, 1, positions], what);
    }
    // A membership that outlives its Space: the candidates hold live Spaces alone.
    await world.h.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PROJECT} AND cluster_id = ${TWO}`;
    // Each view moved with it, its summary read again by an honest call before the refusals are counted.
    for (const by of [session, owner]) await honest(world, route, by);
    const outlived = await sent(world, route, session, { spaces: [SPACE, TWO] });
    assert.deepEqual([...refusal(outlived).slice(0, 4), positionsOf(outlived.answer)], [403, 'not_a_member', 'not_a_member', 1, [1]]);
    const own = await sent(world, route, session, { spaces: [TWO] });
    assert.deepEqual([...refusal(own), positionsOf(own.answer)], [403, 'not_a_member', 'not_a_member', 1, 0, [0]]);
    const gone = await sent(world, route, owner, { spaces: [SPACE, TWO] });
    assert.deepEqual([...refusal(gone).slice(0, 4), positionsOf(gone.answer)], [404, 'space_not_found', 'space_not_found', 1, [1]]);
});

lesson('a Space a client writes is in no statement, parameter, line, row or problem, whatever it is -- the envelope\'s own or past it, of others, deleted, of another project or of none --, whoever asks', async (route, t) => {
    const world = await worldOf(t);
    const scratch = searchWorld(world.h.scratch);
    await scratch.project(OTHER_PROJECT, 'owner-other');
    const [ofOthers, buried, ofAnother] = [spaceIdOf('of-others'), spaceIdOf('buried'), spaceIdOf('of-another')];
    for (const [project, space] of [[PROJECT, ofOthers], [PROJECT, buried], [OTHER_PROJECT, ofAnother]] as const) await scratch.space(project, space);
    await scratch.member(PROJECT, buried, SUBJECT);
    await world.h.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE cluster_id = ${buried}`;
    // Texts where a Space's id goes: each refused by the reader that reads it, the core's of the header, the masker's of the payload.
    const texts = ['ilvana_torsk', '__proto__', 'constructor', `TEST-${'s'.repeat(123)}`];
    const written = [ofOthers, buried, ofAnother, ABSENT, ...texts];
    const held = async (needle: string) => (await world.holding(needle)).filter((place) => !place.startsWith('core.') && place !== 'the answers');
    const places = new Map<string, number>();
    for (const table of written) places.set(table, (await world.holding(table)).length);
    for (const by of [await world.signIn(), await world.issueKey({ operations: ['search'] }), await world.signIn('owner')]) {
        for (const space of written) {
            const text = texts.includes(space);
            for (const spaces of [[space], [SPACE, space]]) {
                const answered = await sent(world, route, by, text && spaces.length === 1 ? { ownByHand: space } : { spaces });
                // The owner reads every live Space of the project: the one written is the project's own then, and its statements read it.
                if (answered.answer.status === 200) { assert.equal(space, ofOthers); continue; }
                const said = JSON.stringify([answered.answer.body, answered.answer.outcome, answered.statements, world.h.log.details(), world.h.lines.slice(-4)]);
                assert.ok(!said.includes(space), `${space}: ${said.slice(0, 600)}`);
                if (!text) assert.deepEqual(positionsOf(answered.answer), [spaces.length - 1], space);
                else assert.deepEqual([answered.answer.body.code, answered.answer.outcome, positionsOf(answered.answer)], ['envelope_invalid', { refusal: spaces.length === 1 ? 'envelope_malformed' : 'payload_invalid' }, undefined], space);
            }
        }
    }
    for (const space of written) {
        if (space === ofOthers) continue;
        assert.deepEqual(await held(space), [], `${space}: in no line of the core's or the masker's`);
        assert.equal((await world.holding(space)).length, places.get(space), `${space}: in no row it was not in`);
    }
    await honest(world, route, await world.signIn());
    assert.ok(world.h.log.details().some((detail) => detail.includes(SPACE)), 'the control: the Space admitted, the project\'s own, read by the route\'s statements');
});
