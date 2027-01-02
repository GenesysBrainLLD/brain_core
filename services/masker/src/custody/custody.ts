// The masker's custody: the object through which the masker mints and opens the keys
// of a workspace, and holds its own, built in one place, after the start's check has found every key in service certified
// (start.ts, startCustody). A workspace's root is 32 random bytes wrapped under K_wrap (purpose 1), never handed out unwrapped:
// an opening hands out the keys derived from it (services/masker/src/tags/keys.ts). A Space's epoch key is 32 bytes of fresh
// entropy (purpose 2), never a function of the root or of an earlier epoch, so a member removed who kept the root
// derives no later epoch. An opening is made under the workspace the envelope names, never one the core names; the fields and
// the blob are held to their grammar, then the cache, the key, the AEAD, and last the use: a retired root does not mask and a
// retired epoch key does not encrypt (epoch_retired). K_wrap's rotation is rewrap() and holdsSameKey(); the reply signer is
// currentReplySigner(); K_cont's ring is the continuation's (gbcap/1). counts() is what a log line takes: never a key or a wrap.

import { createHmac, sign, timingSafeEqual, type KeyObject } from 'node:crypto';
import type { Env } from '../../../../packages/anchor/src/index.ts';
import type { ReplySigner } from '../../../../packages/seal/src/index.ts';
import { systemRandom, type Random } from '../codec/gbc1.ts';
import { deriveTagKeys, type TagKeys } from '../tags/keys.ts';
import { KeyCache, startSweeper, type Clock, type Presented, type Scheduler } from './cache.ts';
import { SECRET_BYTES, SELF_WRAP_BYTES, assertWrapFields, openSelfWrap, refuseWrap, sealSelfWrap, type WrapFields } from './gbwrap.ts';
import type { KeyState, MaskerSecrets } from './secretStore.ts';
import { WRAP_PURPOSE, type MintedWrap, type SelfWrap, type WrapPurpose } from './types.ts';

/** What an epoch key is opened for: to encrypt (purpose 2 alone) or to decrypt (2 or 4). */
export type EpochKeyUse = 'encrypt' | 'decrypt';

/**
 * An ingress key, for the envelope's opening: in service, with its private key; or retired, known by its kid alone,
 * so that the opening tells ingress_key_retired from an unknown kid -- and holds no key no certificate vouches for.
 */
export type IngressKey =
    | { readonly kid: string; readonly state: 'in_service'; readonly privateKey: KeyObject }
    | { readonly kid: string; readonly state: 'retired' };

/** A key of K_cont's ring. */
export type ContinuationKey = { readonly kid: string; readonly key: Uint8Array };

export type Custody = {
    /** The environment the masker serves, its certificates' `env`. */
    readonly env: Env;
    /** A workspace's root, minted fresh, returned as its wrap alone (purpose 1, generation 0). */
    mintWorkspaceRoot(workspace: string): MintedWrap;
    /** The stable keys of a workspace, from its root's wrap opened under that workspace; a retired root does not mask. */
    openRoot(workspace: string, wrap: SelfWrap): TagKeys;
    /** A Space's epoch key, fresh entropy, returned as its wrap alone (purpose 2, epoch 0). */
    mintSpaceEpochKey(workspace: string, space: string): MintedWrap;
    /** A Space's epoch key, from its wrap opened under the workspace and the Space given. */
    openEpochKey(workspace: string, space: string, wrap: SelfWrap, use: EpochKeyUse): Uint8Array;
    /** K_wrap's rotation: every wrap given opened under its kid and sealed again under the current one; all or nothing. */
    rewrap(wraps: readonly MintedWrap[]): MintedWrap[];
    /**
     * K_wrap's rotation again: whether two wraps of one row's identity -- workspace, purpose, Space, counter --, under two kids of the ring,
     * hold one key, which the core carrying both cannot tell. Purposes 1, 2 and 4, a retired root among them, none a use: no epoch_retired.
     * The answer alone: the two keys opened, compared in constant time and zeroed, nothing cached. No masking path calls it.
     */
    holdsSameKey(wrap: MintedWrap, other: MintedWrap): boolean;
    currentReplySigner(): ReplySigner;
    /** The ingress key of a kid, in service or retired, or null when the masker holds none. */
    ingressKey(kid: string): IngressKey | null;
    currentContinuationKey(): ContinuationKey;
    /** A key of K_cont's ring by kid, the current one or one still accepted, or null. */
    continuationKey(kid: string): Uint8Array | null;
    /**
     * The MACs of a call of the hosted MCP's, which its write's ids are drawn of (edge/mcp/sameCall.ts): one by each key of K_cont's ring, the
     * current one's first, then the others' by how near the current they are listed: a key that was current until the last turn is beside it, wherever new keys are
     * written. Every replica gives the same ones, and a key still accepted gives those of a call made before the ring turned. Each is
     * under a key made of the ring's for this use alone, which stays here.
     */
    callMacs(call: string): readonly Uint8Array[];
    /** The kid of the K_wrap a minting seals under. */
    wrapKid(): string;
    /** Whether this masker holds the K_wrap of a kid: which of the wraps the core carries it can open. */
    holdsWrapKey(kid: string): boolean;
    /**
     * The start's check again, on the clock the custody was given: every key in service still certified, or a
     * MaskerKeyUncertified (start.ts). The server runs it on a schedule: a certificate that expires while the masker runs.
     */
    checkCertificates(): void;
    /**
     * Drops the cache's expired entries on the scheduler given, every minute unless told otherwise, telling `swept` how many
     * it dropped: the counts a line takes (services/masker/src/server/server.ts wires its timer, scheduler.ts).
     */
    startSweeper(scheduler: Scheduler, everyMs?: number, swept?: (dropped: number) => void): { readonly stop: () => void };
    /** How many wraps were opened for real, and how many openings the cache answered. */
    counts(): { readonly opened: number; readonly cached: number };
};

