// The masker's admission of a sealed ingest: the honest envelope with its proof accepted, the control of every refusal here; then each refusal named by its code,
// alone, each on an envelope a suite changed in one place; the order of the checks read on an envelope wrong in two; and the masker's own verification of the
// client's proof, which a core in error can bring wrong. The core's refusals of the same envelopes, before any statement, are the core's suite's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { MASKER_REFUSALS, MAX_PAGE_NUMBER, type MaskerRefusal } from '../../../../packages/masker-wire/src/index.ts';
import { envelopePlaintext } from '../../../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { MaskerRefused } from '../calls/refusal.ts';
import { CONTENT, IDEMPOTENCY_KEY, MEMORY_ID, NOW_S, SPACE, WORKSPACE, sealedWorld, type World } from '../calls/testing/world.ts';
import { admitIngest } from './admission.ts';
import { clientKey, proofOf, sealToKey } from './testing/seal.ts';

const refusalOf = (run: () => unknown): MaskerRefusal | 'admitted' => {
    try {
        run();
        return 'admitted';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
};

function admit(world: World, envelope: string, over: { proof?: unknown; context?: Parameters<World['context']>[0] } = {}) {
    return admitIngest({ envelope, proof: 'proof' in over ? over.proof : proofOf(envelope, world.client), context: world.context(over.context) }, { custody: world.custody, clock: world.clock });
}

/** Replaces a segment of a compact form. */
const withSegment = (compact: string, index: number, value: string) => compact.split('.').map((segment, i) => (i === index ? value : segment)).join('.');

test('the permission: an honest envelope with its proof is admitted, under its own scope, its key and its payload read', async () => {
    const world = await sealedWorld();
    const admitted = admit(world, world.envelope());
    assert.equal(admitted.workspace, WORKSPACE);
    assert.equal(admitted.space, SPACE);
    assert.equal(admitted.idempotencyKey, IDEMPOTENCY_KEY);
    assert.deepEqual(admitted.payload, { memoryId: MEMORY_ID, content: CONTENT });
    // A page's provenance comes back.
    const page = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2', docType: 'pdf' };
    const withProvenance = admit(world, world.envelope({ payload: { memoryId: MEMORY_ID, content: CONTENT, provenance: page } }));
    assert.deepEqual(withProvenance.payload.provenance, page);
    // The largest page number the core's column takes comes back too: one past it is refused below, before the model.
    const last = { ...page, pageNumber: String(MAX_PAGE_NUMBER) };
    assert.deepEqual(admit(world, world.envelope({ payload: { memoryId: MEMORY_ID, content: CONTENT, provenance: last } })).payload.provenance, last);
});

test('each refusal of the format and the key, as the reader and the ring name it', async () => {
    const world = await sealedWorld({ retired: { 'ingress-p256': 1 } });
    const honest = world.envelope();
    const cases: ReadonlyArray<readonly [string, MaskerRefusal, unknown]> = [
        ['no text at all', 'envelope_malformed', 42],
        ['four segments', 'envelope_malformed', honest.split('.').slice(0, 4).join('.')],
        ['a wrapped key where ECDH-ES wraps none', 'envelope_malformed', world.envelope({ encryptedKey: 'AAAA' })],
        ['a nonce of another length', 'envelope_malformed', withSegment(honest, 2, 'AAAA')],
        ['a member the format does not name', 'envelope_malformed', world.envelope({ header: { extra: 1 } })],
        ['a scope out of its grammar', 'envelope_malformed', world.envelope({ header: { ws: 'prj acme' } })],
        ['no kid', 'envelope_malformed', world.envelope({ header: { kid: undefined } })],
        ['another typ', 'envelope_alg_unsupported', world.envelope({ header: { typ: 'JWT' } })],
        ['another alg', 'envelope_alg_unsupported', world.envelope({ header: { alg: 'ECDH-ES+A256KW' } })],
        ['another enc', 'envelope_alg_unsupported', world.envelope({ header: { enc: 'A128GCM' } })],
        ['another version', 'envelope_alg_unsupported', world.envelope({ header: { v: 2 } })],
        ['an ephemeral key off the curve', 'envelope_alg_unsupported', world.envelope({ header: { epk: { kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'A'.repeat(43) } } })],
    ];
    for (const [name, code, envelope] of cases) {
        assert.equal(refusalOf(() => admitIngest({ envelope, proof: 'x', context: world.context() }, { custody: world.custody, clock: world.clock })), code, name);
    }
    // A kid no key of this masker has, and the ingress key it has retired: the client reads the certificates again.
    const stranger = sealToKey(generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey);
    assert.equal(refusalOf(() => admit(world, world.envelope({ to: stranger }))), 'ingress_key_unknown');
    const retired = sealToKey(world.material.keys['ingress-p256'].find((k) => k.state === 'retired')!.publicKey);
    assert.equal(refusalOf(() => admit(world, world.envelope({ to: retired }))), 'ingress_key_retired');
});

test('client_proof_invalid: the core in error brings a wrong proof, or a wrong key, and the masker reads the proof itself', async () => {
    const world = await sealedWorld();
    const envelope = world.envelope();
    const thief = clientKey();
    const honest = proofOf(envelope, world.client);
    const cases: ReadonlyArray<readonly [string, () => unknown]> = [
        ['the thief\'s signature, with the row\'s key', () => admit(world, envelope, { proof: proofOf(envelope, thief) })],
        ['a proof captured from another envelope', () => admit(world, envelope, { proof: proofOf(world.envelope(), world.client) })],
        ['the row\'s proof, with the thief\'s key in the context', () => admit(world, envelope, { proof: honest, context: { clientKey: thief.jwk } })],
        ['the thief\'s signature under the row\'s kid', () => admit(world, envelope, { proof: proofOf(envelope, thief, { kid: world.client.kid }) })],
        ['the row\'s signature under another kid', () => admit(world, envelope, { proof: proofOf(envelope, world.client, { kid: thief.kid }) })],
        ['no proof', () => admit(world, envelope, { proof: undefined })],
        ['a proof that is no JWS', () => admit(world, envelope, { proof: 'not.a.proof' })],
        ['a proof of another typ', () => admit(world, envelope, { proof: proofOf(envelope, world.client, { typ: 'gbreq-proof+jws' }) })],
        ['a key off the curve in the context', () => admit(world, envelope, { proof: honest, context: { clientKey: { kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'A'.repeat(43) } } })],
    ];
    for (const [name, run] of cases) assert.equal(refusalOf(run), 'client_proof_invalid', name);
    assert.equal(refusalOf(() => admit(world, envelope, { proof: honest })), 'admitted', 'the control: the same envelope, the honest proof');
});

test('envelope_unopenable: a header rewritten fails the tag, and a blob sealed to another key under the masker\'s kid', async () => {
    const world = await sealedWorld();
    const honest = world.envelope();
    // The consent rewritten to clear, the proof made anew over the rewritten bytes: the core's forgery, or an error's.
    const [segment, ...rest] = honest.split('.');
    const header = JSON.parse(Buffer.from(segment!, 'base64url').toString('utf8'));
    const rewritten = [Buffer.from(JSON.stringify({ ...header, ws: projectIdOf('other') }), 'utf8').toString('base64url'), ...rest].join('.');
    assert.equal(refusalOf(() => admit(world, rewritten)), 'envelope_unopenable');
    const stranger = sealToKey(generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey);
    assert.equal(refusalOf(() => admit(world, world.envelope({ to: { jwk: stranger.jwk, kid: world.ingress.kid } }))), 'envelope_unopenable');
    const flipped = withSegment(honest, 3, Buffer.from(Buffer.from(honest.split('.')[3]!, 'base64url').map((b, i) => (i === 0 ? b ^ 1 : b))).toString('base64url'));
    assert.equal(refusalOf(() => admit(world, flipped)), 'envelope_unopenable');
});

test('@lesson envelope_unopenable: a plaintext no client seals, the payload bare, padded past its class, or a byte past it not zero, before its expiry or its payload is read', async () => {
    const world = await sealedWorld();
    const payload = new TextEncoder().encode(JSON.stringify({ memoryId: MEMORY_ID, content: CONTENT }));
    const padded = envelopePlaintext(payload);
    const wider = new Uint8Array(4 + 2 * (padded.length - 4));
    wider.set(padded);
    const stray = padded.slice();
    stray[stray.length - 1] = 1;
    const expired = { iat: NOW_S - 3_600, exp: NOW_S - 3_540 };
    for (const [name, plaintext] of [['the payload bare', payload], ['padded past its class', wider], ['a byte past it', stray]] as const) {
        assert.equal(refusalOf(() => admit(world, world.envelope({ plaintext }))), 'envelope_unopenable', name);
        assert.equal(refusalOf(() => admit(world, world.envelope({ plaintext, header: expired }))), 'envelope_unopenable', `${name}, before its expiry`);
    }
    assert.equal(refusalOf(() => admit(world, world.envelope({ plaintext: padded }))), 'admitted', 'the control: the payload padded to its class');
});

test('the expiry, on the masker\'s clock with its 5 s of tolerance, at the admission: each edge on both sides', async () => {
    const world = await sealedWorld();
    const at = (iat: number, exp: number) => refusalOf(() => admit(world, world.envelope({ header: { iat, exp } })));
    assert.equal(at(NOW_S, NOW_S), 'envelope_ttl_invalid', 'no life at all');
    assert.equal(at(NOW_S, NOW_S - 1), 'envelope_ttl_invalid', 'a life that ends before it starts');
    assert.equal(at(NOW_S, NOW_S + 61), 'envelope_ttl_invalid', 'past the 60 s');
    assert.equal(at(NOW_S, NOW_S + 60), 'admitted', 'the longest life');
    assert.equal(at(NOW_S + 5, NOW_S + 6), 'admitted', 'starting at the tolerance');
    assert.equal(at(NOW_S + 6, NOW_S + 7), 'envelope_not_yet_valid', 'past it');
    assert.equal(at(NOW_S - 65, NOW_S - 5), 'admitted', 'ended at the tolerance');
    assert.equal(at(NOW_S - 66, NOW_S - 6), 'envelope_expired', 'past it');
    // The same envelope, the clock moved: expired once its life and the tolerance are past.
    const envelope = world.envelope();
    assert.equal(refusalOf(() => admit(world, envelope)), 'admitted');
    world.clock.advance(65_000);
    assert.equal(refusalOf(() => admit(world, envelope)), 'admitted');
    world.clock.advance(1);
    assert.equal(refusalOf(() => admit(world, envelope)), 'envelope_expired', 'to the millisecond: the 5 s of tolerance are 5 s');
});

test('the operation, the scope and the session against the core\'s context, each its code', async () => {
    const world = await sealedWorld();
    const cases: ReadonlyArray<readonly [string, MaskerRefusal, () => unknown]> = [
        ['a search\'s envelope on an ingest\'s call', 'operation_mismatch', () => admit(world, world.envelope({ header: { op: 'search' } }))],
        ['a chat\'s', 'operation_mismatch', () => admit(world, world.envelope({ header: { op: 'chat', conv: `conv_${'0'.repeat(24)}`, csp: SPACE, msg: '1'.repeat(32), want: 'answer' } }))],
        ['another phase, refused by the reader, which holds it to its set', 'envelope_malformed', () => admit(world, world.envelope({ header: { ph: 'person_choice' } }))],
        ['the core saying another operation', 'operation_mismatch', () => admit(world, world.envelope(), { context: { operation: 'search' } })],
        ['the core saying another phase', 'operation_mismatch', () => admit(world, world.envelope(), { context: { phase: 'person_choice' } })],
        ['an ingest of two Spaces', 'scope_malformed', () => admit(world, world.envelope({ header: { sp: [SPACE, spaceIdOf('hr')] } }), { context: { spaces: [SPACE, spaceIdOf('hr')] } })],
        ['the core naming another workspace', 'scope_mismatch', () => admit(world, world.envelope(), { context: { workspace: projectIdOf('other') } })],
        ['the core naming another Space', 'scope_mismatch', () => admit(world, world.envelope(), { context: { spaces: [spaceIdOf('hr')] } })],
        ['the core naming no Space', 'scope_mismatch', () => admit(world, world.envelope(), { context: { spaces: [] } })],
        ['the core naming another credential: another user\'s session', 'scope_mismatch', () => admit(world, world.envelope(), { context: { sid: 'f'.repeat(64) } })],
    ];
    for (const [name, code, run] of cases) assert.equal(refusalOf(run), code, name);
});

test('the consent is the envelope\'s, its mode alone, and for an ingest `masked` alone; the key the envelope\'s', async () => {
    const world = await sealedWorld();
    const consent = (value: unknown) => refusalOf(() => admit(world, world.envelope({ header: { consent: value } })));
    assert.equal(consent(undefined), 'consent_missing');
    assert.equal(consent({ mode: 'clear' }), 'consent_not_given');
    // A member beside the mode, a model among them, or a consent of no form: refused by the reader, at its place, before the opening.
    for (const invalid of [null, 'masked', [], {}, { mode: 'open' }, { mode: 'clear', model: 'some-model' }, { mode: 'masked', model: 'm' }, { mode: 'masked', extra: 1 }, { mode: 'clear', model: 7 }, { mode: 'clear', extra: 1 }]) {
        assert.throws(() => admit(world, world.envelope({ header: { consent: invalid } })), (error: unknown) => error instanceof MaskerRefused && error.code === 'consent_invalid'
            && isDeepStrictEqual(error.issues, [{ path: '/consent', code: 'consent_invalid' }]), JSON.stringify(invalid));
    }
    assert.equal(consent({ mode: 'masked' }), 'admitted');
    assert.equal(refusalOf(() => admit(world, world.envelope({ header: { idk: undefined } }))), 'idempotency_key_missing');
    // The key's form, a lowercase UUIDv4, as every reader holds it: another is no envelope's: letters, digits and dashes, a UUID in uppercase or of another version.
    for (const idk of ['TEST-idempotency-key-0001', '0123ABCD-89AB-4CDE-8F01-23456789ABCD', '00000000-0000-1000-8000-000000000000']) {
        assert.equal(refusalOf(() => admit(world, world.envelope({ header: { idk } }))), 'envelope_malformed', idk);
    }
});

test('the payload is read strictly, after everything else: its members, their grammars, its bytes, its nesting', async (t) => {
    const world = await sealedWorld();
    const payload = (value: unknown) => refusalOf(() => admit(world, world.envelope({ payload: value })));
    for (const invalid of [
        { content: CONTENT }, { memoryId: MEMORY_ID }, { memoryId: MEMORY_ID, content: '' }, { memoryId: MEMORY_ID, content: 7 }, { memoryId: 'ABCDEF', content: CONTENT },
        { memoryId: MEMORY_ID.toUpperCase(), content: CONTENT }, { memoryId: MEMORY_ID, content: CONTENT, provenance: 'x' }, { memoryId: MEMORY_ID, content: CONTENT, provenance: [] },
        { memoryId: MEMORY_ID, content: CONTENT, provenance: null }, [], 'text',
        // The publication a boolean alone.
        ...['true', 1, null, {}, []].map((publishToSpace) => ({ memoryId: MEMORY_ID, content: CONTENT, publishToSpace })),
        // Text a client wrote never comes back to the core: a connector's item, any member of no grammar, a page's member out of its own.
        ...[{ source: 'drive' }, { externalId: 'a file of Bob Stone' }, { container: 'x' }, { sourceUrl: 'https://example.test/x' }, { titleBlob: 'x' }, { connectorKind: 'document' }, { any: 'thing' },
            { sourceDoc: 'Bob Stone' }, { sourceDoc: 'pdf_0123456789abcdef', pageNumber: 2 }, { pageNumber: 'Bob' }, { docType: 'Bob' }, { nested: { sourceDoc: 'pdf_0123456789abcdef' } }, { a: 1e999 },
            // A page past what the core's column takes: refused here, where ten digits passed and the core's contract refused it after the model.
            { sourceDoc: 'pdf_0123456789abcdef', pageNumber: String(MAX_PAGE_NUMBER + 1) }, { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '9999999999' }]
            .map((provenance) => ({ memoryId: MEMORY_ID, content: CONTENT, provenance })),
    ]) assert.equal(payload(invalid), 'payload_invalid', JSON.stringify(invalid));
    const raw = (bytes: Uint8Array | string) => refusalOf(() => admit(world, world.envelope({ raw: typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes })));
    assert.equal(raw('not json'), 'payload_invalid');
    assert.equal(raw('null'), 'payload_invalid');
    assert.equal(raw(Uint8Array.of(0xff, 0xfe)), 'payload_invalid', 'no UTF-8');
    // Nested past a recursive writer's reach, in its provenance: a code, never a throw.
    const deep = `{"memoryId":"${MEMORY_ID}","content":"x","provenance":${'{"a":'.repeat(200_000)}1${'}'.repeat(200_000)}}`;
    // Refused before a parse: a provenance being a page's members, the reader refuses a nesting too, and what the bound spares is the parse.
    const parsed = t.mock.method(JSON, 'parse');
    const parsedPayloads = () => parsed.mock.calls.filter((call) => String(call.arguments[0]).includes('"provenance"')).length;
    assert.equal(raw(deep), 'payload_invalid', 'nested past its bound');
    const wide = `{"memoryId":"${MEMORY_ID}","content":"x","provenance":{"a":[${Array.from({ length: 5_000 }, () => '[]').join(',')}]}}`;
    assert.equal(raw(wide), 'payload_invalid', 'too many lists');
    assert.equal(parsedPayloads(), 0, 'neither parsed');
    assert.equal(raw(`{"memoryId":"${MEMORY_ID}","content":"x","provenance":{"a":1}}`), 'payload_invalid');
    assert.equal(parsedPayloads(), 1, 'the control: one within the bound is parsed, and the reader refuses it');
    // Brackets inside its content are text: the bound reads its structure, not its words.
    const brackets = '{'.repeat(50_000);
    assert.equal(admit(world, world.envelope({ payload: { memoryId: MEMORY_ID, content: `${brackets}"\\${brackets}` } })).payload.content.length, 100_002);
});

test('the publication to the Space: publishToSpace true is kept and comes back as the request\'s; false is read as none, one form of one request', async () => {
    const world = await sealedWorld();
    const read = (more: object) => admit(world, world.envelope({ payload: { memoryId: MEMORY_ID, content: CONTENT, ...more } })).payload;
    assert.deepEqual(read({ publishToSpace: true }), { memoryId: MEMORY_ID, content: CONTENT, publishToSpace: true });
    assert.deepEqual(read({ publishToSpace: false }), { memoryId: MEMORY_ID, content: CONTENT });
    assert.deepEqual(read({}), { memoryId: MEMORY_ID, content: CONTENT });
    // Beside a page's provenance, both kept.
    const provenance = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2' };
    assert.deepEqual(read({ provenance, publishToSpace: true }), { memoryId: MEMORY_ID, content: CONTENT, provenance, publishToSpace: true });
});

test('a payload\'s memory id of the reserved form, the core\'s own, is memory_id_reserved, refused after the payload\'s grammar and before anything reads its content: its first digit 8 to f; 0 to 7 a client\'s, admitted', async () => {
    const world = await sealedWorld();
    const payload = (value: unknown) => refusalOf(() => admit(world, world.envelope({ payload: value })));
    for (const digit of '89abcdef') assert.equal(payload({ memoryId: digit + MEMORY_ID.slice(1), content: CONTENT }), 'memory_id_reserved', digit);
    for (const digit of '01234567') assert.equal(admit(world, world.envelope({ payload: { memoryId: digit + MEMORY_ID.slice(1), content: CONTENT } })).payload.memoryId, digit + MEMORY_ID.slice(1));
    // The grammar first: an id of no grammar is payload_invalid whatever its first digit, and so is a payload of another fault beside a reserved id.
    assert.equal(payload({ memoryId: `8${'A'.repeat(31)}`, content: CONTENT }), 'payload_invalid');
    assert.equal(payload({ memoryId: `8${MEMORY_ID.slice(1)}`, content: CONTENT, provenance: { any: 'thing' } }), 'payload_invalid');
});

// The speaker's zone in a write's payload (packages/masker-wire, isZone): read at its bounds, and refused past them, a fraction or no number
// by its own code, after the payload's grammar and before anything reads its content. @lesson -- red with the payload's reader taking no zone
// (payload.ts, MEMBERS): every zone payload_invalid; red with its bounds taken out: 841 admitted; red with its own code taken out: payload_invalid.
test('@lesson a payload\'s zone, minutes east of UTC, is read from -720 to 840 and refused past them, a fraction or no number, zone_invalid, after the payload\'s grammar', async () => {
    const world = await sealedWorld();
    const payload = (value: unknown) => refusalOf(() => admit(world, world.envelope({ payload: value })));
    const read = (zone: number) => {
        let held: unknown = null;
        const answer = refusalOf(() => { held = admit(world, world.envelope({ payload: { memoryId: MEMORY_ID, content: CONTENT, zone } })).payload; });
        return answer === 'admitted' ? held : answer;
    };
    for (const zone of [540, -480, 345, 0, -720, 840]) assert.deepEqual(read(zone), { memoryId: MEMORY_ID, content: CONTENT, zone }, String(zone));
    for (const zone of [841, -721, 540.5, '540', null, true, [540]]) assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, zone }), 'zone_invalid', JSON.stringify(zone));
    // The grammar first: a payload of another fault beside a zone off its bounds is payload_invalid.
    assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance: { any: 'thing' }, zone: 841 }), 'payload_invalid');
});

