// A project's id and a Space's in a sealed request, through the core's real sealed routes and the masker's real server: the envelope's
// `ws` and `sp`, which the core reads before any statement, and a search's or a tool's further Spaces in its sealed payload, which the
// masker alone reads. An envelope's id of another form is refused 400 envelope_invalid, envelope_malformed, before any statement; a
// payload's, 400 envelope_invalid, payload_invalid, by the masker's reader after the core's one statement, in none of its parameters.
// The clients' sealers refuse either before they seal (packages/client/src/vectors.test.ts): these are written past them.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { envelopeProof, generateReplyKey, type KeyHeld } from '../../packages/client/src/index.ts';
import { OTHER_PROJECT_IDS, OTHER_SPACE_IDS } from '../../packages/seal/src/testing/ids.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { SEARCH_TARGET, SPACE, TARGET, newMemoryId, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { payloadIssue } from '../../packages/surface/src/payloadForms.ts';

const WAITS = { timeout: 120_000 };

type Session = { readonly bearer: string; readonly key: KeyHeld };

/** An envelope's protected header written again with `over`, its other segments kept: what a client that skipped its sealer's check sends. */
function rewritten(envelope: string, over: Readonly<Record<string, unknown>>): string {
    const [head, ...rest] = envelope.split('.');
    const header = JSON.parse(Buffer.from(head as string, 'base64url').toString('utf8')) as Record<string, unknown>;
    return [Buffer.from(JSON.stringify({ ...header, ...over }), 'utf8').toString('base64url'), ...rest].join('.');
}

/** The operation's key of every ingest here: an envelope's `idk` and its header's. */
const KEY = randomUUID();

/** The routes a client seals for: each one's target, and an honest envelope of it. */
const ROUTES = (world: SealedWorld, session: Session): ReadonlyArray<readonly [string, string, () => Promise<string>]> => [
    ['the ingest', TARGET, () => world.seal(session.bearer, { memoryId: newMemoryId(), content: 'TEST' }, { idempotencyKey: KEY })],
    ['the search', SEARCH_TARGET, async () => world.seal(session.bearer, { question: 'TEST?', spaces: [SPACE] },
        { operation: 'search', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk })],
    ['a tool', toolTarget('records'), async () => world.seal(session.bearer, { spaces: [SPACE], type: 'agreement' },
        { operation: 'records', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk })],
];

/** A sealed request posted with its proof, on its route, the log of statements cleared before it: an ingest under KEY, a read under none. */
async function posted(world: SealedWorld, session: Session, target: string, envelope: string, idempotent: boolean) {
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target });
    world.h.log.clear();
    return world.post({ bearer: session.bearer, envelope, proof, target, idempotencyKey: idempotent ? KEY : null });
}

// @lesson -- red with the envelope's reader holding `ws` or `sp` to a grammar wider than the minted forms (packages/seal/src/gbenv.ts):
// a name a client sealed reached the core's first statement's request, and the masker's admission, as a project or a Space.
test('@lesson a sealed ingest, search or tool whose envelope names a project or a Space in another form is refused 400 envelope_invalid, envelope_malformed, before any statement and any call to the masker; the minted ids go past it', WAITS, async (t: TestContext) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    for (const [route, target, honest] of ROUTES(world, session)) {
        const cases = [
            ...OTHER_PROJECT_IDS.map(([what, id]) => [`a project's id, ${what}`, { ws: id }] as const),
            ...OTHER_SPACE_IDS.map(([what, id]) => [`a Space's id, ${what}`, { sp: [id] }] as const),
        ];
        for (const [what, over] of cases) {
            const masked = world.calls.mask + world.calls.question + world.calls.tool;
            const answer = await posted(world, session, target, rewritten(await honest(), over), target === TARGET);
            assert.deepEqual([answer.status, answer.body.code, answer.outcome], [400, 'envelope_invalid', { refusal: 'envelope_malformed' }], `${route}, ${what}`);
            assert.deepEqual(world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)), [], `${route}, ${what}: no statement`);
            assert.equal(world.calls.mask + world.calls.question + world.calls.tool, masked, `${route}, ${what}: the masker not asked`);
        }
        // The control: the envelope as the sealer wrote it, its ids minted, goes past the reader.
        const control = await posted(world, session, target, await honest(), target === TARGET);
        assert.notEqual(control.body.code, 'envelope_invalid', `${route}: ${JSON.stringify(control.body)}`);
        assert.ok(world.h.log.statements().length > 0, `${route}: the control read its facts`);
    }
    assert.deepEqual(await world.holding(OTHER_SPACE_IDS[0]![1]), [], 'the name written nowhere: no row, no line, no answer');
});

// @lesson -- red with the masker's payload reader holding a search's or a tool's Spaces to a grammar wider than the minted form
// (services/masker/src/envelope/payload.ts): a name a client sealed among its Spaces is handed back to the core as a Space to decide.
// The payload is the masker's alone to open: its Spaces are refused after the core's one statement, the facts' read with the reader's
// view's summary kept, and never in it.
test('@lesson a search\'s or a tool\'s further Space in another form, in its sealed payload, is refused by the masker\'s reader, 400 envelope_invalid, payload_invalid, after the core\'s one statement and in none of its parameters; the minted Space goes past it', WAITS, async (t: TestContext) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    const sealed = async (operation: 'search' | 'records', spaces: readonly string[]) => world.seal(session.bearer,
        operation === 'search' ? { question: 'TEST?', spaces } : { spaces, type: 'agreement' },
        { operation, idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk });
    for (const [operation, target] of [['search', SEARCH_TARGET], ['records', toolTarget('records')]] as const) {
        // The control first: the minted Space goes past the reader, and the reader's view's summary is kept from then on.
        const control = await posted(world, session, target, await sealed(operation, [SPACE]), false);
        assert.notEqual(control.body.code, 'envelope_invalid', `${operation}: ${JSON.stringify(control.body)}`);
        for (const [what, id] of OTHER_SPACE_IDS) {
            const answer = await posted(world, session, target, await sealed(operation, [SPACE, id]), false);
            assert.deepEqual([answer.status, answer.body.code, answer.body.issues, answer.outcome], [400, 'envelope_invalid', [payloadIssue(operation, { path: '/spaces/1', code: 'payload_invalid' })],
                { refusal: 'payload_invalid', place: '/spaces/*' }], `${operation}, ${what}`);
            const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
            assert.equal(statements.length, 1, `${operation}, ${what}: the core's one statement, its facts' read, before the masker opens the payload: ${JSON.stringify(statements)}`);
            assert.ok([...world.h.log.statements(), ...world.h.log.details()].every((text) => !text.includes(id)), `${operation}, ${what}: in no statement, nor among its parameters`);
        }
    }
});
