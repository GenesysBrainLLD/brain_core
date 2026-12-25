// A project's place at the account service, asked before the project is created (services/core/src/http/creationRoutes.ts), where the
// account port is on. THE SAME REQUEST ASKED AGAIN NAMES THE SAME PROJECT: its id and its incarnation are derived, by HMAC-SHA256 under the
// core's owner key with a label of its own, from who asks, the digest of the operation's key and the account named, never minted at random.
// A request whose answer was lost, or that failed once the place was given -- the masker away --, asks for that place again and not for a
// second one, which would count against the plan of whoever pays until the service drops the first. Nobody without the key can tell the id
// a request will make, nor the request an id came from.

import { Buffer } from 'node:buffer';
import { createHmac, createSecretKey, hkdfSync } from 'node:crypto';
import type { AccountProject, AccountsClient } from './client.ts';

/** The derivation's label, so that the owner key read for another use is another key. */
const LABEL = 'gb/1/project-registration';

/** What names a project before it is: its creator, the digest of the creation's Idempotency-Key, and the account it names, where it names one. */
export type RegistrationRequest = { readonly subject: string; readonly keyDigest: string; readonly account?: string };

export type ProjectRegistrar = Pick<AccountsClient, 'askPlace'> & {
    /** The project's id, prj_ and 24 lowercase hex, and its incarnation, a UUIDv4's form: the same for the same request. */
    identify(request: RegistrationRequest): AccountProject;
};

export function createProjectRegistrar(client: Pick<AccountsClient, 'askPlace'>, ownerKey: Uint8Array): ProjectRegistrar {
    const derived = createSecretKey(Buffer.from(hkdfSync('sha256', ownerKey, Buffer.alloc(0), LABEL, 32)));
    return Object.freeze({
        askPlace: client.askPlace,
        identify({ subject, keyDigest, account }: RegistrationRequest) {
            const digest = createHmac('sha256', derived).update(JSON.stringify([subject, keyDigest, account ?? null]), 'utf8').digest();
            const uuid = Buffer.from(digest.subarray(12, 28));
            // The version and the variant of a UUIDv4: 122 bits of the digest beside them.
            uuid[6] = (uuid[6]! & 0x0f) | 0x40;
            uuid[8] = (uuid[8]! & 0x3f) | 0x80;
            return { project: `prj_${digest.subarray(0, 12).toString('hex')}`, incarnation: uuid.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') };
        },
    });
}
