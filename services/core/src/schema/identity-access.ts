// identity-access — part of the schema, which is the source.
// Edit the tables here, then run ./tools/emit-ddl: services/core/db/ddl.sql is their
// rendering, and gate 15 refuses a DDL that is not.

import { bigint, boolean, check, foreignKey, index, integer, jsonb, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { BearerSecretHash } from '../bearer/bearerSecret.ts';
import { ACTOR_KINDS, actorKindIn, bytea, elementsMatch, holds, notBlank, SPACE_ID, type ElementGrammar } from './columns.ts';
import { listCheck } from './lists.ts';
import { CLEAR_LEVELS, HOST_APPROVALS } from './policy.ts';
import { core } from './schemas.ts';
import { clusters } from './core-hierarchy.ts';
import { MASKING_SWITCHABLE, projects } from './core-hierarchy.ts';
import { users } from './core-hierarchy.ts';
/** The longest an API key may live, in seconds: a year. api_keys_lifetime_chk is written from it. */
export const API_KEY_LIFETIME_MAX_SECONDS = 31_536_000;

/** An API key's lifetime when its issuer names none: 90 days. */
export const API_KEY_LIFETIME_DEFAULT_SECONDS = 7_776_000;

/** What an API key may do: the data plane's operations alone (packages/surface/src/schemas/common.ts, Operation). */
export const API_KEY_OPERATIONS = ['ingest', 'search', 'chat', 'history'] as const;

/** The most Spaces one key may name, in each cone and in both together, a Space of both counted once: the read scope's bound (MAX_READ_SCOPE_SPACES). */
export const API_KEY_SPACES_MAX = 50;

/**
 * A column of a client's public key holds a P-256 public key and nothing else, the four members present: IS TRUE, since a
 * member absent makes its test NULL, which a CHECK lets pass: no private part, no member a client chose (RFC 7517), each
 * coordinate 32 bytes in base64url. One copy, for an API key's and a session's.
 */
const isClientKeyJwk = (column: string) => sql.raw(`(pg_catalog.jsonb_typeof(${column}) = 'object' AND (${column} - ARRAY['kty', 'crv', 'x', 'y']) = '{}'::jsonb AND ${column} ->> 'kty' = 'EC' AND ${column} ->> 'crv' = 'P-256' AND pg_catalog.jsonb_typeof(${column} -> 'x') = 'string' AND pg_catalog.jsonb_typeof(${column} -> 'y') = 'string' AND (${column} ->> 'x') ~ '^[A-Za-z0-9_-]{43}$' AND (${column} ->> 'y') ~ '^[A-Za-z0-9_-]{43}$') IS TRUE`);

/** A thumbprint is the RFC 7638 thumbprint of its key's JWK, derived here: a row cannot bind one key's thumbprint to another key, nor any to a JWK whose coordinates are missing (IS TRUE: their NULL would pass). */
const isThumbprintOf = (thumbprint: string, column: string) => sql.raw(`(${thumbprint} = pg_catalog.rtrim(pg_catalog.translate(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('{"crv":"P-256","kty":"EC","x":"' || (${column} ->> 'x') || '","y":"' || (${column} ->> 'y') || '"}', 'UTF8')), 'base64'), '+/', '-_'), '=')) IS TRUE`);

import { KEY_ID } from './columns.ts';

export { KEY_ID };

/**
 * The policy of the clear, at the level of an app or of a key, as at a project's exit switch (policy.ts): requested per call and allowed,
 * or forbidden. Only narrows: the intersection of the levels, an mcp_client app's host approval among them, is what a credential may ask for.
 */
const CLEAR_POLICIES = `(${CLEAR_LEVELS.map((level) => `'${level}'`).join(',')})`;

/** What an app is: an agent's, or an MCP host's client, named by its Client ID Metadata Document. apps_kind_chk is written from it. */
export const APP_KINDS = ['agent', 'mcp_client'] as const;

/** The longest an app's name may be, in characters: the surface's App.name, max(100). apps_name_chk is written from it. */
export const APP_NAME_MAX = 100;

/** The longest an MCP client's id may be, in characters: a URL of its Client ID Metadata Document. apps_mcp_client_id_chk is written from it. */
export const APP_MCP_CLIENT_ID_MAX = 2_048;

/** The longest a key's name may be, in characters: the surface's ApiKey.name, max(100). api_keys_name_chk is written from it. */
export const API_KEY_NAME_MAX = 100;

/** The digest of an operation's Idempotency-Key or of its request, 64 lowercase hex: the shape the CHECKs of the rows that keep one hold. */
const OPERATION_DIGEST = '^[a-f0-9]{64}$';

/**
 * An app of a project: the third level of the policy an API key reads, and the namespace its keys read and write in
 * (packages/kernel-authorization/src/memoryRead.ts, delegatedNamespace). A deleted app is a tombstone and its keys hold nowhere
 * (services/core/src/repositories/apiKeys.ts): the row stays, so that its namespace is never minted again and a lineage still names an app.
 */
export const apps = core.table("apps", {
    appId: holds('id', text("app_id")).notNull().primaryKey(), // PK. 'app_' and 24 lowercase hex from a CSPRNG, minted by its creation; the namespace of the app's rows is its kind and this id.
    projectId: holds('id', text("project_id")).notNull(), // FK projects ON DELETE CASCADE: an app is a project's.
    clearPolicy: holds('closed', text("clear_policy")).notNull().default("on_request"), // The app's level of the clear: 'on_request', the default, or 'forbidden'.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the app was registered.
    name: holds('written', text("name")).notNull(), // A label its administrator gives, for the console and the listing; never read by a decision. No default, so a writer that forgets it fails.
    kind: holds('closed', text("kind")).notNull(), // APP_KINDS: 'agent', or 'mcp_client', an MCP host's client. Not an actor's kind: a column named kind, which the _kind convention does not reach (services/core/src/schema/actorKinds.test.ts).
    mcpClientId: holds('written', text("mcp_client_id")), // For an mcp_client alone: the https URL of its Client ID Metadata Document, which the hosted MCP's authorization server reads.
    requestsPerMinute: integer("requests_per_minute"), // The app's limit of requests a minute, when its administrator sets one: its keys' requests at the core's (http/credentialLimits.ts, takeApp), in the process of the core the deployment's front sends its project's requests to (the current credential's, which names none, in its key's), but a feed's poll answered early, before its pause, which takes the feed's class alone, a wait that confirms no right (http/feedRoute.ts); its hosts' at the edge's; none, the credential's own limits alone.
    clearApproval: holds('closed', text("clear_approval")), // For an mcp_client alone: HOST_APPROVALS, 'unverified' from its registration until an administrator approves its host for the clear, each change with its audit line; read by the hosted MCP's search admission (repositories/edgeAdmission.ts, hostAppsIn).
    revision: integer("revision").notNull().default(1), // Its revision, 1 at its creation and one more at each update: what an update names in If-Match (412 revision_mismatch for another).
    createdBy: holds('account', text("created_by")).notNull(), // The subject whose administrator's session created it: the actor its creation's operation is unique for (apps_operation_uq). No FK, as project_admins.granted_by has none: provenance outlives the account.
    idempotencyKeyDigest: holds('digest', text("idempotency_key_digest")).notNull(), // The SHA-256 of the creation's Idempotency-Key, never the key: with created_by, its operation, so that the same creation asked again answers the same app.
    requestFingerprint: holds('digest', text("request_fingerprint")).notNull(), // The SHA-256 of what shapes the creation (services/core/src/http/administrationOperation.ts): whether a creation naming the operation again is the same request, or 422 idempotency_key_reused.
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'date' }), // Its tombstone: an app removed, its keys revoked in the same statement. Never cleared.
    deletedBy: holds('account', text("deleted_by")), // The subject that removed it; paired with deleted_at by CHECK.
}, (t) => [
    foreignKey({
        name: "apps_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // An app dies with its project, and its keys with it.
    uniqueIndex("apps_project_app_uk").on(t.projectId, t.appId), // Leads the FK; the target of api_keys_app_fk, which so holds a key's app to the key's project; and the listing's keyset, by app_id within the project.
    uniqueIndex("apps_operation_uq").on(t.createdBy, t.idempotencyKeyDigest), // One app an operation: the same creation asked again names the app it created, for as long as the row is kept, the request's fingerprint compared.
    check("apps_app_id_format_chk", sql`app_id ~ '^app_[a-f0-9]{24}$'`), // The kernel's APP_ID_FORMAT (packages/kernel-authorization/src/memoryRead.ts), which holds no '/'.
    check("apps_clear_policy_chk", sql.raw(`clear_policy IN ${CLEAR_POLICIES}`)), // The two levels a policy has.
    check("apps_name_chk", sql.raw(`pg_catalog.char_length(name) BETWEEN 1 AND ${APP_NAME_MAX}`)), // APP_NAME_MAX, written from it.
    check("apps_kind_chk", sql.raw(`kind IN (${APP_KINDS.map((kind) => `'${kind}'`).join(', ')}) AND (kind = 'mcp_client') = (mcp_client_id IS NOT NULL)`)), // APP_KINDS, written from it; an MCP client's id exactly for an mcp_client.
    check("apps_mcp_client_id_chk", sql.raw(`mcp_client_id IS NULL OR (mcp_client_id ~ '^https://[!-~]+$' AND pg_catalog.char_length(mcp_client_id) <= ${APP_MCP_CLIENT_ID_MAX})`)), // An https URL of printable ASCII, APP_MCP_CLIENT_ID_MAX at most, written from it.
    check("apps_requests_per_minute_chk", sql`requests_per_minute IS NULL OR requests_per_minute >= 1`), // The surface's App.limits.requestsPerMinute, min(1).
    check("apps_clear_approval_chk", sql.raw(`(kind = 'mcp_client') = (clear_approval IS NOT NULL) AND clear_approval IN (${HOST_APPROVALS.map((approval) => `'${approval}'`).join(',')})`)), // An approval exactly for an mcp_client, HOST_APPROVALS, written from it.
    check("apps_revision_chk", sql`revision >= 1`), // 1 at the creation, and up.
    check("apps_created_by_chk", notBlank('created_by')), // The identity port's own rule for a subject, as project_admins' subject holds it.
    check("apps_operation_chk", sql.raw(`idempotency_key_digest ~ '${OPERATION_DIGEST}' AND request_fingerprint ~ '${OPERATION_DIGEST}'`)), // Two SHA-256 digests, in lowercase hex.
    check("apps_tombstone_chk", sql`(deleted_at IS NULL) = (deleted_by IS NULL) AND (deleted_at IS NULL OR deleted_at >= created_at)`), // The tombstone and who wrote it, one fact, never before the creation.
]);

/**
 * An API key: the second credential, an app's, bound to a client's key, scoped to a project, its Spaces and its operations, held by the
 * administrator who issued it, stored as its secret's hash alone. Read by its digest in the statement every request makes anyway, at a
 * job's commit FOR SHARE, last (apiKeys.ts); written by the delegation.
 */
export const apiKeys = core.table("api_keys", {
    keyId: holds('id', text("key_id")).notNull().primaryKey(), // PK. 'key_' and 24 lowercase hex from a CSPRNG: the actor's id an audit line names, never a secret.
    projectId: holds('id', text("project_id")).notNull(), // The project the key is scoped to, never a header's: half of the FK to its app.
    appId: holds('id', text("app_id")).notNull(), // The app the key is one of: its namespace and the third level of its policy. FK (project_id, app_id) -> apps.
    tokenHash: holds('digest', text("token_hash")).$type<BearerSecretHash>().notNull(), // SHA-256 of the key's bearer, gbk_ and the secret, the one derivation (services/core/src/bearer/bearerSecret.ts); the bearer is shown once, at the issuance, and never stored. Typed as what only that derivation returns.
    clientKeyJwk: holds('written', jsonb("client_key_jwk")).notNull(), // The public key of the client the key is bound to, a P-256 JWK without its private part: a request with the key holds only with a proof of it.
    clientKeyThumbprint: holds('digest', text("client_key_thumbprint")).notNull(), // The RFC 7638 thumbprint of client_key_jwk, written by the CHECK's own derivation: what a request's proof is compared with, in memory, once the key is read by its digest.
    spaceIds: holds('id', text("space_ids").array()).notNull(), // The write cone: the Spaces the key writes in and reads its own rows in, 1 to 50, each once; a write is held inside these by the write gate.
    readSpaceIds: holds('id', text("read_space_ids").array()).notNull().default(sql`'{}'::text[]`), // The read cone: the Spaces where the key also reads what others published, each once, never a write; with the write cone, 50 at most, a Space of both counted once.
    operations: holds('closed', text("operations").array()).notNull(), // What the key may do, among API_KEY_OPERATIONS, each once: the data plane's alone; a key issues no key, app or policy.
    clearPolicy: holds('closed', text("clear_policy")).notNull().default("on_request"), // The issuer's level of the clear for this key, which only narrows the app's and the project's.
    readClearPolicy: holds('closed', text("read_clear_policy")).notNull().default("forbidden"), // The issuer's level of the clear for the rows the read cone reads of others, 'forbidden' unless given: it only narrows the key's.
    name: holds('written', text("name")), // A label the issuer gives, for the console and the listing; never read by a decision.
    heldBy: holds('account', text("held_by")).notNull(), // The subject who issued the key and holds it: a key never changes hands, an adoption issues a new one. The key holds while this subject owns the project, or administers it by a grant given no later than the key was made, and is not barred.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull(), // The issuance's instant, on the issuer's clock, or the holder's grant's where that is later; no default, so a writer that forgets it fails.
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(), // The key's end, required: a year at most after its creation; a rotation shortens the key it replaces to the end of their overlap, or revokes it where that comes before its creation.
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'date' }), // Set by a revocation; a revoked key stays revoked, and is kept, never deleted by it.
    replaces: holds('id', text("replaces")), // The key this one replaced, by a rotation or an adoption, of the same app; once only (api_keys_replaces_uq).
    replaceKind: holds('closed', text("replace_kind")), // 'rotation' or 'adoption', exactly when replaces is set.
    lineageId: holds('id', text("lineage_id")).notNull(), // The first key of the chain of rotations and adoptions: the actor of the lineage's jobs, so that a key's heir reads them and finds a job its predecessor's operation named.
    idempotencyKeyDigest: holds('digest', text("idempotency_key_digest")).notNull(), // The SHA-256 of the Idempotency-Key of the operation that made the key -- an issue, a rotation or an adoption --, never the key: with held_by, the subject whose session asked, its operation, so that the same operation asked again answers the same 201, without the secret.
    requestFingerprint: holds('digest', text("request_fingerprint")).notNull(), // The SHA-256 of what shapes that operation (services/core/src/http/administrationOperation.ts): whether an operation naming the key again is the same request, or 422 idempotency_key_reused.
}, (t) => [
    foreignKey({
        name: "api_keys_app_fk",
        columns: [t.projectId, t.appId],
        foreignColumns: [apps.projectId, apps.appId],
    }).onDelete('cascade'), // A key dies with its app, and with the app's project.
    foreignKey({
        name: "api_keys_replaces_fk",
        columns: [t.projectId, t.appId, t.replaces, t.lineageId],
        foreignColumns: [t.projectId, t.appId, t.keyId, t.lineageId],
    }).onDelete('cascade'), // The key replaced is of the same project and app, and of the lineage its heir names: an heir inherits its predecessor's lineage. Deleted only with them, the chain after the key it starts from.
    foreignKey({
        name: "api_keys_lineage_fk",
        columns: [t.projectId, t.appId, t.lineageId],
        foreignColumns: [t.projectId, t.appId, t.keyId],
    }).onDelete('cascade'), // The lineage's first key is of the same project and app, the first key itself for a key that replaced none. Kept beside api_keys_replaces_fk, which implies it only along a chain that starts at a first key: a chain closed on itself in one statement has none, and is the writer's to refuse.
    foreignKey({
        name: "api_keys_held_by_fk",
        columns: [t.heldBy],
        foreignColumns: [users.subject],
    }).onDelete('restrict'), // An administrator is an account that exists (project_admins_subject_fk holds the same).
    uniqueIndex("api_keys_token_hash_uk").on(t.tokenHash), // The lookup of every request with a key: its bearer's digest to its row, an index probe.
    uniqueIndex("api_keys_app_key_uk").on(t.projectId, t.appId, t.keyId), // Leads api_keys_app_fk; the target of api_keys_lineage_fk, which holds a lineage to a key of the app.
    uniqueIndex("api_keys_app_key_lineage_uk").on(t.projectId, t.appId, t.keyId, t.lineageId), // The target of api_keys_replaces_fk, which holds an heir to its predecessor's app and lineage.
    uniqueIndex("api_keys_replaces_uq").on(t.replaces).where(sql`replaces IS NOT NULL`), // A key is replaced once: two rotations at once, or a rotation and an adoption, leave one heir.
    uniqueIndex("api_keys_operation_uq").on(t.heldBy, t.idempotencyKeyDigest), // One key an operation: the same issue, rotation or adoption asked again names the key it made, for as long as the row is kept -- a revoked key is kept --, the request's fingerprint compared.
    index("api_keys_project_held_by_idx").on(t.projectId, t.heldBy, t.createdAt), // The keys a subject holds in a project, which a revocation of them reads, and the last of them, one entry, which the end of their grant is written past (grantGivenAgain.test.ts).
    index("api_keys_held_by_idx").on(t.heldBy), // Leads api_keys_held_by_fk; a bar revokes the keys a subject holds in every project.
    index("api_keys_lineage_idx").on(t.projectId, t.appId, t.lineageId), // Leads api_keys_lineage_fk.
    index("api_keys_replaces_idx").on(t.projectId, t.appId, t.replaces).where(sql`replaces IS NOT NULL`), // Leads api_keys_replaces_fk.
    check("api_keys_key_id_format_chk", sql.raw(`key_id ~ '^${KEY_ID}$'`)), // KEY_ID, written from it.
    check("api_keys_token_hash_format_chk", sql`token_hash ~ '^[a-f0-9]{64}$'`), // A digest's shape, which a bearer of gbk_ and 43 base64url characters stored in clear cannot take.
    check("api_keys_client_key_jwk_chk", isClientKeyJwk('client_key_jwk')), // A P-256 public key and nothing else (isClientKeyJwk).
    check("api_keys_client_key_thumbprint_chk", isThumbprintOf('client_key_thumbprint', 'client_key_jwk')), // The key's own thumbprint, derived here (isThumbprintOf).
    check("api_keys_space_ids_chk", sql`pg_catalog.cardinality(space_ids) BETWEEN 1 AND ${sql.raw(String(API_KEY_SPACES_MAX))} AND core.all_distinct(space_ids) AND ${elementsMatch('space_ids', SPACE_ID)}`), // 1 to API_KEY_SPACES_MAX, written from it, each once, each a Space's id (clusters_cluster_id_format).
    check("api_keys_read_space_ids_chk", sql`pg_catalog.cardinality(read_space_ids) <= ${sql.raw(String(API_KEY_SPACES_MAX))} AND core.all_distinct(read_space_ids) AND ${elementsMatch('read_space_ids', SPACE_ID)}`), // None to API_KEY_SPACES_MAX, written from it, each once, each a Space's id.
    check("api_keys_spaces_within_chk", sql`core.distinct_within(space_ids || read_space_ids, ${sql.raw(String(API_KEY_SPACES_MAX))})`), // Both cones, API_KEY_SPACES_MAX at most, a Space of both once; named after both lists' rules, so that their own refuse first.
    check("api_keys_operations_chk", sql.raw(`pg_catalog.cardinality(operations) BETWEEN 1 AND ${API_KEY_OPERATIONS.length} AND core.all_distinct(operations) AND operations <@ ARRAY[${API_KEY_OPERATIONS.map((o) => `'${o}'`).join(', ')}]::text[]`)), // API_KEY_OPERATIONS, written from it, each once.
    check("api_keys_clear_policy_chk", sql.raw(`clear_policy IN ${CLEAR_POLICIES}`)), // The two levels a policy has.
    check("api_keys_read_clear_policy_chk", sql.raw(`read_clear_policy IN ${CLEAR_POLICIES}`)), // The two levels a policy has.
    check("api_keys_name_chk", sql.raw(`name IS NULL OR pg_catalog.char_length(name) BETWEEN 1 AND ${API_KEY_NAME_MAX}`)), // API_KEY_NAME_MAX, written from it.
    check("api_keys_held_by_chk", notBlank('held_by')), // The identity port's own rule for a subject, as project_admins' subject holds it.
    check("api_keys_lifetime_chk", sql.raw(`expires_at > created_at AND expires_at <= created_at + interval '${API_KEY_LIFETIME_MAX_SECONDS} seconds'`)), // API_KEY_LIFETIME_MAX_SECONDS, written from it: a key ends, a year after its creation at the latest.
    check("api_keys_revoked_at_chk", sql`revoked_at IS NULL OR revoked_at >= created_at`), // A revocation cannot predate the issuance it ends.
    check("api_keys_replace_chk", sql`(replaces IS NULL) = (replace_kind IS NULL) AND (replace_kind IS NULL OR replace_kind IN ('rotation','adoption')) AND (replaces IS NULL) = (lineage_id = key_id) AND replaces IS DISTINCT FROM key_id`), // A first key is its own lineage; a rotation or an adoption names the key it replaces, never itself, and inherits a lineage of another key.
    check("api_keys_operation_chk", sql.raw(`idempotency_key_digest ~ '${OPERATION_DIGEST}' AND request_fingerprint ~ '${OPERATION_DIGEST}'`)), // Two SHA-256 digests, in lowercase hex.
    listCheck(t.spaceIds), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.readSpaceIds), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
    listCheck(t.operations), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
]);

