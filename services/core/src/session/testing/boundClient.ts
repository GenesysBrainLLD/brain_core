// A client that seals, as the session's suites hold one: a P-256 key of a test's (packages/seal/src/testing/signers.ts), a salt,
// the commitment the provider copies into the `nonce` of the tokens it signs for it, and what the exchange hands the mint once
// it has read them from its body. So that a suite about a session's life is handed a session bound as every session is,
// and what it asserts stands on the mint's own path. A suite about the binding itself takes two of them: the honest client and
// the thief.

import { randomBytes } from 'node:crypto';
import { nonceCommitment } from '../../../../../packages/seal/src/index.ts';
import { newTestKey, type TestKey } from '../../../../../packages/seal/src/testing/signers.ts';
import type { SessionKeyBinding } from '../ports.ts';

export type BoundClient = {
    readonly key: TestKey;
    readonly thumbprint: string;
    /** What the provider's token carries in its `nonce`: the commitment to this key under this salt. */
    readonly nonce: string;
    /** What the exchange hands the mint. */
    readonly binding: SessionKeyBinding & { readonly nonceSalt: Uint8Array };
};

export function boundClient(): BoundClient {
    const key = newTestKey();
    const nonceSalt = randomBytes(16);
    return Object.freeze({
        key, thumbprint: key.thumbprint, nonce: nonceCommitment(key.thumbprint, nonceSalt),
        binding: Object.freeze({ jwk: key.jwk, thumbprint: key.thumbprint, nonceSalt }),
    });
}

/** A fixed key a suite about a row's other columns writes a session with, its statements carrying no proof of it: RFC 9449's example key. */
export const SESSION_KEY = Object.freeze({
    jwk: Object.freeze({ kty: 'EC', crv: 'P-256', x: 'l8tFrhx-34tV3hRICRDY9zCkDlpBhF42UQUfWVAWBFs', y: '9VE4jf_Ok_o64zbTTlcuNJajHmt6v9TDVrU0CdvGRDA' }),
    thumbprint: '0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I',
} as const);
