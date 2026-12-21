// A stored blob's widths, one copy: the masker's codec seals by them (services/masker/src/codec/) and the core reads what the masker hands
// it by them (services/core/src/ingest/contract.ts). The store's CHECKs hold the same numbers in the schema, which reads no module outside its
// folder, a suite holding the two equal; the codec's vectors and the reader written from its format's text keep numbers of their own.

/** A blob's fixed bytes: its version and epoch (5), its nonce (12) and its tag (16). */
export const BLOB_FIXED_BYTES = 33;

/** A slot's mark, two bytes before its value's: 0 no value, 1 to its width a value of that many bytes, 65,535 one past its width. */
export const SLOT_MARK_BYTES = 2;

/** A canonical's width, the most bytes of a name or a value the masking keeps: past them it writes [REDACTED]. */
export const CANONICAL_BYTES = 1024;

/** A registry value's blob, whatever its canonical: the fixed bytes, a slot's mark and a canonical's width. */
export const REGISTRY_VALUE_BYTES = BLOB_FIXED_BYTES + SLOT_MARK_BYTES + CANONICAL_BYTES;

/** The fixed bytes of a row sealed under the workspace's K_archive (services/masker/src/identity/archives.ts): its version, its nonce (12) and its tag (16). */
export const ARCHIVE_FIXED_BYTES = 29;

/**
 * A kept canonical's row, whatever the canonical: an archive's fixed bytes around its length (4) and its slot, a mark and a canonical's
 * width, as a JSON string of base64url, padded to the least power of two that holds them, as every row under the key is.
 */
export const KEPT_CANONICAL_BYTES = ARCHIVE_FIXED_BYTES + 2 ** Math.ceil(Math.log2(4 + 2 + ((SLOT_MARK_BYTES + CANONICAL_BYTES) * 4) / 3));