/**
 * The longest a session may live, in seconds: 12 hours. The session layer refuses a longer lifetime when it is
 * configured, and authentication_sessions_lifetime_chk refuses a row that outlives it whoever writes it.
 */
export const AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS = 43_200;

/**
 * What a session is minted for: 'data', the data plane's ordinary session, or 'admin', the administrator's, minted apart by an
 * exchange that asks for it, short, and the only one an administration write takes. authentication_sessions_use_chk is written from it.
 */
export const SESSION_USES = ['data', 'admin'] as const;

/**
 * The longest an administrator's session may live, in seconds: 15 minutes, provisional. The session layer mints
 * none longer, and authentication_sessions_use_chk refuses a row that outlives it whoever writes it.
 */
export const ADMIN_SESSION_LIFETIME_MAX_SECONDS = 900;

/**
 * The longest an edge credential may live, in seconds: 15 minutes, provisional. An unbound row of authentication_sessions lives no
 * longer, whoever writes it (authentication_sessions_edge_chk, written from it), and a session's child never outlives its mother,
 * which its mint reads.
 */
export const EDGE_CREDENTIAL_LIFETIME_SECONDS = 900;

/**
 * The audiences of an edge credential: 'edge-rest', the REST edge's, a bound session's child minted by POST /v1/edge-tokens;
 * 'edge-mcp', the hosted MCP's, minted by the authorization server for a family. Every edge route admits its own alone.
 */
