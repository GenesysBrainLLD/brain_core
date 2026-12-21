// The owner a change row names: a person's subject derived under the core's owner key, an app's id and an app's end user's as they are,
// which the core mints and which name no person. An identity provider's subject can be a name, and a plain hash of a name can be guessed:
// an HMAC-SHA256 under a key no row holds, the same in every process of the core and never rotated, since the rows keep what it derived
// (.env.example, GENESYSBRAIN_CORE_OWNER_KEY_FILE). The read rule, a writer's erasure and every writer of the rows compute it in memory, so
// no statement reads or writes it apart.

import { Buffer } from 'node:buffer';
import { createHmac, createSecretKey, hkdfSync } from 'node:crypto';
import type { DelegatedNamespace, MemoryReader, Namespace } from '../../../../packages/kernel-authorization/src/index.ts';

/** The derivation's label, so that the owner key read for another use is another key. */
const LABEL = 'gb/1/change-owner';

/** What a change row names a namespace by: its owner id there. */
export type ChangeOwners = (namespace: Namespace) => string;

/** An app's or an end user's namespace as a change row names it: its id, the core's own mint. */
export const mintedOwner = (namespace: DelegatedNamespace): string => namespace.id;

/** The owners under the core's owner key `key`, its bytes as its setting holds them: a subject's 64 hex of its HMAC, another's its id. */
export function changeOwnersOf(key: Uint8Array): ChangeOwners {
    const derived = createSecretKey(Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), LABEL, 32)));
    return (namespace) => (namespace.kind === 'subject' ? createHmac('sha256', derived).update(namespace.id, 'utf8').digest('hex') : mintedOwner(namespace as DelegatedNamespace));
}

/** The reader as the change rows know it: a subject by her derived owner, so that the rule and the kernel read her own rows there; another as it is. */
export function changeReaderOf(reader: MemoryReader, owners: ChangeOwners): MemoryReader {
    return reader.kind === 'subject' ? Object.freeze({ kind: 'subject' as const, subject: owners({ kind: 'subject', id: reader.subject }) }) : reader;
}
