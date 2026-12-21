// The apps, the administrators and the API keys the suites present, written with SQL into a scratch database at the instants a suite says,
// as their writers write them (apps.ts, people.ts, delegation.ts): a key's row holds the digest of a bearer of gbk_ and 32 bytes from the
// CSPRNG (services/core/src/keys/apiKeys.ts), through the one derivation, beside the client's key it binds -- a P-256 key pair node:crypto
// makes, as an agent's client would, its private half kept for a suite to sign the request's proof with. What the verifier hands a route,
// the thumbprint a request's proof verified with, a repository's suite hands the statement itself: `proof` below, the statement's side
// alone. Its revocation and its replacement are SQL too (`revoke`, `replace`); a grant's end is the product's. Here, beside the scratch
// database, because a module that writes SQL belongs to the data layer (`orm-only-in-the-data-layer`, .dependency-cruiser.cjs).

import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { thumbprint } from '../../../../../packages/anchor/src/index.ts';
import { mintApiKeyBearer, proveApiKey, type ApiKeyOperation, type ApiKeyProof, type ClearPolicy } from '../../keys/apiKeys.ts';
import type { ClientKeyJwk } from '../../keys/clientKey.ts';
import { bearerSecretHash } from '../../bearer/bearerSecret.ts';
import { API_KEY_LIFETIME_DEFAULT_SECONDS } from '../../schema/identity-access.ts';
import type { ScratchDatabase } from './scratchDatabase.ts';

/** A client's key as an agent holds it: the public JWK a key's row binds, its thumbprint, and its private JWK, which signs its proofs. */
export type ClientKey = { readonly jwk: ClientKeyJwk; readonly thumbprint: string; readonly privateJwk: ClientKeyJwk & { readonly d: string } };

/** A new P-256 key pair, as a client generates one. */
export function newClientKey(): ClientKey {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const { kty, crv, x, y, d } = privateKey.export({ format: 'jwk' });
    const jwk = { kty, crv, x, y } as ClientKeyJwk;
    return Object.freeze({ jwk, thumbprint: thumbprint(jwk), privateJwk: Object.freeze({ ...jwk, d: d as string }) });
}

/** A key's id and an app's: the prefix and 24 lowercase hex from the CSPRNG, the shapes their CHECKs hold. */
export const newKeyId = (): string => `key_${randomBytes(12).toString('hex')}`;
export const newAppId = (): string => `app_${randomBytes(12).toString('hex')}`;

/** A digest of an operation no client named: a row a suite writes has its creation's operation, as every row the routes write has. */
const operationDigest = (): string => randomBytes(32).toString('hex');

/** What a key is written with; what is not given is the issuance's default. */
export type KeySpec = {
    readonly projectId: string;
    readonly appId: string;
    readonly heldBy: string;
    readonly spaceIds: readonly string[];
    /** The read cone, none unless given. */
    readonly readSpaceIds?: readonly string[];
    readonly operations?: readonly ApiKeyOperation[];
    readonly createdAt: Date;
    /** The key's end; the default lifetime after its creation unless given. */
    readonly expiresAt?: Date;
    readonly clearPolicy?: ClearPolicy;
    /** The read cone's level of the clear, 'forbidden' unless given. */
    readonly readClearPolicy?: ClearPolicy;
    readonly client?: ClientKey;
    readonly keyId?: string;
};

/** A key written: its id, its bearer -- the secret, which no row holds --, the client's key it binds, and its lineage. */
export type WrittenKey = {
    readonly keyId: string;
    readonly bearer: string;
    readonly client: ClientKey;
    readonly lineageId: string;
    readonly projectId: string;
    readonly appId: string;
    /** What the key's read takes under a verified proof: the digest of the bearer and the thumbprint of the client's key, at `at`. */
    proof(at: number): ApiKeyProof;
};

const ISO = (at: Date) => at.toISOString();

