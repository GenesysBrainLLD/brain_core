// The ports the ingest's write path shares: the Space a write is for, the write facts as a stage's commit reads its keys', and what
// a write brings to the registry beside its rows. The Postgres implementations are in services/core/src/repositories/; nothing in
// this directory touches the ORM or a driver (`orm-only-in-the-data-layer`, `no-raw-sql-outside-repositories`).

import type { ApiKeyCaller, SpaceWriteFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import type { SealedFamily, UrlWriting } from './contract.ts';

export type SpaceScope = { readonly projectId: string; readonly clusterId: string };

/**
 * Whether the key that enqueued a job holds at its stage's commit, decided on the rows the commit locked at an instant read once
 * they are locked; and, when it holds, the key as the write gate reads it, its scope off its locked row, and its end, in
 * epoch microseconds, which the commit compares once more after its last lock.
 */
export type KeyAtCommit =
    | { readonly holds: false }
    | { readonly holds: true; readonly caller: ApiKeyCaller; readonly endsAtMicros: number };

/** The commit's facts for the pages of some keys: the write facts, which hold no subject's, and each key at the commit, by its id. */
export type SpaceWriteFactsOfKeys = { readonly facts: SpaceWriteFacts; readonly keys: ReadonlyMap<string, KeyAtCommit> };

/**
 * What a write's statement writes beside its rows (services/core/src/repositories/registryWrite.ts): the masker's ciphertexts and the claim's
 * verdict; for a page's write, the relations its identities stand in, the writings of its URLs among them.
 */
export type FamilyRegistryWrite = { readonly memoryId: string; readonly sealed: SealedFamily; readonly page?: { readonly urlWritings: readonly UrlWriting[] } };