/** What the key of the hosted MCP's calls is made by from a key of K_cont's ring, a label of this use alone: the kid's is `gbcap/1 kid` (keyring.ts). */
const CALL_KEY_LABEL = 'gbcall/1 key';
const hmac = (key: Uint8Array, text: string): Uint8Array => new Uint8Array(createHmac('sha256', key).update(text, 'utf8').digest());

const ROOT_PURPOSES: readonly WrapPurpose[] = [WRAP_PURPOSE.root, WRAP_PURPOSE.retired];
const EPOCH_PURPOSES: readonly WrapPurpose[] = [WRAP_PURPOSE.epoch, WRAP_PURPOSE.retired];
const SELF_PURPOSES: readonly WrapPurpose[] = [WRAP_PURPOSE.root, WRAP_PURPOSE.epoch, WRAP_PURPOSE.retired];

const copyTagKeys = (k: TagKeys): TagKeys => Object.freeze({
    tag: Uint8Array.from(k.tag), lookup: Uint8Array.from(k.lookup), idem: Uint8Array.from(k.idem), erase: Uint8Array.from(k.erase), vocab: Uint8Array.from(k.vocab),
    judge: Uint8Array.from(k.judge), archive: Uint8Array.from(k.archive),
});
const copyBytes = (b: Uint8Array): Uint8Array => Uint8Array.from(b);

/** A self wrap's row as it is checked: the fields its associated data is built from, the row's own Space, a copy of its bytes. */
type CheckedRow = { readonly fields: WrapFields; readonly rowSpace: string | null; readonly blob: Uint8Array };

/**
 * A self wrap's row, held to its grammar before any key or cache is touched, each column read once: what is checked is
 * what is opened, cached and judged, since an object read twice may answer twice.
 */
function selfFields(workspace: string, space: string | null, wrap: SelfWrap, allowed: readonly WrapPurpose[]): CheckedRow {
    if (wrap === null || typeof wrap !== 'object') refuseWrap('wrap_malformed', 'a wrap is its row\'s columns');
    const { purpose, kid, counter, blob, space: rowSpace } = wrap;
    if (!allowed.includes(purpose)) refuseWrap('wrap_malformed', `a wrap of purpose ${String(purpose)} is not opened here`);
    const fields: WrapFields = { purpose, workspace, space, recipient: kid, counter };
    assertWrapFields(fields);
    if (!(blob instanceof Uint8Array) || blob.length !== SELF_WRAP_BYTES) refuseWrap('wrap_malformed', `a self wrap is ${SELF_WRAP_BYTES} bytes`);
    return { fields, rowSpace, blob: Uint8Array.from(blob) };
}

/**
 * A cache slot: the checked workspace, Space and counter in one text that reads one way. Joined with a slash, a null Space
 * and the Space "null" would make one slot.
 */
const slotOf = (f: WrapFields): string => JSON.stringify([f.workspace, f.space, f.counter]);

