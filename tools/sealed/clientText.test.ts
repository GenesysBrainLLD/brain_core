// @lesson A client's text at the sealed search's door as a client with no SDK writes it, through the client's package alone: a name, an
// amount and a name padded to a thumbprint's 43 characters, each as a field of the rows, a member of the envelope's header no format names,
// its consent's model, the header's ingress kid and, under an API key, the kid of its proof; and the header in another spelling. Each is
// refused at the first boundary that reads it -- the header by the core's reader before any statement, the proof's kid in memory past the
// one statement that reads the key by its digest, a field by the masker, which alone opens the payload -- and is in no statement, parameter,
// line, answer or row. Each boundary it crosses is counted: the core's answer, its statements, the masker's calls.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalHeaderJson } from '../../packages/anchor/src/canonicalJson.ts';
import { canonicalJson } from '../../packages/anchor/src/index.ts';
import { envelopeProof, generateReplyKey, type KeyHeld } from '../../packages/client/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { SEARCH_TARGET, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';
import { PAYLOAD_FORMS } from '../../packages/surface/src/payloadForms.ts';

const WAITS = { timeout: 60_000 };
const INPUTS = Object.freeze({ name: 'Tessa Coppervale', amount: '12,500.00 EUR', padded: 'TessaCoppervale'.padEnd(43, 'A') });
const QUESTION = { question: 'What did I sign?', spaces: [SPACE] };

/** A search sealed by the client's package for `bearer`, its payload as given and its header edited, spelled as `spell` writes it. */
async function sealed(world: SealedWorld, bearer: string, payload: unknown, edit: (h: Record<string, unknown>) => Record<string, unknown> = (h) => h,
    spell: (h: Record<string, unknown>) => string = canonicalHeaderJson) {
    const replyKey = await generateReplyKey();
    const [head, ...rest] = (await world.seal(bearer, payload, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk })).split('.');
    const header = JSON.parse(Buffer.from(head as string, 'base64url').toString('utf8')) as Record<string, unknown>;
    return [Buffer.from(spell(edit(header)), 'utf8').toString('base64url'), ...rest].join('.');
}

/** A detached proof of `envelope` signed by `by`, its header naming `kid`, whatever it is. */
async function proofNaming(by: KeyHeld, envelope: string, kid: string): Promise<string> {
    const protectedSegment = Buffer.from(canonicalJson({ alg: 'ES256', typ: 'gbenv-proof+jws', kid, htu: `${ORIGIN}${SEARCH_TARGET}` }), 'utf8').toString('base64url');
    const input = `${protectedSegment}.${Buffer.from(envelope, 'utf8').toString('base64url')}`;
    const signature = await globalThis.crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, by.privateKey, Buffer.from(input, 'ascii'));
    return `${protectedSegment}..${Buffer.from(signature).toString('base64url')}`;
}

/** A request posted with what each boundary did of it: the answer, the core's statements and the masker's calls, and where `text` is kept. */
async function counted(world: SealedWorld, text: string, send: () => Promise<Awaited<ReturnType<SealedWorld['post']>>>) {
    world.h.log.clear();
    const masker = world.calls.question;
    const answer = await send();
    const statements = world.h.log.statements().filter((one) => !/pg_catalog\.pg_type/.test(one));
    const parameters = world.h.log.logged().map(({ statement, detail }) => `${statement}\n${detail}`).join('\n');
    return {
        seen: [answer.status, answer.body.code, statements.length, world.calls.question - masker],
        kept: [...await world.holding(text), ...(parameters.includes(text) ? ['a statement\'s parameter'] : [])],
        answer,
    };
}