export const EDGE_AUDIENCES = ['edge-rest', 'edge-mcp'] as const;

/**
 * The class of a grant's redirect, fixed at its authorization and never changed inside its family: 'https', a redirect over HTTPS on
 * the host of the client's id; 'loopback', one to this machine's loopback, which any program of the machine may receive.
 */
export const REDIRECT_CLASSES = ['https', 'loopback'] as const;

/** Why a family was closed: a refresh presented again, a revocation of the subject's sessions, a bar, a compromise's closure, its inactivity, its life. */
export const FAMILY_CLOSURES = ['reuse', 'revoked', 'barred', 'compromise', 'inactive', 'expired'] as const;

/** How long a family may go without a renewal, in seconds: a day, provisional, to be fixed with the final benchmark. */
export const REFRESH_FAMILY_INACTIVITY_SECONDS = 86_400;

/** The longest a family may live, in seconds, whatever its use: seven days, provisional, to be fixed with the final benchmark. */
export const REFRESH_FAMILY_LIFETIME_SECONDS = 604_800;

/**
 * One grant a person made to an MCP host, which the host renews without the person for days and no other table holds: its subject,
 * client, redirect class, resource and scope, which no statement updates, and its life. Its refresh tokens rotate at every use, one
 * presented again closes it, and every gbe_ it mints holds while it is open (edgeCredential.ts).
 */
export const oauthRefreshFamilies = core.table("oauth_refresh_families", {
    refreshFamilyId: uuid("refresh_family_id").notNull().primaryKey().default(sql`gen_random_uuid()`), // PK. The family's id, no secret: what its refresh tokens and its edge credentials name.
    subject: holds('account', text("subject")).notNull(), // The OIDC subject the provider verified at the authorization, as a session stores it, and the only identity the family vouches for.
    clientId: holds('written', text("client_id")).notNull(), // The client's id, the https URL of its Client ID Metadata Document, exactly as the authorization named it: a refresh presented with another is refused.
    redirectClass: holds('closed', text("redirect_class")).notNull(), // REDIRECT_CLASSES: the class of the redirect the grant was authorized with, which a document changed after promotes nothing.
    resource: holds('closed', text("resource")).notNull(), // The hosted MCP's URI the grant is for (RFC 8707): the audience of every credential it mints.
    scope: holds('closed', text("scope")).notNull(), // The scope granted, as the token answers it.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull(), // The grant's instant, on the authorization server's clock, which a test owns; no default, so a writer that forgets it fails.
    renewedAt: timestamp("renewed_at", { withTimezone: true, mode: 'date' }).notNull(), // The last renewal, or the grant's instant: where the inactivity is counted from.
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(), // The family's last instant, whatever its use: created_at plus REFRESH_FAMILY_LIFETIME_SECONDS at most.
    closedAt: timestamp("closed_at", { withTimezone: true, mode: 'date' }), // When the family was closed, by a reuse or a killer; a closed family is kept, never deleted by its closure.
    closedReason: holds('closed', text("closed_reason")), // FAMILY_CLOSURES: why, set exactly with closed_at.
}, (t) => [
    index("oauth_refresh_families_subject_idx").on(t.subject), // The closure of every family of a subject: a bar, a revocation of the subject's sessions, a compromise's closure; and the deletion of an erased account's.
    index("oauth_refresh_families_expires_at_idx").on(t.expiresAt), // The sweep's read, the families past their end the oldest first, and their tokens by them: a range of it (repositories/signInSweep.ts).
    check("oauth_refresh_families_subject_chk", notBlank('subject')), // The identity port's own rule for a subject, as authentication_sessions_subject_chk holds it.
    check("oauth_refresh_families_client_id_chk", sql.raw(`client_id ~ '^https://[!-~]+$' AND pg_catalog.char_length(client_id) <= ${APP_MCP_CLIENT_ID_MAX}`)), // An https URL of printable ASCII, APP_MCP_CLIENT_ID_MAX at most, as an app's MCP client's id.
    check("oauth_refresh_families_redirect_class_chk", sql.raw(`redirect_class IN (${REDIRECT_CLASSES.map((c) => `'${c}'`).join(', ')})`)), // REDIRECT_CLASSES, written from it.
    check("oauth_refresh_families_resource_chk", sql`resource ~ '^https://[!-~]+$'`), // An https URI of printable ASCII.
    check("oauth_refresh_families_lifetime_chk", sql.raw(`renewed_at >= created_at AND expires_at > created_at AND expires_at <= created_at + interval '${REFRESH_FAMILY_LIFETIME_SECONDS} seconds'`)), // REFRESH_FAMILY_LIFETIME_SECONDS, written from it; no renewal before the grant.
    check("oauth_refresh_families_closed_chk", sql.raw(`(closed_at IS NULL) = (closed_reason IS NULL) AND (closed_reason IS NULL OR closed_reason IN (${FAMILY_CLOSURES.map((c) => `'${c}'`).join(', ')})) AND (closed_at IS NULL OR closed_at >= created_at)`)), // FAMILY_CLOSURES, written from it: a closure and its reason, one fact, never before the grant.
]);

/** How long an authorization may stay in flight, in seconds, from its request to its consent: ten minutes, provisional. */
export const OAUTH_AUTHORIZATION_LIFETIME_SECONDS = 600;

/** How long an authorization code lives, in seconds: a minute, provisional (OAuth 2.1 asks for a short one, ten minutes at most). */
export const OAUTH_CODE_LIFETIME_SECONDS = 60;

/** The longest a client's name may be, in characters, as its metadata document names it and the consent page shows it. */
export const OAUTH_CLIENT_NAME_MAX = 200;

/** The longest a redirect URI may be, in characters. */
export const OAUTH_REDIRECT_URI_MAX = 2_048;

/**
 * The form of a redirect URI a row holds: http or https in lower case, then printable ASCII, no space. Both CHECKs on a redirect are
 * written from it and OAUTH_REDIRECT_URI_MAX, and the authorization endpoint holds a presented one to both before it classes it
 * (services/core/src/oauth/redirects.ts): a row holds the string, where a URL parser reads `HTTPS://` as https and drops a tab.
 */
export const OAUTH_REDIRECT_URI_FORM = '^https?://[!-~]+$';

/** A digest this server keeps of a secret it handed out, 64 lowercase hex: the shape every `_hash` of the authorization server's tables holds. */
const SECRET_DIGEST = '^[a-f0-9]{64}$';

/** 32 bytes in base64url, unpadded: a PKCE challenge or verifier, and the nonce of a sign-in at the provider. */
const BASE64URL_32 = '^[A-Za-z0-9_-]{43}$';