export function apiKeyWorld(scratch: Pick<ScratchDatabase, 'db'>) {
    const { db } = scratch;

    async function insert(spec: KeySpec, lineage: { readonly replaces: string; readonly kind: 'rotation' | 'adoption'; readonly lineageId: string } | null): Promise<WrittenKey> {
        const keyId = spec.keyId ?? newKeyId();
        const bearer = mintApiKeyBearer();
        const client = spec.client ?? newClientKey();
        const expiresAt = spec.expiresAt ?? new Date(spec.createdAt.getTime() + API_KEY_LIFETIME_DEFAULT_SECONDS * 1000);
        const lineageId = lineage?.lineageId ?? keyId;
        await db.execute(sql`INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint,
                space_ids, read_space_ids, operations, clear_policy, read_clear_policy, held_by, created_at, expires_at, replaces, replace_kind, lineage_id,
                idempotency_key_digest, request_fingerprint)
            VALUES (${keyId}, ${spec.projectId}, ${spec.appId}, ${bearerSecretHash(bearer)}, ${JSON.stringify(client.jwk)}::jsonb, ${client.thumbprint},
                ${sql.param([...spec.spaceIds])}::text[], ${sql.param([...(spec.readSpaceIds ?? [])])}::text[], ${sql.param([...(spec.operations ?? ['ingest', 'search'])])}::text[],
                ${spec.clearPolicy ?? 'on_request'}, ${spec.readClearPolicy ?? 'forbidden'}, ${spec.heldBy}, ${ISO(spec.createdAt)}::timestamptz, ${ISO(expiresAt)}::timestamptz,
                ${lineage?.replaces ?? null}, ${lineage?.kind ?? null}, ${lineageId}, ${operationDigest()}, ${operationDigest()})`);
        return Object.freeze({
            keyId, bearer, client, lineageId, projectId: spec.projectId, appId: spec.appId,
            proof(at: number) {
                const proof = proveApiKey(bearer, client.thumbprint, at);
                if (proof === null) throw new Error('a minted bearer and a thumbprint make a proof');
                return proof;
            },
        });
    }

    return {
        /** An administrator of the project by a live grant, given before every key a suite writes unless `at` says when, its account written if it is not. */
        async admin(projectId: string, subject: string, grantedBy: string, at = new Date(0)) {
            await db.execute(sql`INSERT INTO core.users (subject) VALUES (${subject}) ON CONFLICT DO NOTHING`);
            await db.execute(sql`INSERT INTO core.project_admins (project_id, subject, granted_by, granted_at) VALUES (${projectId}, ${subject}, ${grantedBy}, ${ISO(at)}::timestamptz)`);
        },
        /** An app of the project, with its level of the clear. */
        async app(projectId: string, options: { readonly appId?: string; readonly clearPolicy?: ClearPolicy } = {}): Promise<string> {
            const appId = options.appId ?? newAppId();
            await db.execute(sql`INSERT INTO core.apps (app_id, project_id, clear_policy, name, kind, created_by, idempotency_key_digest, request_fingerprint)
                VALUES (${appId}, ${projectId}, ${options.clearPolicy ?? 'on_request'}, ${'a suite\'s app'}, 'agent', ${'suite'}, ${operationDigest()}, ${operationDigest()})`);
            return appId;
        },
        /** An end user of the app, her row as the mint writes it: her id, of the form the server mints, unless one is given. */
        async endUser(projectId: string, appId: string, endUserId = `eu_${randomBytes(12).toString('hex')}`): Promise<string> {
            await db.execute(sql`INSERT INTO core.end_users (end_user_id, project_id, app_id, idempotency_key_digest) VALUES (${endUserId}, ${projectId}, ${appId}, ${operationDigest()})`);
            return endUserId;
        },
        /** A first key, its own lineage. */
        key(spec: KeySpec): Promise<WrittenKey> {
            return insert(spec, null);
        },
        /**
         * The heir of `old`, as a rotation or an adoption writes it: a new key of the same lineage, scope and app, and the
         * old one shortened to the overlap's end (a rotation) or revoked at `at` (an adoption), in one statement each.
         */
        async replace(old: WrittenKey, kind: 'rotation' | 'adoption', spec: Omit<KeySpec, 'projectId' | 'appId'>, oldEndsAt: Date): Promise<WrittenKey> {
            const heir = await insert({ ...spec, projectId: old.projectId, appId: old.appId }, { replaces: old.keyId, kind, lineageId: old.lineageId });
            if (kind === 'rotation') {
                await db.execute(sql`UPDATE core.api_keys SET expires_at = ${ISO(oldEndsAt)}::timestamptz WHERE key_id = ${old.keyId}`);
            } else {
                await db.execute(sql`UPDATE core.api_keys SET revoked_at = ${ISO(oldEndsAt)}::timestamptz WHERE key_id = ${old.keyId}`);
            }
            return heir;
        },
        /** The revocation of a key. */
        async revoke(keyId: string, at: Date) {
            await db.execute(sql`UPDATE core.api_keys SET revoked_at = ${ISO(at)}::timestamptz WHERE key_id = ${keyId}`);
        },
    };
}
