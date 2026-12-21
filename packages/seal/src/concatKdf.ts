// The Concat KDF of RFC 7518 section 4.6.2 for ECDH-ES with direct key agreement and A256GCM: one round of SHA-256 over the
// counter 1, the shared secret and OtherInfo, where OtherInfo is the length-prefixed algorithm "A256GCM", an empty PartyUInfo,
// an empty PartyVInfo and the key length, 256, in 32 bits. On node:crypto, here, where the core and the masker both reach it: the
// masker's backup copy (services/masker/src/custody/backup.ts), its opening of the envelope gbenv/1
// (services/masker/src/envelope/open.ts) and the core's reply gbcrep/1 (gbcrep.ts) agree on their key so, one copy, which jose's own
// reading holds (tools/custody/backupInterop.test.ts, tools/custody/envelopeInterop.test.ts, tools/client/joseInterop.test.ts). The
// client's copy is packages/client's, on WebCrypto, held to the same vectors.

import { createHash } from 'node:crypto';

const ALGORITHM = new TextEncoder().encode('A256GCM');

function u32(n: number): Uint8Array {
    return Uint8Array.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
}

/** The 256-bit key of a shared secret: what the caller zeroes when it is done with it. */
export function concatKdf(shared: Uint8Array): Uint8Array {
    return new Uint8Array(createHash('sha256')
        .update(u32(1)).update(shared)
        .update(u32(ALGORITHM.length)).update(ALGORITHM).update(u32(0)).update(u32(0)).update(u32(256))
        .digest());
}