/**
 * One authorization in flight, from a client's GET /oauth/authorize to the person's decision: what the client asked, as the code an approval
 * mints copies it, never its `state`, which the browser's cookie carries; this server's own sign-in at the provider; the consent page's digests.
 * Its life is the person's, OAUTH_AUTHORIZATION_LIFETIME_SECONDS; past it the worker's sweep takes it.
 */
export const oauthAuthorizations = core.table("oauth_authorizations", {
    authorizationId: uuid("authorization_id").notNull().primaryKey().default(sql`gen_random_uuid()`), // PK. The flow's id, no secret.
    stateHash: holds('digest', text("state_hash")).notNull(), // The SHA-256 of the state this server sent the provider, never the state: what the provider's return names the flow by, once.
    clientId: holds('written', text("client_id")).notNull(), // The client's id, the https URL of its metadata document, exactly as the request named it.
    clientName: holds('written', text("client_name")).notNull(), // The client's name, as its document said it at this request: what the consent page shows, never as verified.
    redirectUri: holds('written', text("redirect_uri")).notNull(), // The redirect the request named, as it named it, matched against the document's: where the code goes, and what the token request presents again.
    redirectClass: holds('closed', text("redirect_class")).notNull(), // REDIRECT_CLASSES: the class of that redirect, which the code and the family it makes keep.
    resource: holds('closed', text("resource")).notNull(), // The hosted MCP's URI, as this server is configured with it: the audience of what the flow mints.
    scope: holds('closed', text("scope")).notNull(), // The scope granted.
    codeChallenge: holds('digest', text("code_challenge")).notNull(), // The client's PKCE challenge, S256: what its code's verifier is held to.
    providerCodeVerifier: holds('secret', text("provider_code_verifier")).notNull(), // This server's own PKCE verifier at the provider, for this flow alone: the provider's code is exchanged with it once, at the return.
    providerNonce: holds('secret', text("provider_nonce")).notNull(), // The nonce of this server's sign-in at the provider, which the ID token must carry.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull(), // The request's instant, on the server's clock, which a test owns.
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(), // The flow's last instant: created_at plus OAUTH_AUTHORIZATION_LIFETIME_SECONDS at most.
    returnedAt: timestamp("returned_at", { withTimezone: true, mode: 'date' }), // When the provider sent the person back: the state taken by that return's request, and by another only once that request's whole life has passed with no sign-in (authorizationServer.ts, takeProviderReturn).
    subject: holds('account', text("subject")), // The OIDC subject the provider signed in, its ID token verified by the port; set with signed_in_at.
    signedInAt: timestamp("signed_in_at", { withTimezone: true, mode: 'date' }), // When the sign-in was verified and the consent page served.
    consentTokenHash: holds('digest', text("consent_token_hash")), // The SHA-256 of the consent page's token, which its form posts: the flow the approval is for.
    consentCookieHash: holds('digest', text("consent_cookie_hash")), // The SHA-256 of the consent page's cookie, SameSite=Strict, which the approval's POST must carry beside the token: no other site's page posts it.
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: 'date' }), // When the person approved or denied: the flow ended, its code minted on an approval.
    logoutOrder: bigint("logout_order", { mode: 'number' }).notNull(), // The logout clock as the request's INSERT read it, before the provider was asked: the order of the attempt, which its code copies and its mint compares with its subject's epoch (logout_epochs).
}, (t) => [
    uniqueIndex("oauth_authorizations_state_uk").on(t.stateHash), // The provider's return: the flow by its state's digest, an index probe.
    uniqueIndex("oauth_authorizations_consent_uk").on(t.consentTokenHash), // The consent's POST: the flow by its page's token's digest.
    index("oauth_authorizations_expires_at_idx").on(t.expiresAt), // The sweep's read, the flows past their end the oldest first: a range of it (repositories/signInSweep.ts).
    check("oauth_authorizations_digest_chk", sql.raw(`state_hash ~ '${SECRET_DIGEST}' AND (consent_token_hash IS NULL OR consent_token_hash ~ '${SECRET_DIGEST}') AND (consent_cookie_hash IS NULL OR consent_cookie_hash ~ '${SECRET_DIGEST}')`)), // Digests, in lowercase hex.
    check("oauth_authorizations_pkce_chk", sql.raw(`code_challenge ~ '${BASE64URL_32}' AND provider_code_verifier ~ '${BASE64URL_32}' AND provider_nonce ~ '${BASE64URL_32}'`)), // An S256 challenge, a verifier and a nonce of 32 bytes each.
    check("oauth_authorizations_client_id_chk", sql.raw(`client_id ~ '^https://[!-~]+$' AND pg_catalog.char_length(client_id) <= ${APP_MCP_CLIENT_ID_MAX}`)), // As an app's MCP client's id.
    check("oauth_authorizations_client_name_chk", sql.raw(`pg_catalog.char_length(client_name) BETWEEN 1 AND ${OAUTH_CLIENT_NAME_MAX} AND client_name !~ '[[:cntrl:]]'`)), // OAUTH_CLIENT_NAME_MAX, written from it, and no control character.
    check("oauth_authorizations_redirect_chk", sql.raw(`redirect_uri ~ '${OAUTH_REDIRECT_URI_FORM}' AND pg_catalog.char_length(redirect_uri) <= ${OAUTH_REDIRECT_URI_MAX} AND redirect_class IN (${REDIRECT_CLASSES.map((c) => `'${c}'`).join(', ')}) AND (redirect_class = 'https') = (redirect_uri ~ '^https://')`)), // OAUTH_REDIRECT_URI_FORM, OAUTH_REDIRECT_URI_MAX and REDIRECT_CLASSES, written from them: an https redirect is of its class, a loopback one is http.
    check("oauth_authorizations_resource_chk", sql`resource ~ '^https://[!-~]+$' AND scope ~ '^[!-~]+( [!-~]+)*$'`), // An https URI of printable ASCII; a scope of printable words.
    check("oauth_authorizations_subject_chk", notBlank('subject')), // The identity port's own rule for a subject.
    check("oauth_authorizations_lifetime_chk", sql.raw(`expires_at > created_at AND expires_at <= created_at + interval '${OAUTH_AUTHORIZATION_LIFETIME_SECONDS} seconds'`)), // OAUTH_AUTHORIZATION_LIFETIME_SECONDS, written from it.
    check("oauth_authorizations_logout_order_chk", sql`logout_order >= 0`), // A value of the logout clock, which starts at 0.
    check("oauth_authorizations_steps_chk", sql`(signed_in_at IS NULL) = (subject IS NULL) AND (signed_in_at IS NULL) = (consent_token_hash IS NULL) AND (signed_in_at IS NULL) = (consent_cookie_hash IS NULL)
        AND (returned_at IS NULL OR returned_at >= created_at) AND (signed_in_at IS NULL OR (returned_at IS NOT NULL AND signed_in_at >= returned_at))
        AND (decided_at IS NULL OR (signed_in_at IS NOT NULL AND decided_at >= signed_in_at))`), // The flow's steps in their order: the return, the sign-in with its subject and the page's two digests, the decision.
]);

/**
 * An authorization code (OAuth 2.1, 4.1), stored as its digest alone: a person's approval handed to its client once, which no other
 * table holds, bound to the client, its redirect, its PKCE challenge and its resource; kept once redeemed, with the family it made, so
 * that its replay closes that family (OAuth 2.1, 4.1.3; repositories/authorizationServer.test.ts).
 */
export const oauthCodes = core.table("oauth_codes", {
    codeHash: holds('digest', text("code_hash")).notNull().primaryKey(), // PK. The SHA-256 of the code, never the code: the redemption's lookup.
    subject: holds('account', text("subject")).notNull(), // The subject the provider signed in, who approved.
    clientId: holds('written', text("client_id")).notNull(), // The client it was issued to, exactly: a redemption by another is refused.
    redirectUri: holds('written', text("redirect_uri")).notNull(), // The redirect it was sent to, exactly: a redemption naming another is refused.
    redirectClass: holds('closed', text("redirect_class")).notNull(), // REDIRECT_CLASSES: the class its family keeps, whatever the document says later.
    resource: holds('closed', text("resource")).notNull(), // The hosted MCP's URI it is for.
    scope: holds('closed', text("scope")).notNull(), // The scope granted.
    codeChallenge: holds('digest', text("code_challenge")).notNull(), // The client's S256 challenge, which the redemption's verifier must hash to.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull(), // The approval's instant.
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(), // created_at plus OAUTH_CODE_LIFETIME_SECONDS at most.
    consumedAt: timestamp("consumed_at", { withTimezone: true, mode: 'date' }), // Its redemption: set once, by the statement that makes its family.
    refreshFamilyId: uuid("refresh_family_id"), // The family its redemption made, set with consumed_at: what a second presentation closes.
    logoutOrder: bigint("logout_order", { mode: 'number' }).notNull(), // The order of the flow it was minted from, copied by the approval: its mint refuses it below its subject's epoch (logout_epochs).
}, (t) => [
    foreignKey({
        name: "oauth_codes_refresh_family_fk",
        columns: [t.refreshFamilyId],
        foreignColumns: [oauthRefreshFamilies.refreshFamilyId],
    }).onDelete('cascade'), // A code goes with the family it made.
    index("oauth_codes_refresh_family_idx").on(t.refreshFamilyId), // Leads oauth_codes_refresh_family_fk: a family's cascade finds its code by it.
    index("oauth_codes_unconsumed_subject_idx").on(t.subject).where(sql`${t.consumedAt} IS NULL`), // A kill's delete of its subject's codes not redeemed, which so reads no code of another subject once the table is past a few pages, where a sequential scan of them all is the cheaper; query: services/core/src/repositories/authorizationServer.ts closeFamiliesOfSubject
    index("oauth_codes_unconsumed_expires_at_idx").on(t.expiresAt).where(sql`${t.consumedAt} IS NULL`), // The sweep's read, the codes not redeemed past their end the oldest first: a range of it (repositories/signInSweep.ts). A redeemed one is in none: it goes with its family.
    check("oauth_codes_code_hash_chk", sql.raw(`code_hash ~ '${SECRET_DIGEST}' AND code_challenge ~ '${BASE64URL_32}'`)), // A digest, in lowercase hex; an S256 challenge.
    check("oauth_codes_subject_chk", notBlank('subject')), // The identity port's own rule for a subject.
    check("oauth_codes_client_chk", sql.raw(`client_id ~ '^https://[!-~]+$' AND pg_catalog.char_length(client_id) <= ${APP_MCP_CLIENT_ID_MAX} AND redirect_uri ~ '${OAUTH_REDIRECT_URI_FORM}' AND pg_catalog.char_length(redirect_uri) <= ${OAUTH_REDIRECT_URI_MAX} AND redirect_class IN (${REDIRECT_CLASSES.map((c) => `'${c}'`).join(', ')}) AND (redirect_class = 'https') = (redirect_uri ~ '^https://') AND resource ~ '^https://[!-~]+$'`)), // As the authorization it came from holds them.
    check("oauth_codes_lifetime_chk", sql.raw(`expires_at > created_at AND expires_at <= created_at + interval '${OAUTH_CODE_LIFETIME_SECONDS} seconds'`)), // OAUTH_CODE_LIFETIME_SECONDS, written from it.
    check("oauth_codes_consumed_chk", sql`(consumed_at IS NULL) = (refresh_family_id IS NULL) AND (consumed_at IS NULL OR consumed_at >= created_at)`), // A redemption and the family it made, one fact.
    check("oauth_codes_logout_order_chk", sql`logout_order >= 0`), // A value of the logout clock, which starts at 0.
]);

