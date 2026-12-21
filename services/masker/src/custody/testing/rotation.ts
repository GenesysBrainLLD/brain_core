// TEST MATERIAL ONLY. A rotation of a Space's epoch done by hand on a suite's own keys, for the suites that rotate one: a new epoch key of
// fresh entropy wrapped in service at the next counter, the old one wrapped again as purpose 4, to decrypt alone. No product method mints or
// retires an epoch, so this seals with gbwrap/1's format and the K_wrap a suite's material holds, the core's real tables being the suite's
// own to move (`clusters.current_epoch`, its wraps' rows).

import { randomBytes } from 'node:crypto';
import { openSelfWrap, sealSelfWrap } from '../gbwrap.ts';
import type { SymmetricKey } from '../keyring.ts';
import type { MintedWrap } from '../types.ts';

export type RotatedEpoch = {
    /** The new epoch's wrap, purpose 2, at the counter after the old one's. */
    readonly current: MintedWrap;
    /** The old epoch's key wrapped again, purpose 4, its counter unchanged. */
    readonly retired: MintedWrap;
};

/** The epoch of `wrap`'s Space rotated by hand, under the K_wrap whose kid the wrap names. */
export function rotateEpochByHand(wrapKey: SymmetricKey, wrap: MintedWrap): RotatedEpoch {
    if (wrap.kid !== wrapKey.kid) throw new TypeError('a wrap is rotated under the K_wrap its kid names');
    const secret = openSelfWrap(wrapKey.key, { purpose: wrap.purpose, workspace: wrap.workspace, space: wrap.space, recipient: wrap.kid, counter: wrap.counter }, wrap.blob);
    const fresh = new Uint8Array(randomBytes(32));
    try {
        const counter = wrap.counter + 1;
        const current: MintedWrap = {
            workspace: wrap.workspace, purpose: 2, space: wrap.space, counter, kid: wrap.kid,
            blob: sealSelfWrap(wrapKey.key, { purpose: 2, workspace: wrap.workspace, space: wrap.space, recipient: wrap.kid, counter }, fresh),
        };
        const retired: MintedWrap = {
            workspace: wrap.workspace, purpose: 4, space: wrap.space, counter: wrap.counter, kid: wrap.kid,
            blob: sealSelfWrap(wrapKey.key, { purpose: 4, workspace: wrap.workspace, space: wrap.space, recipient: wrap.kid, counter: wrap.counter }, secret),
        };
        return Object.freeze({ current: Object.freeze(current), retired: Object.freeze(retired) });
    } finally {
        secret.fill(0);
        fresh.fill(0);
    }
}