test('a page of a document sent whole carries its version\'s pages and id back, the page among them; half a page is refused, with a list or not; an empty content is a page\'s alone', async () => {
    const world = await sealedWorld();
    const read = (payload: unknown) => admit(world, world.envelope({ payload })).payload;
    const payload = (value: unknown) => refusalOf(() => admit(world, world.envelope({ payload: value })));
    const page = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2', docType: 'pdf' };
    const version = 'a'.repeat(32);
    for (const pages of ['2', '1-3', '1-2', '1-2,4-8', `2,${MAX_PAGE_NUMBER}`, `1-${MAX_PAGE_NUMBER}`]) {
        assert.deepEqual(read({ memoryId: MEMORY_ID, content: CONTENT, provenance: { ...page, pages, version } }).provenance, { ...page, pages, version });
    }
    // A list of another grammar, or without the page, or a version's id of another, each before the model.
    for (const pages of ['1', '3-8', '1,3', '1,2', '0-2', '02', '1-1,2', '1-3,4-8', '2-1', '1-3,2-8', '1,,2', ',2', '2,', ' 2', '1 - 3', `2,${MAX_PAGE_NUMBER + 1}`, 2, '', 'Bob']) {
        assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance: { ...page, pages, version } }), 'payload_invalid', JSON.stringify(pages));
    }
    for (const id of ['A'.repeat(32), 'a'.repeat(31), 'a'.repeat(33), `${'a'.repeat(31)}g`, 7]) {
        assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance: { ...page, pages: '1-3', version: id } }), 'payload_invalid', JSON.stringify(id));
    }
    assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance: { ...page, pages: '1-3' } }), 'payload_invalid', 'a list with no version');
    assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance: { ...page, version } }), 'payload_invalid', 'a version with no list');
    assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance: { sourceDoc: page.sourceDoc, pages: '1-3', version } }), 'payload_invalid', 'a list with no page');
    assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance: { pageNumber: '2', pages: '1-3', version } }), 'payload_invalid', 'a list beside half a page, before the model');
    assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance: { ...page, lastPage: '3' } }), 'payload_invalid', 'a last page is no member of a page\'s provenance');
    // Half a page with no list: refused before the model, as the core's contract refuses it, never once the model has read it.
    for (const provenance of [{ sourceDoc: page.sourceDoc }, { pageNumber: '2' }, { docType: 'pdf' }, { sourceDoc: page.sourceDoc, docType: 'pdf' }, { pageNumber: '2', docType: 'pdf' }]) {
        assert.equal(payload({ memoryId: MEMORY_ID, content: CONTENT, provenance }), 'payload_invalid', JSON.stringify(provenance));
    }
    // The permission: a whole page, with its type or without, reads back.
    for (const provenance of [page, { sourceDoc: page.sourceDoc, pageNumber: '2' }]) assert.deepEqual(read({ memoryId: MEMORY_ID, content: CONTENT, provenance }).provenance, provenance);
    // The empty page: read with a page, and a payload_invalid with none.
    assert.deepEqual(read({ memoryId: MEMORY_ID, content: '', provenance: page }), { memoryId: MEMORY_ID, content: '', provenance: page });
    assert.deepEqual(read({ memoryId: MEMORY_ID, content: '', provenance: { ...page, pages: '1-4', version } }).content, '');
    for (const provenance of [undefined, { sourceDoc: page.sourceDoc }, { pageNumber: '2' }, { docType: 'pdf' }]) {
        assert.equal(payload({ memoryId: MEMORY_ID, content: '', ...(provenance === undefined ? {} : { provenance }) }), 'payload_invalid', JSON.stringify(provenance));
    }
});