/**
 * A refresh token of a family (OAuth 2.1, 4.3), stored as its digest alone: one bearer a renewal, which no other table holds, rotated
 * at every use, the statement that consumes it writing its heir, and kept once consumed, so that it presented again is a reuse, which
 * closes its family. Its life is its family's, its inactivity and its end.
 */
export const oauthRefreshTokens = core.table("oauth_refresh_tokens", {
    refreshTokenHash: holds('digest', text("refresh_token_hash")).notNull().primaryKey(), // PK. The SHA-256 of the refresh token, prefix included, never the token: the renewal's lookup.
    refreshFamilyId: uuid("refresh_family_id").notNull(), // The family it renews, and every check its renewal makes reads.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull(), // Its mint, by the redemption or the renewal before it.
    consumedAt: timestamp("consumed_at", { withTimezone: true, mode: 'date' }), // Its one renewal; read whatever it holds, a reuse when set.
}, (t) => [
    foreignKey({
        name: "oauth_refresh_tokens_family_fk",
        columns: [t.refreshFamilyId],
        foreignColumns: [oauthRefreshFamilies.refreshFamilyId],
    }).onDelete('cascade'), // A refresh token goes with its family.
    index("oauth_refresh_tokens_family_idx").on(t.refreshFamilyId), // Leads oauth_refresh_tokens_family_fk: a family's cascade finds its tokens by it.
    check("oauth_refresh_tokens_hash_chk", sql.raw(`refresh_token_hash ~ '${SECRET_DIGEST}'`)), // A digest, in lowercase hex.
    check("oauth_refresh_tokens_consumed_chk", sql`consumed_at IS NULL OR consumed_at >= created_at`), // Never consumed before its mint.
]);

/**
 * One session the session layer minted at an authentication: the subject the identity provider verified then, the
 * bearer the client holds, stored as its hash, and the session's own lifetime and revocation. Of the session layer,
 * which mints its own lifetime.
 */
export const authenticationSessions = core.table("authentication_sessions", {
    sessionId: uuid("session_id").notNull().primaryKey().default(sql`gen_random_uuid()`), // PK. The session's id, the same for its whole life and no secret: what a log or a list of a subject's sessions names, where the hash is the bearer's lookup key.
    tokenHash: holds('digest', text("token_hash")).$type<BearerSecretHash>().notNull(), // SHA-256 of the session's bearer, the one derivation (services/core/src/bearer/bearerSecret.ts), and typed as what only it returns, so a statement handed the bearer does not typecheck; the bearer is shown once, at the authentication, and never stored. Named for the hash, so the bearer-secret name rule reads it (services/core/src/schema/bearerSecretColumns.test.ts).
    subject: holds('account', text("subject")).notNull(), // The OIDC subject the identity port verified at the authentication, as it gave it, and the only identity the session vouches for. No FK to users: nothing writes an account yet, and an FK would make the authentication its writer.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull(), // The authentication's instant, on the session layer's clock, which a test owns; no default, so a writer that forgets it fails.
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull(), // created_at + the configured lifetime: the session's own end, never the provider token's exp, which the identity port does not hand over.
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'date' }), // Set by a logout, or by the revocation of every session of the subject; a revoked session is refused and kept, never deleted by the revocation.
    profile: holds('closed', text("profile")).notNull(), // 'bound', a client's key committed at the exchange and proved on every request; or 'unbound', the edge's alone. No default, so a writer that forgets it fails.
    clientKeyJwk: holds('written', jsonb("client_key_jwk")), // The public key of the client the session is bound to, a P-256 JWK without its private part; none on an unbound session. A rotation moves it to previous_key_jwk.
    clientKeyThumbprint: holds('digest', text("client_key_thumbprint")), // The RFC 7638 thumbprint of client_key_jwk, written by the CHECK's own derivation: what a request's proof is compared with, in the statement.
    previousKeyJwk: holds('written', jsonb("previous_key_jwk")), // The key the last rotation moved the session from, which still verifies an envelope sealed before it, until previous_key_until; never a request's proof.
    previousKeyThumbprint: holds('digest', text("previous_key_thumbprint")), // The RFC 7638 thumbprint of previous_key_jwk, written by the CHECK's own derivation: the `kid` an envelope's proof names it by.
    mintedKeyThumbprint: holds('digest', text("minted_key_thumbprint")), // The thumbprint of the key the session was minted under, which no rotation moves: a token of the provider commits to no other key, so what a closure of a compromise must not take stays read for as long as that token can live, however many rotations later.
    previousKeyUntil: timestamp("previous_key_until", { withTimezone: true, mode: 'date' }), // The rotation's instant plus the overlap, 65 s (packages/seal/src/gbenv.ts, KEY_OVERLAP_SECONDS), on the session layer's clock.
    sessionUse: holds('closed', text("session_use")).notNull(), // What the session was minted for, SESSION_USES: 'data', or 'admin', the administrator's, which the exchange's body asks for and its proof does not sign. Read in the statement a request makes anyway. No default, so a writer that forgets it fails.
    audience: holds('closed', text("audience")), // EDGE_AUDIENCES, on an unbound row alone: the edge routes it holds at, 'edge-rest' or 'edge-mcp'; none on a bound session.
    parentSessionId: uuid("parent_session_id"), // An 'edge-rest' credential's mother, the bound session that minted it, which every admission reads it through: revoked or ended, the child holds nowhere.
    refreshFamilyId: uuid("refresh_family_id"), // An 'edge-mcp' credential's family, which every admission reads it through: closed, the credential holds nowhere.
}, (t) => [
    uniqueIndex("authentication_sessions_token_hash_uk").on(t.tokenHash), // The lookup of every request: the bearer's digest to its session, an index probe.
    index("authentication_sessions_subject_idx").on(t.subject), // The revocation of every live session of a subject: a logout everywhere, a disabled account; and the deletion of an erased account's.
    index("authentication_sessions_expires_at_idx").on(t.expiresAt), // The sweep's read, the sessions past their end the oldest first: a range of it (repositories/signInSweep.ts).
    check("authentication_sessions_token_hash_format_chk", sql`token_hash ~ '^[a-f0-9]{64}$'`), // A digest's shape, which a bearer of 43 base64url characters stored in clear cannot take.
    check("authentication_sessions_subject_chk", notBlank('subject')), // The identity port's own rule for a subject, `sub.trim().length === 0` refused (packages/auth-server/src/verifiedSubject.ts): not blank by trim()'s class.
    check("authentication_sessions_lifetime_chk", sql.raw(`expires_at > created_at AND expires_at <= created_at + interval '${AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS} seconds'`)), // A lifetime of AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS at most, written from it, held whoever writes the row.
    check("authentication_sessions_revoked_at_chk", sql`revoked_at IS NULL OR revoked_at >= created_at`), // A revocation cannot predate the authentication it ends.
    check("authentication_sessions_profile_chk", sql`profile IN ('bound', 'unbound') AND (profile = 'bound') = (client_key_jwk IS NOT NULL) AND (client_key_jwk IS NULL) = (client_key_thumbprint IS NULL)`), // Bound exactly when it holds a key and that key's thumbprint: whoever writes the row, a bound session with no key, which would answer to no proof and to a null thumbprint alike, does not exist.
    check("authentication_sessions_client_key_jwk_chk", sql`client_key_jwk IS NULL OR ${isClientKeyJwk('client_key_jwk')}`), // A P-256 public key and nothing else (isClientKeyJwk), as an API key's.
    check("authentication_sessions_client_key_thumbprint_chk", sql`client_key_jwk IS NULL OR ${isThumbprintOf('client_key_thumbprint', 'client_key_jwk')}`), // The key's own thumbprint, derived here (isThumbprintOf), as an API key's.
    check("authentication_sessions_minted_key_chk", sql`(client_key_jwk IS NULL) = (minted_key_thumbprint IS NULL) AND (minted_key_thumbprint IS NULL OR minted_key_thumbprint ~ '^[A-Za-z0-9_-]{43}$')`), // A bound session says what it was minted under, an unbound one nothing; a thumbprint's form, the key itself gone with its rotation.
    check("authentication_sessions_previous_key_chk", sql`(previous_key_jwk IS NULL) = (previous_key_thumbprint IS NULL) AND (previous_key_jwk IS NULL) = (previous_key_until IS NULL) AND (previous_key_jwk IS NULL OR profile = 'bound')`), // The previous key, its thumbprint and the end of its overlap are one fact, a rotation's, of a bound session.
    check("authentication_sessions_previous_key_jwk_chk", sql`previous_key_jwk IS NULL OR ${isClientKeyJwk('previous_key_jwk')}`), // A P-256 public key and nothing else (isClientKeyJwk).
    check("authentication_sessions_previous_key_thumbprint_chk", sql`previous_key_jwk IS NULL OR ${isThumbprintOf('previous_key_thumbprint', 'previous_key_jwk')}`), // The previous key's own thumbprint, derived here (isThumbprintOf).
    foreignKey({
        name: "authentication_sessions_parent_fk",
        columns: [t.parentSessionId],
        foreignColumns: [t.sessionId],
    }).onDelete('cascade'), // A child dies with its mother.
    foreignKey({
        name: "authentication_sessions_refresh_family_fk",
        columns: [t.refreshFamilyId],
        foreignColumns: [oauthRefreshFamilies.refreshFamilyId],
    }).onDelete('cascade'), // An MCP host's credential dies with its family.
    index("authentication_sessions_parent_idx").on(t.parentSessionId), // Leads authentication_sessions_parent_fk: a mother's cascade finds its children by it.
    index("authentication_sessions_refresh_family_idx").on(t.refreshFamilyId), // Leads authentication_sessions_refresh_family_fk: a family's cascade finds its credentials by it.
    check("authentication_sessions_edge_chk", sql.raw(`(profile = 'unbound') = (audience IS NOT NULL) AND (audience IS NULL OR audience IN (${EDGE_AUDIENCES.map((a) => `'${a}'`).join(', ')})) AND (audience IS NOT DISTINCT FROM 'edge-rest') = (parent_session_id IS NOT NULL) AND (audience IS NOT DISTINCT FROM 'edge-mcp') = (refresh_family_id IS NOT NULL) AND parent_session_id IS DISTINCT FROM session_id AND (profile <> 'unbound' OR expires_at <= created_at + interval '${EDGE_CREDENTIAL_LIFETIME_SECONDS} seconds')`)), // EDGE_AUDIENCES and EDGE_CREDENTIAL_LIFETIME_SECONDS, written from them: an unbound row is an edge credential of one audience, a session's child with its mother or an MCP host's with its family, never its own mother, and short, whoever writes it; of the data plane's use by authentication_sessions_use_chk, an administrator's session being bound.
    check("authentication_sessions_use_chk", sql.raw(`session_use IN (${SESSION_USES.map((use) => `'${use}'`).join(', ')}) AND (session_use <> 'admin' OR (profile = 'bound' AND expires_at <= created_at + interval '${ADMIN_SESSION_LIFETIME_MAX_SECONDS} seconds'))`)), // SESSION_USES and ADMIN_SESSION_LIFETIME_MAX_SECONDS, written from them: an administrator's session is a bound one, and short, whoever writes the row.
]);

