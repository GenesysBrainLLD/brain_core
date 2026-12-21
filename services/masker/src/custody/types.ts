// The custody's vocabulary: what the masker mints, what the core keeps and carries back, and the names the masker's
// secrets are configured by. The core never imports this module -- it reaches nothing of the masker -- and keeps the same
// columns in its own types (services/core/src/repositories/); what crosses between the two is bytes and those columns,
// over the internal channel (packages/masker-wire).

/** gbwrap/1's purposes, the masker's own under K_wrap, the rows of core.enclave_wraps: 1 a workspace's root, 2 an epoch key in service, 4 retired. */
export const WRAP_PURPOSE = Object.freeze({ root: 1, epoch: 2, retired: 4 } as const);
export type WrapPurpose = (typeof WRAP_PURPOSE)[keyof typeof WRAP_PURPOSE];

/**
 * A wrap the masker wrote for itself, as the core keeps it and carries it back: opaque bytes and the columns of its row.
 * The workspace is not here: the masker opens a wrap under the workspace of the request it serves (the envelope's), never
 * under one the core names, so a wrap of another workspace does not open.
 */
export type SelfWrap = {
    readonly purpose: WrapPurpose;
    /** The Space of an epoch key; null for a root. */
    readonly space: string | null;
    /** A root's generation, or an epoch key's epoch: 4 bytes of the associated data, an integer in [0, 2^31 - 1]. */
    readonly counter: number;
    /** The kid of the K_wrap the wrap is sealed under. */
    readonly kid: string;
    /** 60 bytes: the nonce, the sealed key, the tag. */
    readonly blob: Uint8Array;
};

/** What a minting hands the core to store: the wrap, and the workspace its row belongs to. */
export type MintedWrap = SelfWrap & { readonly workspace: string };

/**
 * The environment variable naming the development file the masker loads its secrets from. Every name of a masker secret
 * starts with MASKER_SECRET_PREFIX, and the law that the core holds no key material refuses the prefix anywhere in the
 * core's code or configuration (tools/custody/).
 */
export const MASKER_SECRET_PREFIX = 'GENESYSBRAIN_MASKER_SECRET';
export const MASKER_SECRETS_FILE_ENV = `${MASKER_SECRET_PREFIX}S_FILE`;
/** The format tag of the masker's development secret file, which nothing outside the masker reads. */
export const MASKER_SECRETS_FORMAT = 'gbsecrets/1';
