// The masker's idempotency fingerprint: F = HMAC-SHA256(K_idem, "gbidem/1" || idk || ws || sp || op || the
// payload's canonical JSON), each part with its length before it, as services/core/src/http/ingestOperation.ts writes its own, and the
// SHA-256 of the envelope's key, which the core compares with the header's. Under K_idem, which only the masker derives (tags/keys.ts), a
// dump of the core holding the key's digest and F confirms nothing; a digest of the envelope changes at every sealing, one of the masked
// text takes two values of one Tier 3 tag for one request, and one of the clear text with no key confirms a guess. It covers what the
// client sent, the scope and the operation, nothing the masker produces -- no namespace, nonce, epoch or stamp --, so that the same request
// under the same key gives the same F however it was sealed: an ingest's payload; a turn's, with what its header asks beside it -- what
// it wants, its consent, its gesture, its zone --, its conversation and its id the core's to compare with its row. `sp` is the one Space an ingest
// or a turn names (admission.ts). F never reaches a line: it links the requests of one operation.

import { Buffer } from 'node:buffer';
import { createHash, createHmac, type Hmac } from 'node:crypto';
import type { QuestionWant } from '../../../../packages/masker-wire/src/index.ts';
import { canonicalJson } from '../canonicalJson.ts';
import type { AdmittedTurn } from './admission.ts';
import type { ChatPayload, IngestPayload } from './payload.ts';

/** The first part of the message: the form's name. */
export const FINGERPRINT_FORM = 'gbidem/1';

function part(mac: Hmac, text: string): void {
    const bytes = Buffer.from(text, 'utf8');
    mac.update(`${bytes.byteLength}:`);
    mac.update(bytes);
}

/** What a turn asks under its key: its payload, and what its header asks beside it. */
export type TurnAsked = { readonly payload: ChatPayload; readonly want: QuestionWant; readonly consent: 'masked' | 'clear'; readonly pub?: string; readonly zone?: number };

export type FingerprintInput = {
    readonly idempotencyKey: string;
    readonly workspace: string;
    readonly space: string;
    readonly operation: string;
    readonly payload: IngestPayload | TurnAsked;
};

/** F, 64 lowercase hex. */
export function idempotencyFingerprint(idem: Uint8Array, input: FingerprintInput): string {
    const mac = createHmac('sha256', idem);
    part(mac, FINGERPRINT_FORM);
    part(mac, input.idempotencyKey);
    part(mac, input.workspace);
    part(mac, input.space);
    part(mac, input.operation);
    part(mac, canonicalJson(input.payload));
    return mac.digest('hex');
}

/** F's input of a turn admitted, the one both its calls compute it of (turnMask.ts, turnFingerprint.ts). */
export function turnFingerprintInput(admitted: AdmittedTurn): FingerprintInput {
    const { header } = admitted;
    return {
        idempotencyKey: admitted.idempotencyKey, workspace: admitted.workspace, space: admitted.space, operation: header.op,
        payload: {
            payload: admitted.payload, want: header.want, consent: admitted.consent.mode, ...(header.pub === undefined ? {} : { pub: header.pub }),
            ...(header.zone === undefined ? {} : { zone: header.zone }),
        },
    };
}

/** The SHA-256 of the envelope's key, as the core digests the header's, 64 lowercase hex. */
export function idempotencyKeyDigest(key: string): string {
    return createHash('sha256').update(key, 'utf8').digest('hex');
}