test('@lesson a field the search\'s list does not name, a name, an amount or a padded name, sealed by the client\'s package: the masker\'s refusal past the first statement, the field in none', WAITS, async (t) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    // The control first, which keeps the view's summary: each refusal then costs the first statement alone.
    const control = await sealed(world, session.bearer, { ...QUESTION, fields: ['text'] });
    const { seen: honest } = await counted(world, 'none', async () => world.post({ bearer: session.bearer, envelope: control, proof: await envelopeProof(session.key, control, { origin: ORIGIN, target: SEARCH_TARGET }), target: SEARCH_TARGET, idempotencyKey: null }));
    assert.equal(honest[0], 200, 'the control: a field of the list');
    for (const [kind, text] of Object.entries(INPUTS)) {
        const envelope = await sealed(world, session.bearer, { ...QUESTION, fields: ['text', text] });
        const { seen, kept, answer } = await counted(world, text, async () => world.post({ bearer: session.bearer, envelope, proof: await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET }), target: SEARCH_TARGET, idempotencyKey: null }));
        t.diagnostic(`${kind}: ${JSON.stringify(seen)}`);
        assert.deepEqual(seen, [400, 'envelope_invalid', 1, 1], `${kind}: the masker opened it and refused it`);
        assert.deepEqual((answer.body as { issues?: unknown }).issues, [{ path: '/fields', code: 'fields_invalid', message: PAYLOAD_FORMS.search['/fields'] }], `${kind}: the member named, never its value`);
        assert.deepEqual(kept, [], `${kind}: kept nowhere`);
    }
});

test('@lesson a header member no format names, a consent\'s model, an ingress kid the core serves not, each a name, an amount or a padded name, and a header in another spelling: the core\'s reader refuses each before any statement and any call of the masker', WAITS, async (t) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    const post = async (envelope: string) => world.post({ bearer: session.bearer, envelope, proof: await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET }), target: SEARCH_TARGET, idempotencyKey: null });
    for (const [kind, text] of Object.entries(INPUTS)) {
        for (const [where, edit, code] of [
            ['a member no format names', (h: Record<string, unknown>) => ({ ...h, name: text }), 'envelope_invalid'],
            ['the consent\'s model', (h: Record<string, unknown>) => ({ ...h, consent: { mode: 'clear', model: text } }), 'envelope_invalid'],
            ['the ingress kid', (h: Record<string, unknown>) => ({ ...h, kid: text }), kind === 'padded' ? 'ingress_key_rotated' : 'envelope_invalid'],
        ] as const) {
            const envelope = await sealed(world, session.bearer, QUESTION, edit);
            const { seen, kept } = await counted(world, text, () => post(envelope));
            t.diagnostic(`${kind}, ${where}: ${JSON.stringify(seen)}`);
            assert.deepEqual(seen.slice(1), [code, 0, 0], `${kind}, ${where}`);
            assert.deepEqual(kept, [], `${kind}, ${where}: kept nowhere`);
        }
    }
    for (const [why, spell] of [['spaced', (h: Record<string, unknown>) => JSON.stringify(JSON.parse(canonicalHeaderJson(h)), null, 1)], ['in another order', (h: Record<string, unknown>) => JSON.stringify(Object.fromEntries(Object.entries(h).reverse()))]] as const) {
        const { seen } = await counted(world, 'none', async () => post(await sealed(world, session.bearer, QUESTION, (h) => h, spell)));
        assert.deepEqual(seen, [400, 'envelope_invalid', 0, 0], why);
    }
    assert.equal((await post(await sealed(world, session.bearer, QUESTION))).status, 200, 'the control');
});

test('@lesson under an API key, a proof whose kid is a name, an amount or a padded name: no thumbprint\'s shape refused before any statement; the padded name\'s compared in memory past the one statement that reads the key by its digest, in no statement\'s parameter', WAITS, async (t) => {
    const world = await sealedWorld(t);
    const key = await world.issueKey({ operations: ['search'] });
    for (const [kind, text] of Object.entries(INPUTS)) {
        const envelope = await sealed(world, key.bearer, QUESTION);
        const { seen, kept, answer } = await counted(world, text, async () => world.post({ bearer: key.bearer, envelope, proof: await proofNaming(key.key, envelope, text), target: SEARCH_TARGET, idempotencyKey: null }));
        t.diagnostic(`${kind}: ${JSON.stringify(seen)}`);
        assert.deepEqual(seen, kind === 'padded' ? [401, 'unauthorized', 1, 0] : [401, 'client_proof_invalid', 0, 0], kind);
        if (kind === 'padded') assert.equal((answer.outcome as { reason?: string } | undefined)?.reason, 'client_proof_invalid');
        assert.deepEqual(kept, [], `${kind}: kept nowhere`);
    }
    const honest = await sealed(world, key.bearer, QUESTION);
    assert.equal((await world.post({ bearer: key.bearer, envelope: honest, proof: await envelopeProof(key.key, honest, { origin: ORIGIN, target: SEARCH_TARGET }), target: SEARCH_TARGET, idempotencyKey: null })).status, 200, 'the control');
});
