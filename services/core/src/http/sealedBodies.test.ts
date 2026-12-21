// The bounds of the sealed routes' bodies against the envelope a client seals, its payload padded to its class
// (packages/seal/src/envelopePlaintext.ts): each route's bound holds an envelope of its largest class -- a sealed read's, the class of a
// payload a body of 256 KiB holds; a sealed ingest's, that of one a body of the ingest's 10 MiB holds, so that the masker's own refusal
// of a content past its units stays its answer --, and the envelope of the largest payload the masker reads, a content of its most units
// each written as JSON's longest escape and a page's provenance at its most, is far within the ingest's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { sealEnvelope, type EnvelopeRequest, type PublicKeyJwk } from '../../../../packages/client/src/index.ts';
import { MAX_CONTENT_UNITS, MAX_PAGE_NUMBER, PAGE_LIST_MAX_CHARACTERS } from '../../../../packages/masker-wire/src/index.ts';
import { envelopeClass } from '../../../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { INGEST_BODY_LIMIT_BYTES } from './ingestBody.ts';
import { SEALED_INGEST_BODY_LIMIT_BYTES, SEALED_INGEST_LARGEST_CLASS } from './sealedIngestRoute.ts';
import { SEALED_READ_BODY_LIMIT_BYTES, SEALED_READ_LARGEST_CLASS } from './sealedRead.ts';

const publicJwk = (): PublicKeyJwk => {
    const { x, y } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'jwk' });
    return { kty: 'EC', crv: 'P-256', x: x as string, y: y as string };
};

const sealed = (over: Partial<EnvelopeRequest> & Pick<EnvelopeRequest, 'payload' | 'operation'>): Promise<string> => sealEnvelope({
    ingressKey: { kid: 'A'.repeat(43), jwk: publicJwk() }, workspace: projectIdOf('bodies'), spaces: [spaceIdOf('bodies')], bearer: `gbs_${'A'.repeat(43)}`,
    consent: { mode: 'masked' }, iat: 1_800_000_000, ...over,
});

test('@lesson a sealed read\'s bound holds an envelope of its largest class, the class of a payload a body of 256 KiB holds in base64url, fifty Spaces and a reply key in its header; an envelope of the next class is past it', async () => {
    const spaces = Array.from({ length: 50 }, (_, i) => spaceIdOf(`read-${i}`));
    const read = (bytes: number) => sealed({ operation: 'search', spaces, consent: { mode: 'clear' }, replyKey: publicJwk(), payload: new Uint8Array(bytes).fill(0x61) });
    assert.equal(envelopeClass(Math.floor((256 * 1024 * 3) / 4)), SEALED_READ_LARGEST_CLASS);
    const largest = await read(SEALED_READ_LARGEST_CLASS);
    assert.ok(largest.length <= SEALED_READ_BODY_LIMIT_BYTES, `${largest.length} within ${SEALED_READ_BODY_LIMIT_BYTES}`);
    const next = await read(SEALED_READ_LARGEST_CLASS + 1);
    assert.ok(next.length > SEALED_READ_BODY_LIMIT_BYTES, `${next.length} past ${SEALED_READ_BODY_LIMIT_BYTES}`);
});

test('@lesson a sealed ingest\'s bound holds an envelope of its largest class, the class of a payload a body of the ingest\'s bound holds in base64url; an envelope of the next class is past it', async () => {
    assert.equal(envelopeClass(Math.floor((INGEST_BODY_LIMIT_BYTES * 3) / 4)), SEALED_INGEST_LARGEST_CLASS);
    const ingest = (bytes: number) => sealed({ operation: 'ingest', idempotencyKey: randomUUID(), payload: new Uint8Array(bytes).fill(0x61) });
    const largest = await ingest(SEALED_INGEST_LARGEST_CLASS);
    assert.ok(largest.length <= SEALED_INGEST_BODY_LIMIT_BYTES, `${largest.length} within ${SEALED_INGEST_BODY_LIMIT_BYTES}`);
    const next = await ingest(SEALED_INGEST_LARGEST_CLASS + 1);
    assert.ok(next.length > SEALED_INGEST_BODY_LIMIT_BYTES, `${next.length} past ${SEALED_INGEST_BODY_LIMIT_BYTES}`);
});

test('@lesson the ingest\'s bound holds the envelope of the largest payload the masker reads, a content of its most units each six bytes of JSON and a page at its most', async () => {
    const payload = JSON.stringify({
        memoryId: `0${'a'.repeat(31)}`, content: '\u0001'.repeat(MAX_CONTENT_UNITS), publishToSpace: true, speaker: 'person', source: 'document',
        provenance: { sourceDoc: `pdf_${'b'.repeat(16)}`, pageNumber: String(MAX_PAGE_NUMBER), docType: 'spreadsheet', pages: '1'.repeat(PAGE_LIST_MAX_CHARACTERS), version: 'c'.repeat(32) },
    });
    assert.ok(payload.length >= MAX_CONTENT_UNITS * 6, 'each unit its six bytes');
    const envelope = await sealed({ operation: 'ingest', idempotencyKey: randomUUID(), payload });
    assert.ok(envelope.length <= INGEST_BODY_LIMIT_BYTES, `${envelope.length} within the plain ingest's ${INGEST_BODY_LIMIT_BYTES}`);
    assert.equal(envelopeClass(Buffer.byteLength(payload)), 2 ** 17, 'its class');
});