test('the checks stand in their order: wrong in two places, the first in the order answers, whatever a later one would say', async () => {
    const world = await sealedWorld({ retired: { 'ingress-p256': 1 } });
    const retired = sealToKey(world.material.keys['ingress-p256'].find((k) => k.state === 'retired')!.publicKey);
    const past = { iat: NOW_S - 200, exp: NOW_S - 150 };
    const steps: ReadonlyArray<readonly [string, MaskerRefusal, () => unknown]> = [
        ['the key before the proof', 'ingress_key_retired', () => admit(world, world.envelope({ to: retired }), { proof: 'x' })],
        ['the proof before the opening', 'client_proof_invalid', () => admit(world, world.envelope({ to: { jwk: sealToKey(generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey).jwk, kid: world.ingress.kid } }), { proof: 'x' })],
        ['the opening before the expiry', 'envelope_unopenable', () => {
            const expired = world.envelope({ header: past, to: { jwk: sealToKey(generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey).jwk, kid: world.ingress.kid } });
            return admit(world, expired);
        }],
        ['the expiry before the operation', 'envelope_expired', () => admit(world, world.envelope({ header: { ...past, op: 'search' } }))],
        ['the operation before the scope', 'operation_mismatch', () => admit(world, world.envelope({ header: { op: 'search' } }), { context: { workspace: projectIdOf('other') } })],
        ['the scope before the consent', 'scope_mismatch', () => admit(world, world.envelope({ header: { consent: { mode: 'clear' } } }), { context: { workspace: projectIdOf('other') } })],
        ['the consent before the key of the operation', 'consent_missing', () => admit(world, world.envelope({ header: { consent: undefined, idk: undefined } }))],
        ['the key of the operation before the payload', 'idempotency_key_missing', () => admit(world, world.envelope({ header: { idk: undefined }, payload: { content: 1 } }))],
    ];
    for (const [name, code, run] of steps) assert.equal(refusalOf(run), code, name);
});

test('every refusal this admission answers is of the channel\'s closed set', () => {
    for (const code of ['envelope_malformed', 'envelope_alg_unsupported', 'ingress_key_unknown', 'ingress_key_retired', 'client_proof_invalid', 'envelope_unopenable', 'envelope_ttl_invalid',
        'envelope_not_yet_valid', 'envelope_expired', 'operation_mismatch', 'scope_malformed', 'scope_mismatch', 'consent_missing', 'consent_invalid', 'consent_not_given', 'idempotency_key_missing', 'payload_invalid'] as const) {
        assert.ok(MASKER_REFUSALS.includes(code), code);
    }
});