/**
 * A subject the session layer mints no session for, barred in the transaction that revokes its sessions -- a disabled account, an
 * account's deletion -- until an explicit readmission lifts it: else a provider token still valid would mint another. The mint reads
 * it in the transaction that inserts, behind the subject's lock (authenticationSessions.ts).
 */
export const authenticationBarriers = core.table("authentication_barriers", {
    subject: holds('account', text("subject")).notNull().primaryKey(), // PK. The OIDC subject barred, as the identity port gives it and a session stores it, and the mint's lookup. No FK to users: a barrier written at an account's deletion must outlive the account's row, and nothing writes an account yet.
    barredAt: timestamp("barred_at", { withTimezone: true, mode: 'date' }).notNull(), // The instant the barrier was written, on the session layer's clock, which stamped the revocation of the subject's sessions in the same transaction: since when a subject cannot authenticate, held as long as the barrier, where an audit line expires. No decision reads it: a barrier is in force from the moment it is written, whatever its instant.
}, () => [
    check("authentication_barriers_subject_chk", notBlank('subject')), // The identity port's own rule for a subject, as authentication_sessions_subject_chk holds it.
]);

/**
 * A subject's epoch of the logout: the logout clock's value its last kill raised it to, a logout everywhere, a bar or a compromise's
 * closure, each behind the subject's exclusive lock (logoutEpoch.ts), so that an attempt the provider admitted before it mints nothing;
 * never lowered. Written at 0 by the edge's admission, for the enqueue to read FOR SHARE.
 */
export const logoutEpochs = core.table("logout_epochs", {
    subject: holds('account', text("subject")).notNull().primaryKey(), // PK. The OIDC subject, as a session stores it: the mints' lookup, the kills' and the enqueue's. No FK to users, as authentication_barriers has none: an epoch written at an account's deletion must outlive the account's row.
    epoch: bigint("epoch", { mode: 'number' }).notNull(), // The logout clock's value the subject's last kill raised it to, 0 for a row the admission wrote: an attempt whose order is below it mints nothing.
}, () => [
    check("logout_epochs_subject_chk", notBlank('subject')), // The identity port's own rule for a subject, as authentication_sessions_subject_chk holds it.
    check("logout_epochs_epoch_chk", sql`epoch >= 0`), // A value of the logout clock, which starts at 0.
]);

/**
 * The logout clock: one row, a counter every kill advances by one in its own transaction and nothing else writes. An attempt's order is
 * the counter as a statement reads it, the database's, never a replica's clock, 0 before the first kill: a committed value, at or past
 * every order an attempt holds after a crash, where a sequence's could be handed out again.
 */
export const logoutClock = core.table("logout_clock", {
    clockId: boolean("clock_id").notNull().primaryKey(), // PK, true and nothing else: the one row.
    value: bigint("value", { mode: 'number' }).notNull(), // The counter, 1 at the first kill: the last kill's tick.
}, () => [
    check("logout_clock_one_row_chk", sql`clock_id`), // One row.
    check("logout_clock_value_chk", sql`value > 0`), // Written by a kill alone, which starts it at 1.
]);

/**
 * A person's membership of a Space, one row a person and a Space: what lets a person who does not administer the project read and write
 * in it. A removal is a tombstone, and an add after it a grant of its own, the tombstone cleared (services/core/src/repositories/people.ts).
 */
