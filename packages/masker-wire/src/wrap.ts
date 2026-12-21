// A wrap the masker wrote for itself as the channel carries it, both ways: the one type of the package that its modules and its index
// both name, in a module of its own so that no module of the package imports the index that re-exports it.

/** A wrap the masker wrote for itself, as the core carries it: its row's columns and its bytes in base64url. */
export type WireWrap = {
    readonly purpose: 1 | 2 | 4;
    /** The Space of an epoch key; null for a root. */
    readonly space: string | null;
    /** A root's generation, or an epoch key's epoch. */
    readonly counter: number;
    /** The kid of the K_wrap it is sealed under. */
    readonly kid: string;
    readonly blob: string;
};