function fresh(random: Random): Uint8Array {
    const secret = random(SECRET_BYTES);
    if (!(secret instanceof Uint8Array) || secret.length !== SECRET_BYTES) throw new TypeError(`a source of keys gives ${SECRET_BYTES} bytes`);
    return Uint8Array.from(secret);
}

/**
 * The custody of secrets the start's check has passed. Called by startCustody alone (start.ts), which a test of
 * start.test.ts holds to: a custody built anywhere else would hold keys no certificate vouches for.
 */
export function buildCustody(secrets: MaskerSecrets, options: { readonly clock: Clock; readonly random?: Random; readonly checkCertificates: () => void }): Custody {
    const random = options.random ?? systemRandom;
    const wrapKeys = secrets.wrapKeys;
    const roots = new KeyCache<TagKeys>(options.clock, copyTagKeys);
    const epochs = new KeyCache<Uint8Array>(options.clock, copyBytes);
    const signer = secrets.keys['reply-sign-p256'].find((k) => k.kid === secrets.replySigner && k.state === 'in_service');
    if (signer === undefined) throw new TypeError('the start\'s check hands over a custody whose reply signer is in service');
    let opened = 0;
    let cached = 0;

    const currentKey = (): Uint8Array => wrapKeys.keys.get(wrapKeys.current) as Uint8Array;

    /** A real open: the key the kid names, then the AEAD under the fields' associated data. */
    const openForReal = (fields: WrapFields, blob: Uint8Array): Uint8Array => {
        const key = wrapKeys.keys.get(fields.recipient);
        if (key === undefined) refuseWrap('wrap_key_unknown', `no K_wrap of this masker is ${fields.recipient}`);
        opened += 1;
        return openSelfWrap(key, fields, blob);
    };

    /** The cached value of a slot opened from this very wrap, or a real open that refreshes it. */
    function throughCache<V>(cache: KeyCache<V>, slot: string, fields: WrapFields, blob: Uint8Array, derive: (secret: Uint8Array) => V): V {
        const presented: Presented = { purpose: fields.purpose, kid: fields.recipient, blob };
        const hit = cache.lookup(slot, presented);
        if (hit !== undefined) {
            cached += 1;
            return hit;
        }
        const secret = openForReal(fields, blob);
        try {
            const value = derive(secret);
            cache.store(slot, presented, value);
            return value;
        } finally {
            secret.fill(0);
        }
    }

    const mint = (workspace: string, space: string | null, purpose: WrapPurpose): MintedWrap => {
        const kid = wrapKeys.current;
        const secret = fresh(random);
        try {
            const blob = sealSelfWrap(currentKey(), { purpose, workspace, space, recipient: kid, counter: 0 }, secret, random);
            return Object.freeze({ workspace, purpose, space, counter: 0, kid, blob });
        } finally {
            secret.fill(0);
        }
    };

    return Object.freeze({
        env: secrets.env,

        mintWorkspaceRoot: (workspace: string) => mint(workspace, null, WRAP_PURPOSE.root),

        openRoot(workspace: string, wrap: SelfWrap): TagKeys {
            const { fields, rowSpace, blob } = selfFields(workspace, null, wrap, ROOT_PURPOSES);
            if (rowSpace !== null) refuseWrap('wrap_malformed', 'a root names no Space');
            const keys = throughCache(roots, slotOf(fields), fields, blob, deriveTagKeys);
            if (fields.purpose === WRAP_PURPOSE.retired) refuseWrap('epoch_retired', 'a retired root does not mask');
            return keys;
        },

        mintSpaceEpochKey: (workspace: string, space: string) => mint(workspace, space, WRAP_PURPOSE.epoch),

        openEpochKey(workspace: string, space: string, wrap: SelfWrap, use: EpochKeyUse): Uint8Array {
            if (use !== 'encrypt' && use !== 'decrypt') throw new TypeError('an epoch key is opened to encrypt or to decrypt');
            // The material's Space, never none: with none, a retired root would open as an epoch key.
            if (typeof space !== 'string') refuseWrap('wrap_malformed', 'an epoch key is opened under the material\'s Space');
            const { fields, rowSpace, blob } = selfFields(workspace, space, wrap, EPOCH_PURPOSES);
            // The row's Space in its grammar; another Space than the material's fails the AEAD, which is the comparison.
            if (rowSpace === null) refuseWrap('wrap_malformed', 'an epoch key names its Space');
            assertWrapFields({ ...fields, space: rowSpace });
            const key = throughCache(epochs, slotOf(fields), fields, blob, copyBytes);
            if (use === 'encrypt' && fields.purpose === WRAP_PURPOSE.retired) refuseWrap('epoch_retired', 'a retired epoch key decrypts, never encrypts');
            return key;
        },

        rewrap(wraps: readonly MintedWrap[]): MintedWrap[] {
            if (!Array.isArray(wraps)) throw new TypeError('a re-wrap takes a list of wraps');
            const kid = wrapKeys.current;
            const rows: CheckedRow[] = [];
            const plain: Uint8Array[] = [];
            try {
                for (const w of wraps) {
                    if (w === null || typeof w !== 'object') refuseWrap('wrap_malformed', 'a wrap is its row\'s columns');
                    const row = selfFields(w.workspace, w.space, w, SELF_PURPOSES);
                    rows.push(row);
                    plain.push(openForReal(row.fields, row.blob));
                }
                return rows.map(({ fields, blob }, i) => Object.freeze({
                    workspace: fields.workspace, purpose: fields.purpose, space: fields.space, counter: fields.counter, kid,
                    blob: fields.recipient === kid ? Uint8Array.from(blob) : sealSelfWrap(currentKey(), { ...fields, recipient: kid }, plain[i], random),
                }));
            } finally {
                for (const p of plain) p.fill(0);
            }
        },

        holdsSameKey(wrap: MintedWrap, other: MintedWrap): boolean {
            if (wrap === null || typeof wrap !== 'object' || other === null || typeof other !== 'object') refuseWrap('wrap_malformed', 'a wrap is its row\'s columns');
            const a = selfFields(wrap.workspace, wrap.space, wrap, SELF_PURPOSES);
            const b = selfFields(other.workspace, other.space, other, SELF_PURPOSES);
            const [f, g] = [a.fields, b.fields];
            if (f.workspace !== g.workspace || f.purpose !== g.purpose || f.space !== g.space || f.counter !== g.counter) {
                refuseWrap('wrap_malformed', 'a re-wrap keeps its row\'s workspace, purpose, Space and counter');
            }
            if (f.recipient === g.recipient) refuseWrap('wrap_malformed', 'two wraps of one row are compared under two kids');
            // A real open of each, under its own kid and associated data; the cache is the masking path's, and stays untouched.
            const first = openForReal(f, a.blob);
            try {
                const second = openForReal(g, b.blob);
                try {
                    return timingSafeEqual(first, second);
                } finally {
                    second.fill(0);
                }
            } finally {
                first.fill(0);
            }
        },

        currentReplySigner: (): ReplySigner => ({
            kid: signer.kid,
            sign: (bytes: Uint8Array) => new Uint8Array(sign('sha256', bytes, { key: signer.privateKey, dsaEncoding: 'ieee-p1363' })),
        }),

        ingressKey(kid: string): IngressKey | null {
            const k = secrets.keys['ingress-p256'].find((e) => e.kid === kid);
            if (k === undefined) return null;
            return k.state === 'in_service' ? { kid: k.kid, state: 'in_service', privateKey: k.privateKey } : { kid: k.kid, state: 'retired' };
        },

        currentContinuationKey: (): ContinuationKey => ({
            kid: secrets.continuationKeys.current,
            key: Uint8Array.from(secrets.continuationKeys.keys.get(secrets.continuationKeys.current) as Uint8Array),
        }),

        continuationKey(kid: string): Uint8Array | null {
            const key = secrets.continuationKeys.keys.get(kid);
            return key === undefined ? null : Uint8Array.from(key);
        },

        callMacs(call: string): readonly Uint8Array[] {
            const { current, keys } = secrets.continuationKeys;
            const listed = [...keys.keys()];
            const away = (kid: string) => Math.abs(listed.indexOf(kid) - listed.indexOf(current));
            return [...listed].sort((a, b) => away(a) - away(b)).map((kid) => hmac(hmac(keys.get(kid) as Uint8Array, CALL_KEY_LABEL), call));
        },

        wrapKid: () => wrapKeys.current,

        holdsWrapKey: (kid: string) => wrapKeys.keys.has(kid),

        checkCertificates: options.checkCertificates,

        startSweeper(scheduler: Scheduler, everyMs?: number, swept?: (dropped: number) => void) {
            return startSweeper(() => {
                const dropped = roots.sweep() + epochs.sweep();
                swept?.(dropped);
            }, scheduler, everyMs);
        },

        counts: () => ({ opened, cached }),
    });
}
