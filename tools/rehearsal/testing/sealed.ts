// What a program seals by itself to the installation in memory: the masker's current ingress key, and a request's envelope held as the core
// holds one -- the key it is sealed to, the instant it was sealed at -- and then opened with the key's private half, as the masker opens it.

import { createECDH, createPrivateKey } from 'node:crypto';
import type { IngressKey } from '../../../packages/client/src/index.ts';
import { readEnvelope } from '../../../packages/seal/src/index.ts';
import { openEnvelopeContent } from '../../../services/masker/src/envelope/open.ts';
import type { Json } from '../contracts.ts';
import { Refused } from './core.ts';
import { digest } from './state.ts';

const pair = createECDH('prime256v1');
pair.setPrivateKey(digest("the masker's ingress key in memory"));
const point = pair.getPublicKey();
const jwk = { crv: 'P-256', kty: 'EC', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } as const;
const opening = createPrivateKey({ key: { ...jwk, d: pair.getPrivateKey().toString('base64url') }, format: 'jwk' });

/** The key a client seals to, named by its thumbprint. */
export const INGRESS: IngressKey = { kid: digest(JSON.stringify(jwk)).toString('base64url'), jwk };

/** The seconds an envelope may come after its end: the core's and its caller's clocks apart. */
const SKEW = 5;

/** What an envelope carries, sealed to the masker's key and come within its time; or the refusal of one that is not. */
export function openedFrom(compact: string, now: number): Json {
    const read = readEnvelope(compact);
    if (!read.ok) throw new Error(`an envelope the core does not read: ${read.code}`);
    if (read.header.kid !== INGRESS.kid) throw new Refused('ingress_key_rotated');
    if (read.header.exp + SKEW < now / 1000) throw new Refused('envelope_expired');
    const content = openEnvelopeContent(read, opening);
    if (content === null) throw new Error("an envelope the masker's key does not open");
    return JSON.parse(new TextDecoder().decode(content)) as Json;
}
