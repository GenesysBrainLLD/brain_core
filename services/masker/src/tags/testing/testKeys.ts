// The key the masker's suites mask under in place of a root the custody opens: a fixed root, the bytes 0 to 31, and the
// keys derived from it. The fixed vectors of gbtag/1 (services/masker/src/tags/vectors.json) are written under it, so a
// later implementation checks itself against them. Never a key of a workspace.

import { deriveTagKeys, type TagKeys } from '../keys.ts';

export const TEST_ROOT: Uint8Array = Uint8Array.from({ length: 32 }, (_, i) => i);
export const TEST_KEYS: TagKeys = deriveTagKeys(TEST_ROOT);