export const clusterMembers = core.table("cluster_members", {
    projectId: holds('id', text("project_id")).notNull(), // PK part 1; with cluster_id, the Space.
    clusterId: holds('id', text("cluster_id")).notNull(), // PK part 2.
    subject: holds('account', text("subject")).notNull(), // PK part 3: the person, a subject of core.users.
    addedAt: timestamp("added_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the person was added, by the add in force.
    addedBy: holds('account', text("added_by")).notNull(), // The subject that added the person. No FK: provenance outlives who added.
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'date' }), // When the person was removed: a tombstone, which every read of a live membership leaves out.
    deletedBy: holds('account', text("deleted_by")), // The subject that removed the person; paired with deleted_at by CHECK.
}, (t) => [
    primaryKey({ name: "cluster_members_pk", columns: [t.projectId, t.clusterId, t.subject] }), // One row a person and a Space: what an add meets, and a Space's members by their subject, a page a range. It leads cluster_members_cluster_fk.
    foreignKey({
        name: "cluster_members_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's deletion takes its memberships, and a project's takes its Spaces'.
    foreignKey({
        name: "cluster_members_subject_fk",
        columns: [t.subject],
        foreignColumns: [users.subject],
    }).onDelete('restrict'), // A member is an account that exists, as project_admins_subject_fk holds of an administrator.
    index("cluster_members_subject_idx").on(t.subject, t.projectId, t.clusterId, t.deletedAt), // Leads cluster_members_subject_fk; the discovery's read by the subject (discovery.ts), and an administration's caller's by the subject and the project (administration.ts). A read's probe of a membership, once a candidate (spaceReadFacts.ts), answers from it alone on pages all visible: the whole key, of which fewer columns would read a subject's other rows at each Space, and the tombstone last, so that it touches no row of the table (spaceReadFactsPlan.test.ts).
    check("cluster_members_tombstone_chk", sql`(deleted_at IS NULL) = (deleted_by IS NULL)`), // A removal says who made it, and a member in force holds neither.
]);

/**
 * gbwrap/1's purposes the masker writes for itself under K_wrap (docs/architecture/formats/custody.md): 1 a workspace's root, 2 a
 * Space's epoch key in service, 4 either one retired. enclave_wraps_purpose_chk is written from it.
 */
export const ENCLAVE_WRAP_PURPOSES = [1, 2, 4] as const;

/** A wrap of the masker's own, in bytes: the nonce (12), the key (32) and the tag (16) of AES-256-GCM under K_wrap. enclave_wraps_ciphertext_len_chk is written from it. */
export const ENCLAVE_WRAP_BYTES = 60;

/** The largest generation or epoch: 31 bits, which the associated data's 4 bytes hold in every language. enclave_wraps_counter_chk is written from it. */
export const ENCLAVE_WRAP_COUNTER_MAX = 2 ** 31 - 1;

/**
 * A kid of K_wrap: the base64url of 32 bytes, 43 characters, the last one of the sixteen whose unused low bits are zero,
 * the one text of its bytes, as gbwrap/1 reads a kid (docs/architecture/formats/custody.md). enclave_wraps_key_id_format_chk
 * is written from it.
 */
export const ENCLAVE_WRAP_KID = '[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]';

/**
 * The wraps the masker writes for itself under K_wrap, a key of its own the core never holds (docs/architecture/formats/custody.md):
 * a workspace's root, a Space's epoch key, and either one retired. The core carries them back with each call that needs them: opaque
 * bytes, and the columns their associated data is rebuilt from beside the workspace the masker serves, never one the core names.
 */
export const enclaveWraps = core.table("enclave_wraps", {
    projectId: holds('id', text("project_id")).notNull(), // FK to projects ON DELETE CASCADE: the workspace whose key is wrapped.
    purpose: smallint("purpose").notNull(), // gbwrap/1's purpose, a byte of the associated data: 1 a root in service, 2 an epoch key in service, 4 either one retired, which the masker opens to decrypt and never encrypts under.
    clusterId: holds('id', text("cluster_id")), // The Space of an epoch key; NULL for a root. The column of enclave_wraps_cluster_fk alone: a Space's erase takes its epoch keys, and a root's NULL escapes the key.
    scope: holds('id', text("scope")).notNull(), // The Space as the primary key holds it: an epoch key's Space, or '' for a root, the empty Space a root's associated data names. NOT NULL, unlike cluster_id, since a primary key holds no NULL.
    counter: integer("counter").notNull(), // A root's generation or an epoch key's epoch, the associated data's 4 bytes: one column for both, as the masker's vocabulary names it (services/masker/src/custody/types.ts, SelfWrap).
    keyId: holds('id', text("key_id")).notNull(), // The kid of the K_wrap the wrap is sealed under, a part of its associated data: a rotation of K_wrap writes each wrap again under the new kid, a row per kid.
    ciphertext: holds('sealed', bytea("ciphertext")).notNull(), // The wrap, opaque to the core, which stores it and carries it and never opens it: it holds no key of the masker's.
    createdAt: timestamp("created_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // Set when the row is written.
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // Set when the row is written. No statement rewrites a wrap in place: a write that finds its key taken keeps the row it finds (services/core/src/repositories/enclaveWraps.ts).
}, (t) => [
    primaryKey({ name: "enclave_wraps_pk", columns: [t.projectId, t.scope, t.counter, t.keyId] }), // One wrap per (workspace, root generation, kid) and per (workspace, Space, epoch, kid), whatever its purpose: a retired wrap takes the place of the one in service under the same key. The scope and not cluster_id, since a key holds no NULL; the rotation's write is idempotent on it.
    foreignKey({
        name: "enclave_wraps_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's erasure takes its wraps, roots and epoch keys alike: a live wrap makes the whole registry openable.
    foreignKey({
        name: "enclave_wraps_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's erase takes its epoch keys; a root's NULL cluster_id escapes the key, so the root is spared.
    uniqueIndex("enclave_wraps_root_in_service_uq").on(t.projectId, t.keyId).where(sql`${t.purpose} = 1`), // At most one root in service per workspace and kid, the one the masker derives the workspace's stable keys from; another generation is retired, purpose 4.
    uniqueIndex("enclave_wraps_epoch_in_service_uq").on(t.projectId, t.scope, t.keyId).where(sql`${t.purpose} = 2`), // At most one epoch in service per Space and kid, the only one the masker encrypts under; an older epoch is retired, purpose 4.
    index("enclave_wraps_key_id_idx").on(t.keyId, t.projectId, t.scope, t.counter), // The rotation of K_wrap reads every wrap a kid seals, a page at a time in the key's order (services/core/src/repositories/enclaveWraps.ts, readWrapsSealedUnder): the kid, then the key's columns, so that a page is a range of the index, read without a sort.
    check("enclave_wraps_purpose_chk", sql.raw(`purpose IN (${ENCLAVE_WRAP_PURPOSES.join(', ')})`)), // ENCLAVE_WRAP_PURPOSES, written from it.
    check("enclave_wraps_kind_chk", sql`(purpose <> 1 OR cluster_id IS NULL) AND (purpose <> 2 OR cluster_id IS NOT NULL)`), // A root in service names no Space, an epoch key in service names one, a retired wrap either. Two implications, so that a purpose they do not name passes them and enclave_wraps_purpose_chk alone refuses it.
    check("enclave_wraps_scope_chk", sql`scope = coalesce(cluster_id, '')`), // The key's Space is the row's, or '' for a root, which no Space's id can be (clusters_cluster_id_format).
    check("enclave_wraps_counter_chk", sql.raw(`counter BETWEEN 0 AND ${ENCLAVE_WRAP_COUNTER_MAX}`)), // ENCLAVE_WRAP_COUNTER_MAX, written from it: integer's own upper bound, said where the associated data needs it.
    check("enclave_wraps_key_id_format_chk", sql.raw(`key_id ~ '^${ENCLAVE_WRAP_KID}$'`)), // ENCLAVE_WRAP_KID, written from it: a kid of K_wrap.
    check("enclave_wraps_ciphertext_len_chk", sql.raw(`octet_length(ciphertext) = ${ENCLAVE_WRAP_BYTES}`)), // ENCLAVE_WRAP_BYTES, written from it.
]);

/**
 * An administrator grant as a row, with referential integrity and the provenance an array element cannot carry: an administrator is
 * an account that exists, and a grant says who gave it, when, and when it ended (tools/db/identity.sql).
 */
export const projectAdmins = core.table("project_admins", {
    projectId: holds('id', text("project_id")).notNull(), // PK part 1; FK projects ON DELETE CASCADE.
    subject: holds('account', text("subject")).notNull(), // PK part 2; FK users(subject) ON DELETE RESTRICT. An administrator must be an account that exists, which an array's element cannot require.
    grantedBy: holds('account', text("granted_by")).notNull(), // Subject that granted it. No FK: provenance outlives the granter.
    grantedAt: timestamp("granted_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When the grant in force was given: no earlier than the one before it ended.
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'date' }), // Tombstone, not a delete, so that a grant given again starts where it ended: past every key its subject held in the project.
    revokedBy: holds('account', text("revoked_by")), // Subject that revoked it; paired with revoked_at by CHECK.
}, (t) => [
    primaryKey({ name: "project_admins_pk", columns: [t.projectId, t.subject] }),
    foreignKey({
        name: "project_admins_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // The grant dies with the workspace.
    foreignKey({
        name: "project_admins_subject_fk",
        columns: [t.subject],
        foreignColumns: [users.subject],
    }).onDelete('restrict'), // THE point of the table: as projects_owner_fk restricts deleting the owner, this restricts deleting any other administrator, which an array's element, being no foreign key, could not.
    index("project_admins_project_id_idx").on(t.projectId), //  — foreign key project_admins_project_fk -> projects; Postgres does not index a FK automatically
    index("project_admins_subject_idx").on(t.subject), //  — foreign key project_admins_subject_fk -> users; Postgres does not index a FK automatically
    check("project_admins_tombstone_chk", sql`(revoked_at IS NULL) = (revoked_by IS NULL)`), // The same tombstone pairing cluster_members_tombstone_chk uses; both sides total, so it cannot be satisfied by NULL.
    check("project_admins_revoked_after_grant_chk", sql`revoked_at IS NULL OR revoked_at >= granted_at`), // A revocation cannot predate its grant.
]);

/**
 * The most writers a closing grant names: the read's own bound on the writers it narrows to (packages/masker-wire/src/edge.ts, WRITERS_MOST),
 * written here because the schema reads no module outside its folder; closing_grants_writers_chk is written from it.
 */
export const CLOSING_GRANT_WRITERS_MOST = 20;

/**
 * A writer of a closing grant, as its list holds one: an app by its id, or a key by its lineage, 'app_' or 'key_' and 24 lowercase hex,
 * the hex uncounted in the pattern and the 28 characters in the range, as SPACE_ID's (columns.ts says why).
 */
const CLOSING_WRITER: ElementGrammar = { pattern: '^(app|key)_[a-f0-9]+$', lengths: '[28,28]' };

/**
 * A closing grant: writers of a project, apps or keys by their lineage, whose proofs close each other's statements, of one type or in one
 * Space; given by its owner or an administrator, with who and when, as a link or a veto is, and ended by its deletion, which no tombstone
 * outlives.
 */
export const closingGrants = core.table("closing_grants", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK projects ON DELETE CASCADE: a project's purge takes its grants.
    grantId: holds('id', text("grant_id")).notNull(), // Half of the key: 'grt_' and 24 lowercase hex from a CSPRNG, minted by its creation.
    writers: holds('id', text("writers").array()).notNull(), // The writers it names, 2 to CLOSING_GRANT_WRITERS_MOST, each once: an app by its id, a key by its lineage, the first key of its rotations and adoptions, as an ingest's job names its actor (core.ingest_jobs, actor_id).
    typeId: holds('id', text("type_id")), // Its scope by type: the catalog's id of a type, which every version and every rename of it keeps (core.record_types); none for a Space's.
    clusterId: holds('id', text("cluster_id")), // Its scope by Space; none for a type's. With project_id, the key to clusters ON DELETE CASCADE: a Space's purge takes its grants.
    grantedBy: holds('account', text("granted_by")).notNull(), // The owner or the administrator who gave it, a subject: no FK, so that what they said outlives them.
    grantedAt: timestamp("granted_at", { withTimezone: true, mode: 'date' }).notNull(), // When, the operation's instant.
    idempotencyKeyDigest: holds('digest', text("idempotency_key_digest")).notNull(), // The SHA-256 of the creation's Idempotency-Key, never the key: with granted_by, its operation, so that the creation asked again answers the grant it made while it stands.
    requestFingerprint: holds('digest', text("request_fingerprint")).notNull(), // The SHA-256 of what shapes the creation (services/core/src/http/administrationOperation.ts): whether a creation naming the operation again is the same request, or 422 idempotency_key_reused.
}, (t) => [
    primaryKey({ name: "closing_grants_pk", columns: [t.projectId, t.grantId] }), // One row a grant; it leads closing_grants_project_fk, and a project's list is a range of it, by its ids.
    foreignKey({
        name: "closing_grants_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A grant dies with its project.
    foreignKey({
        name: "closing_grants_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A grant of a Space dies with the Space; a type's NULL cluster_id escapes the key.
    index("closing_grants_cluster_idx").on(t.projectId, t.clusterId), // Leads closing_grants_cluster_fk whole: a Space's purge finds its grants by it.
    uniqueIndex("closing_grants_operation_uq").on(t.grantedBy, t.idempotencyKeyDigest), // One grant an operation: the same creation asked again names the grant it made, while it stands, the request's fingerprint compared.
    check("closing_grants_grant_id_chk", sql`grant_id ~ '^grt_[a-f0-9]{24}$'`), // The form its creation mints.
    check("closing_grants_writers_chk", sql`pg_catalog.cardinality(writers) BETWEEN 2 AND ${sql.raw(String(CLOSING_GRANT_WRITERS_MOST))} AND core.all_distinct(writers) AND ${elementsMatch('writers', CLOSING_WRITER)}`), // 2 to CLOSING_GRANT_WRITERS_MOST, written from it, each once, each of CLOSING_WRITER's form: one writer alone closes nothing of another's.
    check("closing_grants_scope_chk", sql`num_nulls(type_id, cluster_id) = 1`), // One scope: a type, or a Space.
    check("closing_grants_type_id_chk", sql`type_id ~ '^typ_[a-f0-9]{24}$'`), // A type's id, as record_types_type_id_chk holds it.
    check("closing_grants_granted_by_chk", notBlank('granted_by')), // The identity port's own rule for a subject.
    check("closing_grants_operation_chk", sql.raw(`idempotency_key_digest ~ '${OPERATION_DIGEST}' AND request_fingerprint ~ '${OPERATION_DIGEST}'`)), // Two SHA-256 digests, in lowercase hex.
    listCheck(t.writers), // One dimension from subscript 1 and no NULL element, or empty (lists.ts).
]);

/**
 * The administration's acts audited, one row each, chained to the statement that does the act: an app made, updated, removed or its host approved; a
 * key issued, rotated, adopted or revoked, or a subject's at once; a switch or a masking profile changed; an administrator or a member added or
 * removed; an erasure confirmed, a request closed; a closing grant given or deleted; a type's version declared, opened or closed, a type opened or closed to texts. None written, none audited.
 */
export const ADMINISTRATION_AUDIT_ACTIONS = ['app_created', 'app_updated', 'host_approval_changed', 'app_deleted', 'api_key_issued', 'api_key_rotated', 'api_key_adopted', 'api_key_revoked', 'api_keys_revoked_held_by', 'project_updated', 'exit_switch_changed', 'release_switch_changed', 'administrator_added', 'administrator_removed', 'member_added', 'member_removed', 'identities_linked', 'identities_vetoed', 'identities_unmerged', 'identities_unmerge_removed', 'person_erasure_confirmed', 'person_request_closed', 'closing_grant_created', 'closing_grant_deleted', 'type_declared', 'type_open', 'type_closed', 'type_open_to_texts', 'type_closed_to_texts', 'masking_profile_changed'] as const;
export type AdministrationAuditAction = typeof ADMINISTRATION_AUDIT_ACTIONS[number];

/** The acts of the project's policy, a switch of its exit or of its release or a host's approval changed: each line keeps the state before and after. */
export const POLICY_AUDIT_ACTIONS = ['exit_switch_changed', 'release_switch_changed', 'host_approval_changed'] as const;

/**
 * The act of a project's masking profile, a new version set by its administrator: its line keeps the profile before and after, each its version and
 * the categories it leaves in clear (PROFILE_STATE), for as long as the project lives.
 */
export const PROFILE_AUDIT_ACTIONS = ['masking_profile_changed'] as const;

/** A profile as its line keeps it: its version, then each category it leaves in clear, a space before each, in MASKING_SWITCHABLE's order. */
const PROFILE_STATE = `^[0-9]+( (${MASKING_SWITCHABLE.join('|')}))*$`;

/**
 * The act of the clear: a request released to be rendered in clear at the edge, one line each, written by the statement that reads its rows
 * or follows its model before a value is opened, the counts admitted then in its after_state (SERVED_COUNTS), what the core knows: a
 * rendering or a delivery that fails after it leaves it, the masker's line naming its id. A year's life, as every act but the lifelong.
 */
export const CLEAR_AUDIT_ACTIONS = ['served_in_clear'] as const;

/** The counts a line in clear keeps: the rows handed on, the writings read for them, the results its answer hands on. */
const SERVED_COUNTS = '^rows [0-9]+ writings [0-9]+ results [0-9]+$';

/**
 * The acts whose line lives as long as its project, whatever the worker's sweep reaches: a change of the policy or of the masking profile,
 * and an app's removal, which can widen its host's level and approval as a change of the policy does. Every other line ends.
 */
const LIFELONG_AUDIT_ACTIONS: readonly string[] = Object.freeze([...POLICY_AUDIT_ACTIONS, ...PROFILE_AUDIT_ACTIONS, 'app_deleted']);

/** The states a policy's line keeps, by its act: a switch's levels, a host's approvals. */
const POLICY_STATES: Readonly<Record<(typeof POLICY_AUDIT_ACTIONS)[number], readonly string[]>> = Object.freeze({
    exit_switch_changed: CLEAR_LEVELS, release_switch_changed: CLEAR_LEVELS, host_approval_changed: HOST_APPROVALS,
});
/**
 * The state an app's removal keeps, the one act besides the policy's that keeps one: its level and, an MCP host's, its approval as they
 * were, `<level>` or `<level> <approval>` -- so that the removal of the app a host's narrowest level was, which widens it, is in the log.
 */
const REMOVED_APP_STATES: readonly string[] = Object.freeze(CLEAR_LEVELS.flatMap((level) => [level, ...HOST_APPROVALS.map((approval) => `${level} ${approval}`)]));
const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(',');

/** The audit log: who did what to a project, when, and for a change of its policy or its masking profile the state before and after, for an app's removal the state it had; append-only. */
export const auditLogs = core.table("audit_logs", {
    id: uuid("id").notNull().default(sql`gen_random_uuid()`).primaryKey(), // PK, opaque.
    projectId: holds('id', text("project_id")).notNull(), // FK projects ON DELETE CASCADE: the project the act is on.
    actorKind: holds('closed', text("actor_kind")).notNull(), // Who acted, by kind: 'subject', a session's; 'api_key', a key's, which acts in nobody's name but its own; 'system', the deploy's operator.
    actorId: holds('account', text("actor_id")).notNull(), // Who acted: the subject, the key's id, or the operator. Never the end user a key names.
    action: holds('closed', text("action")).notNull(), // What was done, one of the CHECK's.
    targetCollection: holds('closed', text("target_collection")).notNull(), // What kind of thing it was done to: free-form, held to no table's name.
    targetDocPath: holds('person', text("target_doc_path")).notNull(), // Which one.
    beforeState: holds('closed', text("before_state")), // For a change of the policy, the state before it: the switch's level or the host's approval it left; for an app's removal, its level and approval as they were (REMOVED_APP_STATES); for a masking profile's version, the profile it replaced (PROFILE_STATE). None for any other act.
    afterState: holds('count', text("after_state")), // For a change of the policy, the state it left: the switch's level or the host's approval it set; for a masking profile's version, the profile it set (PROFILE_STATE); for a request released to be rendered in clear, its counts (SERVED_COUNTS). None for any other act.
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When, on the database's clock: a change of the policy or of the masking profile and an act on an app as its line is written, after any change of its row it waited for; any other act at its transaction's start.
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now() + interval '365 days'`), // When its retention ends: a year, or never for a change of the policy or of the masking profile or an app's removal (LIFELONG_AUDIT_ACTIONS), which its project's deletion takes.
}, (t) => [
    foreignKey({
        name: "audit_logs_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's deletion takes its audit with it.
    index("audit_logs_action_idx").on(t.action),
    index("audit_logs_actor_id_idx").on(t.actorId),
    index("audit_logs_occurred_at_idx").on(t.occurredAt),
    index("audit_logs_project_id_idx").on(t.projectId), // Leads audit_logs_project_fk.
    index("audit_logs_target_collection_idx").on(t.targetCollection),
    index("audit_logs_expires_at_idx").on(t.expiresAt), // The sweep's read, its lines past their end the oldest first: a range of it (repositories/auditSweep.ts).
    check("audit_logs_action_chk", sql.raw(`action IN (${quoted([...ADMINISTRATION_AUDIT_ACTIONS, ...CLEAR_AUDIT_ACTIONS])})`)), // The administration's acts and the clear's, ADMINISTRATION_AUDIT_ACTIONS and CLEAR_AUDIT_ACTIONS, written from them, and no other.
    check("audit_logs_actor_kind_chk", actorKindIn('actor_kind', ACTOR_KINDS)), // The actor's kinds, the whole list.
    check("audit_logs_actor_id_chk", sql`${notBlank('actor_id')} AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$')`), // An actor named, not blank by trim()'s class, a key by its id's format.
    check("audit_logs_change_chk", sql.raw(`(action IN (${quoted([...POLICY_AUDIT_ACTIONS, ...PROFILE_AUDIT_ACTIONS])},'app_deleted')) = (before_state IS NOT NULL) AND (action IN (${quoted([...POLICY_AUDIT_ACTIONS, ...PROFILE_AUDIT_ACTIONS, ...CLEAR_AUDIT_ACTIONS])})) = (after_state IS NOT NULL) AND (after_state IS NULL OR before_state IS NULL OR before_state <> after_state)`)), // A change of the policy or of the masking profile keeps both states, two apart; an app's removal its state before alone; a request served in clear its counts alone; no other act a state.
    check("audit_logs_states_chk", sql.raw([...POLICY_AUDIT_ACTIONS.map((action) => `(action <> '${action}' OR (before_state IN (${quoted(POLICY_STATES[action])}) AND after_state IN (${quoted(POLICY_STATES[action])})))`), `(action NOT IN (${quoted(PROFILE_AUDIT_ACTIONS)}) OR (before_state ~ '${PROFILE_STATE}' AND after_state ~ '${PROFILE_STATE}'))`, `(action <> 'app_deleted' OR before_state IN (${quoted(REMOVED_APP_STATES)}))`, `(action NOT IN (${quoted(CLEAR_AUDIT_ACTIONS)}) OR after_state ~ '${SERVED_COUNTS}')`].join(' AND '))), // Each act's states, POLICY_STATES, PROFILE_STATE, REMOVED_APP_STATES and SERVED_COUNTS, written from them.
    check("audit_logs_expiry_chk", sql`expires_at > occurred_at`), // A retention ends after the act.
    check("audit_logs_life_chk", sql.raw(`(action IN (${quoted(LIFELONG_AUDIT_ACTIONS)})) = (expires_at = 'infinity'::pg_catalog.timestamptz)`)), // A change of the policy or of the masking profile and an app's removal never expire, and no other act lives for ever: how long one lives is its writer's, a year by its column's default.
]);
