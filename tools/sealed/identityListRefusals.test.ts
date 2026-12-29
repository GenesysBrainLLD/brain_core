// The masker's list call holds the request its proof signs, through the sealed world: the call the route makes to it, taken as the route
// builds it, then altered one member at a time -- another body than the proof signs, a proof by another key than the thumbprint, one whose
// payload a core rewrote, a body asking masked or naming no reply key, another pairs count than the body's, a proof for another project's
// list, for another operation, another version or a path of no project, for another method, for another query or a parameter twice,
// one past its window and one ahead of its skew, a code of their own --, each refused with its
// code before a key is opened: no rendering, the masker's line saying the refusal. The controls render: the call as the route made it,
// a proof of the same list as the core's boundary takes one, its origin's path, a trailing slash, its project encoded, and a proof at each
// end of its window on the masker's clock. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, decodeBase64url, encodeBase64url } from '../../packages/anchor/src/index.ts';
import { generateReplyKey } from '../../packages/client/src/index.ts';
import type { IdentityListRequest, MaskerRefusal } from '../../packages/masker-wire/src/index.ts';
import { PROOF_SKEW_SECONDS, PROOF_WINDOW_SECONDS } from '../../packages/seal/src/index.ts';
import { projectIdOf } from '../../packages/seal/src/testing/ids.ts';
import { createIdentityListRoute } from '../../services/core/src/http/identityListRoute.ts';
import { createRequestProofVerifier, REQUEST_PROOF_HEADER } from '../../services/core/src/http/requestProof.ts';
import { createRequestListener, startHttpServer } from '../../services/core/src/http/server.ts';
import { builtSurface } from '../../services/core/src/http/testing/refusals.ts';
import { CONFIGURED_ORIGINS, ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { MaskerRefused } from '../../services/core/src/masker/channel.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

const NAMES = ['Henrike Solvang', 'H. Solvang', 'Tobiah Krell'].map((surface) => ({ surface, category: 'person' as const }));
const PAGES = ['Henrike Solvang chaired the board.', 'H. Solvang signed the minutes.', 'Tobiah Krell kept the minutes.'];
const TARGET = `/v1/projects/${PROJECT}/identity-lists`;
const ASKED = `${TARGET}?limit=25`;
const HEADERS = { 'content-type': 'application/json' };

// @lesson -- red with the masker reading a list's reply key off a proof it does not hold to the request it renders
// (services/masker/src/calls/identityList.ts, identityList, listedWorkspaceOf; packages/seal/src/requestProof.ts, signedRequestOf;
// formats.ts, withinProofWindow): a proof of another request, or one ahead of the window, rendered, or one of this list refused; or with the
// window's own refusal said as any proof's that does not hold.
test('@lesson the masker renders a list only for the request its proof signs: each member of the call the route made altered is refused with its code, no rendering, the masker\'s line saying it; the controls render', { timeout: 180_000 }, async (t) => {
    const w = await sealedWorld(t, { double: { names: NAMES }, judge: judgeDouble({ score: () => 0.45 }) });
    const session = await w.signIn();
    const worker = await w.worker(t);
    for (const text of PAGES) assert.equal((await w.ingest(session, text)).status, 202);
    await worker.settled();
    // The route's own call to the masker, asked by the project's owner in clear with pairs, taken as the route builds it.
    const made: IdentityListRequest[] = [];
    const masker = { identityList: (...args: Parameters<SealedWorld['channel']['identityList']>) => { made.push(args[0]); return w.channel.identityList(...args); } };
    const verifyRequestProof = createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: w.h.clock.now });
    const handlers = createIdentityListRoute({ database: w.h.database, masker, now: w.h.clock.now, verifyRequestProof });
    const server = await startHttpServer(createRequestListener({ plane: 'core', surface: builtSurface(Object.keys(handlers)), handlers, timer: w.h.timer, clock: w.h.clock.now }), { port: 0 });
    t.after(() => server.close());
    const asker = await w.h.signIn('owner');
    const asked = { replyKey: (await generateReplyKey()).publicJwk, consent: { mode: 'clear' }, pairs: 3 };
    const body = JSON.stringify(asked);
    const proof = await w.h.proofFor(asker.bearer, 'POST', ASKED, { body, headers: HEADERS });
    const response = await fetch(server.url + ASKED, { method: 'POST', headers: { ...HEADERS, authorization: `Bearer ${asker.bearer}`, [REQUEST_PROOF_HEADER]: proof }, body });
    assert.equal(response.status, 200, await response.text());
    const [call] = made;
    assert.ok(made.length === 1 && call !== undefined && call.pairs !== null && call.pairs.count === 3, 'the route called the masker once, with the pairs asked');

    /** The masker's lines of a list's call written past `from`, a length of its text. */
    const linesFrom = (from: number) => w.maskerLines.join('').slice(from).split('\n')
        .filter((line) => line.includes('masker_call_answered') && line.includes('"identity_list"')).map((line) => JSON.parse(line) as Record<string, unknown>);
    const called = (request: IdentityListRequest) => w.channel.identityList(request, new AbortController().signal, undefined, 10_000);
    const signedFor = (method: string, target: string, options: { readonly body?: string; readonly iat?: number; readonly origin?: string } = {}) =>
        w.h.proofFor(asker.bearer, method, target, { body, headers: HEADERS, ...options });
    const nowS = () => Math.floor(w.h.clock.now() / 1000);

    /** `request` refused with `code`: no answer, and one line of the masker's saying it, no slot counted. */
    async function refusedWith(request: IdentityListRequest, code: MaskerRefusal) {
        const from = w.maskerLines.join('').length;
        await assert.rejects(called(request), (error: unknown) => error instanceof MaskerRefused && error.refusal === code);
        assert.deepEqual(linesFrom(from).map((line) => [line.status, line.refusal, line.slots]), [[422, code, undefined]]);
    }

    /** `request` rendered, never refused: a head and a piece sealed, and one line of the masker's saying 200 and the frame's slots. */
    async function rendered(request: IdentityListRequest) {
        const from = w.maskerLines.join('').length;
        const answer = await called(request).catch((error: unknown) => ({ refused: error instanceof MaskerRefused ? error.refusal : String(error) }));
        assert.ok('head' in answer && typeof answer.head === 'string' && typeof answer.piece === 'string', JSON.stringify(answer));
        assert.deepEqual(linesFrom(from).map((line) => [line.status, line.refusal, typeof line.slots]), [[200, undefined, 'number']]);
    }

    await t.test('the controls: the call as the route made it, and a proof of the same list by its origin\'s path, a trailing slash, its project encoded and a cursor', async () => {
        await rendered(call);
        const same = await signedFor('POST', `/v1/projects/${PROJECT.replace('_', '%5F')}/identity-lists/?cursor=0123456789abcdef&limit=2`, { origin: `${ORIGIN}/gb` });
        await rendered({ ...call, proof: same });
    });
    await t.test('the controls at the window\'s two ends on the masker\'s clock: a proof as far ahead as its skew, and one as far past as its window and its skew', async () => {
        await rendered({ ...call, proof: await signedFor('POST', ASKED, { iat: nowS() + PROOF_SKEW_SECONDS }) });
        // The earliest iat the window holds on this clock: up to (iat + PROOF_WINDOW_SECONDS + PROOF_SKEW_SECONDS) * 1000, a second rounded up.
        await rendered({ ...call, proof: await signedFor('POST', ASKED, { iat: Math.ceil(w.h.clock.now() / 1000) - PROOF_WINDOW_SECONDS - PROOF_SKEW_SECONDS }) });
    });
    await t.test('another body than the proof signs, naming another reply key: client_proof_invalid', async () => {
        const other = JSON.stringify({ ...asked, replyKey: (await generateReplyKey()).publicJwk });
        await refusedWith({ ...call, body: Buffer.from(other).toString('base64url') }, 'client_proof_invalid');
    });
    await t.test('a proof by another key than the thumbprint, of the same request: client_proof_invalid', async () => {
        const stranger = await w.h.signIn('stranger');
        await refusedWith({ ...call, proof: await w.h.proofFor(stranger.bearer, 'POST', ASKED, { body, headers: HEADERS }) }, 'client_proof_invalid');
    });
    await t.test('a proof past its window whose iat a core wrote again, its signature the client\'s of the old one: client_proof_invalid', async () => {
        const [head, payload, signature] = (await signedFor('POST', ASKED, { iat: nowS() - 3600 })).split('.') as [string, string, string];
        const read = JSON.parse(Buffer.from(decodeBase64url(payload)!).toString('utf8')) as Record<string, unknown>;
        await refusedWith({ ...call, proof: [head, encodeBase64url(Buffer.from(canonicalJson({ ...read, iat: nowS() }))), signature].join('.') }, 'client_proof_invalid');
    });
    await t.test('a body asking masked, its proof the client\'s: consent_not_given', async () => {
        const masked = JSON.stringify({ ...asked, consent: { mode: 'masked' } });
        await refusedWith({ ...call, body: Buffer.from(masked).toString('base64url'), proof: await signedFor('POST', ASKED, { body: masked }) }, 'consent_not_given');
    });
    await t.test('another pairs count than the body\'s, the masked page\'s the same as the call\'s: client_proof_invalid', async () => {
        const result = JSON.stringify({ ...(JSON.parse(call.result) as Record<string, unknown>), pairs: 2 });
        await refusedWith({ ...call, result, pairs: { ...call.pairs!, count: 2 } }, 'client_proof_invalid');
    });
    await t.test('a proof for another project\'s list: scope_mismatch', async () => {
        await refusedWith({ ...call, proof: await signedFor('POST', `/v1/projects/${projectIdOf('other')}/identity-lists?limit=25`) }, 'scope_mismatch');
    });
    await t.test('a proof for another operation of the project, a veto: operation_mismatch', async () => {
        await refusedWith({ ...call, proof: await signedFor('POST', `/v1/projects/${PROJECT}/identity-vetoes`) }, 'operation_mismatch');
    });
    await t.test('a proof for another method of the list\'s path: operation_mismatch', async () => {
        await refusedWith({ ...call, proof: await signedFor('GET', ASKED) }, 'operation_mismatch');
    });
    await t.test('a proof for the list with another query parameter: operation_mismatch', async () => {
        await refusedWith({ ...call, proof: await signedFor('POST', `${TARGET}?limit=25&order=desc`) }, 'operation_mismatch');
    });
    await t.test('a proof for the list with a parameter twice: operation_mismatch', async () => {
        await refusedWith({ ...call, proof: await signedFor('POST', `${TARGET}?limit=25&limit=50`) }, 'operation_mismatch');
    });
    await t.test('a body its proof signs that names no reply key: client_proof_invalid', async () => {
        await refusedWith({ ...call, body: Buffer.from('{}').toString('base64url'), proof: await signedFor('POST', ASKED, { body: '{}' }) }, 'client_proof_invalid');
    });
    for (const [what, target] of [
        ['of another version of the path', `/v2/projects/${PROJECT}/identity-lists?limit=25`], ['of another collection than the projects\'', `/v1/spaces/${PROJECT}/identity-lists?limit=25`],
        ['of no project', '/v1/projects//identity-lists?limit=25'],
    ] as const) {
        await t.test(`a proof for a path ${what}: operation_mismatch`, async () => {
            await refusedWith({ ...call, proof: await signedFor('POST', target) }, 'operation_mismatch');
        });
    }
    await t.test('a proof of the list one second past its window on the masker\'s clock: client_proof_stale', async () => {
        await refusedWith({ ...call, proof: await signedFor('POST', ASKED, { iat: nowS() - PROOF_WINDOW_SECONDS - PROOF_SKEW_SECONDS - 1 }) }, 'client_proof_stale');
    });
    await t.test('a proof of the list one second ahead of its skew on the masker\'s clock: client_proof_stale', async () => {
        await refusedWith({ ...call, proof: await signedFor('POST', ASKED, { iat: nowS() + PROOF_SKEW_SECONDS + 1 }) }, 'client_proof_stale');
    });
});
