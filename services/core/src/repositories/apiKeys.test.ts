// An API key on Postgres: its row as the issuance writes it (testing/apiKeyWorld.ts), the schema's own rules on it, and the one predicate
// that says it holds (apiKeys.ts). The bearer is kept only as its digest, and the stored digest presented as the bearer is refused; a key
// holds only with the client's key its row binds, compared in memory and sent in no statement, and only while it, its project and its
// holder are live; its lifetime, lineage and replacement are the schema's to refuse; a read writes nothing and costs one statement, read
// off the server's own log. Needs a server, as the suites of this directory (testing/scratchDatabase.ts), and a superuser for the
// statement log.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { thumbprint } from '../../../../packages/anchor/src/index.ts';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { proveApiKey } from '../keys/apiKeys.ts';
import { API_KEY_LIFETIME_DEFAULT_SECONDS, API_KEY_LIFETIME_MAX_SECONDS } from '../schema/identity-access.ts';
import { readApiKey } from './apiKeys.ts';
import { postgresError } from './postgresError.ts';
import { apiKeyWorld, newClientKey, newKeyId, type WrittenKey } from './testing/apiKeyWorld.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { statementLog } from './testing/statementLog.ts';

let s: ScratchDatabase;
let world: ReturnType<typeof apiKeyWorld>;
const PROJECT = 'prj-keys';
const OTHER_PROJECT = 'prj-keys-other';
const SPACE = 'space-keys-a';
const OWNER = 'owner-keys';
const ADMIN = 'admin-keys';
/** The instant every key is created at; a key is read a second later unless a test says otherwise. */
const AT = Date.UTC(2026, 9, 25, 12, 0, 0);
const READ_AT = AT + 1_000;
let app = '';

/** RFC 9449's example: the P-256 key of its proofs, and the `jkt` its tokens bind to that key. */
const RFC9449_JWK = { kty: 'EC', crv: 'P-256', x: 'l8tFrhx-34tV3hRICRDY9zCkDlpBhF42UQUfWVAWBFs', y: '9VE4jf_Ok_o64zbTTlcuNJajHmt6v9TDVrU0CdvGRDA' } as const;
const RFC9449_JKT = '0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I';

before(async () => {
    s = await createScratchDatabase();
    world = apiKeyWorld(s);
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER}), ('owner-other')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                VALUES (${PROJECT}, ${OWNER}, 'Keys'), (${OTHER_PROJECT}, 'owner-other', 'Other keys')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'A Space')`;
    await world.admin(PROJECT, ADMIN, OWNER);
    app = await world.app(PROJECT);
});
after(async () => { await s?.drop(); });

/** A key the administrator holds, on the project's app, created at AT; what is given overrides it. */
function key(spec: Partial<Parameters<typeof world.key>[0]> = {}): Promise<WrittenKey> {
    return world.key({ projectId: PROJECT, appId: app, heldBy: ADMIN, spaceIds: [SPACE], createdAt: new Date(AT), ...spec });
}

/** The key's id the reader finds with `proof`, or null. */
async function held(proof: Parameters<typeof readApiKey>[1]): Promise<string | null> {
    return (await readApiKey(s.db, proof)).key?.keyId ?? null;
}

/** The SQLSTATE and the constraint a refused write names. */
async function refusal(write: Promise<unknown>): Promise<{ code: string; constraint: string | null } | null> {
    try {
        await write;
    } catch (error) {
        return postgresError(error);
    }
    return null;
}

/** A key's row as a writer by hand gives it, every column given. */
function valuesOf(keyId: string, over: Record<string, unknown> = {}) {
    const client = newClientKey();
    return {
        key_id: keyId, project_id: PROJECT, app_id: app, token_hash: createHash('sha256').update(keyId).digest('hex'),
        client_key_jwk: s.sql.json(client.jwk), client_key_thumbprint: client.thumbprint, space_ids: s.sql.array([SPACE]), operations: s.sql.array(['ingest']),
        held_by: ADMIN, created_at: new Date(AT), expires_at: new Date(AT + 1_000), lineage_id: keyId,
        idempotency_key_digest: createHash('sha256').update(`operation ${keyId}`).digest('hex'), request_fingerprint: createHash('sha256').update(`request ${keyId}`).digest('hex'), ...over,
    };
}

/** A key's row written by hand: what the schema itself admits or refuses, whoever the writer. */
function row(keyId: string, over: Record<string, unknown> = {}) {
    return s.sql`INSERT INTO core.api_keys ${s.sql(valuesOf(keyId, over))}`;
}

// ------------------------------------------------------------------------------------------------ the bearer

test('the bearer is gbk_ and 32 bytes, kept only as the digest of the whole string this suite computes on its own, and in none of the row\'s columns', async () => {
    const written = await key();
    assert.match(written.bearer, /^gbk_[A-Za-z0-9_-]{43}$/);
    assert.equal(Buffer.from(written.bearer.slice('gbk_'.length), 'base64url').length, 32);
    const [stored] = await s.sql`SELECT k.*, row_to_json(k)::text AS whole FROM core.api_keys k WHERE key_id = ${written.keyId}`;
    assert.equal(stored.token_hash, createHash('sha256').update(Buffer.from(written.bearer, 'ascii')).digest('hex'));
    assert.ok(!stored.whole.includes(written.bearer.slice('gbk_'.length)), 'the secret is in the row');
    for (const [column, value] of Object.entries(stored)) assert.notEqual(String(value), written.bearer, column);
    // The reader finds the key by that digest, with the client's key the row binds.
    assert.equal(await held(written.proof(READ_AT)), written.keyId);
});

test('the stored digest, presented as the bearer, is refused, and the bearer it was derived from still reads its key', async () => {
    const written = await key();
    const [{ token_hash: stored }] = await s.sql`SELECT token_hash FROM core.api_keys WHERE key_id = ${written.keyId}`;
    // Refused unread: a digest, with or without the prefix, has no key's shape, so no statement is sent for it.
    assert.equal(proveApiKey(stored, written.client.thumbprint, READ_AT), null);
    assert.equal(proveApiKey(`gbk_${stored}`, written.client.thumbprint, READ_AT), null);
    // Past the shape, the derivation refuses it too: the digest of the stored digest names no key.
    assert.equal(await held({ tokenHash: bearerSecretHash(stored), thumbprint: written.client.thumbprint, at: READ_AT }), null);
    assert.equal(await held(written.proof(READ_AT)), written.keyId);
});

test('one bearer, one spelling: no other spelling of the minted bytes reads its key', async () => {
    const written = await key();
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const secret = written.bearer.slice('gbk_'.length);
    const last = secret.at(-1) ?? '';
    // The last character holds two bits nothing reads: flipped, the secret decodes to the same 32 bytes.
    const lowBit = `gbk_${secret.slice(0, -1)}${alphabet[alphabet.indexOf(last) ^ 1]}`;
    assert.ok(Buffer.from(lowBit.slice('gbk_'.length), 'base64url').equals(Buffer.from(secret, 'base64url')));
    for (const spelling of [lowBit, `gbk_${secret.toUpperCase()}`, `gbs_${secret}`, secret, `${written.bearer}=`, ` ${written.bearer}`]) {
        assert.notEqual(spelling, written.bearer);
        const proof = proveApiKey(spelling, written.client.thumbprint, READ_AT);
        assert.equal(proof === null ? null : await held(proof), null, JSON.stringify(spelling));
    }
    assert.equal(await held(written.proof(READ_AT)), written.keyId, 'the control, in the same run');
});

// ------------------------------------------------------------------------------------------------ the client's key

test('a key holds only with the client\'s key its row binds: another key\'s thumbprint holds nothing, client_proof_invalid whatever the key\'s state', async () => {
    const written = await key();
    const other = newClientKey();
    const reason = async (proof: Parameters<typeof readApiKey>[1]) => { const read = await readApiKey(s.db, proof); return read.key === null ? read.reason : read.key.keyId; };
    assert.equal(await reason({ ...written.proof(READ_AT), thumbprint: other.thumbprint }), 'client_proof_invalid');
    assert.equal(await reason({ ...written.proof(READ_AT), thumbprint: RFC9449_JKT }), 'client_proof_invalid');
    // Ended, or revoked, and under another key's thumbprint: the stolen bearer's mark comes first, before the key's state.
    assert.equal(await reason({ ...written.proof(AT + 365 * 86_400_000), thumbprint: other.thumbprint }), 'client_proof_invalid');
    assert.equal(await reason(written.proof(AT + 365 * 86_400_000)), 'no_live_key');
    const revoked = await key();
    await world.revoke(revoked.keyId, new Date(READ_AT));
    assert.equal(await reason({ ...revoked.proof(READ_AT), thumbprint: other.thumbprint }), 'client_proof_invalid');
    assert.equal(await reason(revoked.proof(READ_AT)), 'no_live_key');
    // Another key's bearer with this key's thumbprint holds neither; a digest of no key, none.
    const second = await key();
    assert.equal(await reason({ ...second.proof(READ_AT), thumbprint: written.client.thumbprint }), 'client_proof_invalid');
    assert.equal(await reason({ ...written.proof(READ_AT), tokenHash: bearerSecretHash('gbk_' + 'n'.repeat(43)) }), 'no_live_key');
    assert.equal(await reason(written.proof(READ_AT)), written.keyId, 'the control');
    assert.equal(await reason(second.proof(READ_AT)), second.keyId, 'the control');
});

test('the row\'s thumbprint is its key\'s, derived by the schema as the process derives it: one key\'s thumbprint on another key is refused', async () => {
    // RFC 9449's key, with the jkt it publishes: the schema's derivation gives it too.
    const published = await key({ client: { jwk: RFC9449_JWK, thumbprint: RFC9449_JKT, privateJwk: { ...RFC9449_JWK, d: '' } } });
    assert.equal(await held(published.proof(READ_AT)), published.keyId);
    // Keys node:crypto makes, each written with the process's thumbprint: the schema derives the same, or refuses.
    for (let i = 0; i < 20; i++) await key();
    const [{ n }] = await s.sql`SELECT count(*)::int AS n FROM core.api_keys`;
    assert.ok(n >= 21);
    const a = newClientKey();
    const b = newClientKey();
    assert.deepEqual(await refusal(key({ client: { jwk: a.jwk, thumbprint: b.thumbprint, privateJwk: a.privateJwk } })),
        { code: '23514', constraint: 'api_keys_client_key_thumbprint_chk' });
    assert.deepEqual(await refusal(key({ client: { jwk: RFC9449_JWK, thumbprint: thumbprint(a.jwk), privateJwk: { ...RFC9449_JWK, d: '' } } })),
        { code: '23514', constraint: 'api_keys_client_key_thumbprint_chk' });
    // A key that is no P-256 public key is refused before its thumbprint: a private part, a member more, another curve.
    for (const jwk of [{ ...a.jwk, d: a.jwk.x }, { ...a.jwk, kid: 'k1' }, { ...a.jwk, crv: 'P-384' }, { ...a.jwk, x: a.jwk.x.slice(0, -1) }]) {
        assert.deepEqual(await refusal(row(newKeyId(), { client_key_jwk: s.sql.json(jwk), client_key_thumbprint: a.thumbprint })),
            { code: '23514', constraint: 'api_keys_client_key_jwk_chk' }, JSON.stringify(jwk));
    }
    // A member missing, or null, makes its test NULL, which a CHECK lets pass: refused all the same, whatever thumbprint
    // the row names -- here another key's, which no derivation of these members could give.
    const { x, y } = a.jwk;
    for (const jwk of [{}, { kty: 'EC', crv: 'P-256', y }, { kty: 'EC', crv: 'P-256', x }, { ...a.jwk, kty: null }]) {
        assert.deepEqual(await refusal(row(newKeyId(), { client_key_jwk: s.sql.json(jwk), client_key_thumbprint: b.thumbprint })),
            { code: '23514', constraint: 'api_keys_client_key_jwk_chk' }, JSON.stringify(jwk));
    }
});

// ------------------------------------------------------------------------------------------------ a key that holds

test('a key ends at its end, on the reader\'s instant: a millisecond before it holds, at it and after it does not', async () => {
    const written = await key({ expiresAt: new Date(AT + 60_000) });
    assert.equal(await held(written.proof(AT + 59_999)), written.keyId);
    assert.equal(await held(written.proof(AT + 60_000)), null);
    assert.equal(await held(written.proof(AT + 3_600_000)), null);
});

test('a revoked key holds nowhere, whatever the instant', async () => {
    const written = await key();
    assert.equal(await held(written.proof(READ_AT)), written.keyId);
    await world.revoke(written.keyId, new Date(AT + 2_000));
    assert.equal(await held(written.proof(READ_AT)), null, 'a revocation is in force from its write, whatever its instant');
    assert.equal(await held(written.proof(AT + 3_000)), null);
});

test('a key a rotation replaced holds until its overlap ends, and its heir, of the same lineage, past it', async () => {
    const old = await key();
    const heir = await world.replace(old, 'rotation', { heldBy: ADMIN, spaceIds: [SPACE], createdAt: new Date(AT + 5_000) }, new Date(AT + 10_000));
    assert.equal(heir.lineageId, old.keyId);
    assert.equal(await held(old.proof(AT + 9_999)), old.keyId);
    assert.equal(await held(old.proof(AT + 10_000)), null);
    assert.equal(await held(heir.proof(AT + 10_000)), heir.keyId);
    // An adoption revokes the old key at once: no overlap.
    const adopted = await key();
    const adopter = await world.replace(adopted, 'adoption', { heldBy: OWNER, spaceIds: [SPACE], createdAt: new Date(AT + 5_000) }, new Date(AT + 5_000));
    assert.equal(await held(adopted.proof(AT + 6_000)), null);
    assert.equal(await held(adopter.proof(AT + 6_000)), adopter.keyId);
    assert.equal((await readApiKey(s.db, adopter.proof(AT + 6_000))).key?.lineageId, adopted.keyId);
});

test('a key holds while its holder owns the project, or administers it by a grant given no later than the key was made, and is not barred', async () => {
    const holder = 'admin-keys-holder';
    await world.admin(PROJECT, holder, OWNER);
    const written = await key({ heldBy: holder });
    const byOwner = await key({ heldBy: OWNER });
    assert.equal(await held(written.proof(READ_AT)), written.keyId);
    assert.equal(await held(byOwner.proof(READ_AT)), byOwner.keyId, 'the owner holds with no grant');
    // The grant revoked: the key holds nowhere, before any writer revokes it.
    await s.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${OWNER} WHERE project_id = ${PROJECT} AND subject = ${holder}`;
    assert.equal(await held(written.proof(READ_AT)), null);
    // Given again, later than the key; and the one the key was made under, in force.
    await s.sql`UPDATE core.project_admins SET granted_at = ${new Date(READ_AT)}, revoked_at = NULL, revoked_by = NULL WHERE project_id = ${PROJECT} AND subject = ${holder}`;
    assert.equal(await held(written.proof(READ_AT)), null, 'a grant later than the key');
    await s.sql`UPDATE core.project_admins SET granted_at = ${new Date(AT)} WHERE project_id = ${PROJECT} AND subject = ${holder}`;
    assert.equal(await held(written.proof(READ_AT)), written.keyId, 'a grant given when the key was made');
    await s.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${OWNER} WHERE project_id = ${PROJECT} AND subject = ${holder}`;
    // A grant in another project is no grant in this one.
    await s.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${OTHER_PROJECT}, ${holder}, 'owner-other')`;
    assert.equal(await held(written.proof(READ_AT)), null);
    // The owner barred: the owner's key holds nowhere, and the holder's grant elsewhere changes nothing.
    await s.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${OWNER}, ${new Date(AT)})`;
    assert.equal(await held(byOwner.proof(READ_AT)), null);
    // The join alone brings a key back with a readmission: the reason the killers write revoked_at.
    await s.sql`DELETE FROM core.authentication_barriers WHERE subject = ${OWNER}`;
    assert.equal(await held(byOwner.proof(READ_AT)), byOwner.keyId);
});

test('a key of a tombstoned project holds nowhere, its owner\'s as an administrator\'s: a tombstone is no project, as the commit reads it', async () => {
    const project = 'prj-keys-tombstoned';
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${OWNER}, 'Tombstoned keys')`;
    await world.admin(project, ADMIN, OWNER);
    const itsApp = await world.app(project);
    const byAdmin = await world.key({ projectId: project, appId: itsApp, heldBy: ADMIN, spaceIds: [SPACE], createdAt: new Date(AT) });
    const byOwner = await world.key({ projectId: project, appId: itsApp, heldBy: OWNER, spaceIds: [SPACE], createdAt: new Date(AT) });
    assert.equal(await held(byAdmin.proof(READ_AT)), byAdmin.keyId);
    assert.equal(await held(byOwner.proof(READ_AT)), byOwner.keyId);
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${project}`;
    assert.equal(await held(byAdmin.proof(READ_AT)), null, 'an administrator\'s key, by a grant still live');
    assert.equal(await held(byOwner.proof(READ_AT)), null, 'the owner\'s key');
});

test('a key of an app reads that app\'s level of the clear, and its own beside it; an mcp_client app\'s, its host\'s approval too', async () => {
    const forbidding = await world.app(PROJECT, { clearPolicy: 'forbidden' });
    const ofForbidding = await key({ appId: forbidding });
    const own = await key({ clearPolicy: 'forbidden' });
    const plain = await key();
    assert.deepEqual((await readApiKey(s.db, ofForbidding.proof(READ_AT))).key?.clear, { app: 'forbidden', key: 'on_request', host: null });
    assert.deepEqual((await readApiKey(s.db, own.proof(READ_AT))).key?.clear, { app: 'on_request', key: 'forbidden', host: null });
    assert.deepEqual((await readApiKey(s.db, plain.proof(READ_AT))).key?.clear, { app: 'on_request', key: 'on_request', host: null });
    const host = await world.app(PROJECT);
    await s.sql`UPDATE core.apps SET kind = 'mcp_client', mcp_client_id = 'https://host.example/client.json', clear_approval = 'unverified' WHERE app_id = ${host}`;
    const ofHost = await key({ appId: host });
    assert.deepEqual((await readApiKey(s.db, ofHost.proof(READ_AT))).key?.clear, { app: 'on_request', key: 'on_request', host: 'unverified' });
    await s.sql`UPDATE core.apps SET clear_approval = 'approved' WHERE app_id = ${host}`;
    assert.deepEqual((await readApiKey(s.db, ofHost.proof(READ_AT))).key?.clear, { app: 'on_request', key: 'on_request', host: 'approved' });
});

test('the key read is its row: the project, the app, both cones, the operations, the lineage, the holder, the end and its app\'s requests a minute', async () => {
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, 'space-keys-b', 'Space B')`;
    const written = await key({ spaceIds: ['space-keys-b', SPACE], readSpaceIds: [SPACE, 'space-keys-c'], operations: ['search', 'ingest'], expiresAt: new Date(AT + 86_400_000) });
    const expected = {
        keyId: written.keyId, projectId: PROJECT, appId: app, lineageId: written.keyId, heldBy: ADMIN,
        spaceIds: ['space-keys-b', SPACE], readSpaceIds: [SPACE, 'space-keys-c'], readClear: 'forbidden', operations: ['search', 'ingest'], clear: { app: 'on_request', key: 'on_request', host: null },
        expiresAt: new Date(AT + 86_400_000), requestsPerMinute: null,
    };
    assert.deepEqual((await readApiKey(s.db, written.proof(READ_AT))).key, expected);
    await s.sql`UPDATE core.apps SET requests_per_minute = 120 WHERE app_id = ${app}`;
    try {
        assert.deepEqual((await readApiKey(s.db, written.proof(READ_AT))).key, { ...expected, requestsPerMinute: 120 });
    } finally {
        await s.sql`UPDATE core.apps SET requests_per_minute = NULL WHERE app_id = ${app}`;
    }
});

// ------------------------------------------------------------------------------------------------ the schema's rules

test('a key ends within a year of its creation, 90 days by the issuance\'s default, and a row with no end is refused', async () => {
    assert.equal(API_KEY_LIFETIME_DEFAULT_SECONDS, 90 * 86_400);
    assert.equal(API_KEY_LIFETIME_MAX_SECONDS, 365 * 86_400);
    const byDefault = await key();
    const [{ expires_at: end }] = await s.sql`SELECT expires_at FROM core.api_keys WHERE key_id = ${byDefault.keyId}`;
    assert.equal(end.getTime(), AT + API_KEY_LIFETIME_DEFAULT_SECONDS * 1000);
    assert.equal(await refusal(row(newKeyId(), { expires_at: new Date(AT + API_KEY_LIFETIME_MAX_SECONDS * 1000) })), null);
    for (const end of [AT + API_KEY_LIFETIME_MAX_SECONDS * 1000 + 1, AT, AT - 1]) {
        assert.deepEqual(await refusal(row(newKeyId(), { expires_at: new Date(end) })), { code: '23514', constraint: 'api_keys_lifetime_chk' }, String(end));
    }
    assert.deepEqual(await refusal(row(newKeyId(), { expires_at: null })), { code: '23502', constraint: null });
    assert.deepEqual(await refusal(row(newKeyId(), { revoked_at: new Date(AT - 1) })), { code: '23514', constraint: 'api_keys_revoked_at_chk' });
});

test('a lineage starts at its first key, and a key is replaced once, by a key of its app that names it', async () => {
    const first = newKeyId();
    assert.equal(await refusal(row(first)), null);
    const chk = { code: '23514', constraint: 'api_keys_replace_chk' };
    // A first key is its own lineage, and an heir is of another's.
    assert.deepEqual(await refusal(row(newKeyId(), { lineage_id: first })), chk);
    const heir = newKeyId();
    assert.deepEqual(await refusal(row(heir, { replaces: first, replace_kind: 'rotation' })), chk, 'an heir that is its own lineage');
    assert.deepEqual(await refusal(row(heir, { replaces: first, lineage_id: first })), chk, 'replaces without its kind');
    assert.deepEqual(await refusal(row(heir, { replace_kind: 'rotation', lineage_id: first })), chk, 'a kind without what it replaces');
    assert.deepEqual(await refusal(row(heir, { replaces: first, replace_kind: 'transfer', lineage_id: first })), chk);
    assert.equal(await refusal(row(heir, { replaces: first, replace_kind: 'rotation', lineage_id: first })), null);
    // An heir inherits its predecessor's lineage: another first key's, of the same app, is refused, and so is its
    // predecessor's own id when the predecessor is itself an heir; the chain's first key is admitted.
    const another = newKeyId();
    assert.equal(await refusal(row(another)), null);
    const inherits = { code: '23503', constraint: 'api_keys_replaces_fk' };
    assert.deepEqual(await refusal(row(newKeyId(), { replaces: another, replace_kind: 'rotation', lineage_id: first })), inherits, 'another first key\'s lineage');
    assert.deepEqual(await refusal(row(newKeyId(), { replaces: heir, replace_kind: 'rotation', lineage_id: heir })), inherits, 'an heir named as a lineage');
    const anothersHeir = newKeyId();
    assert.equal(await refusal(row(anothersHeir, { replaces: another, replace_kind: 'rotation', lineage_id: another })), null);
    assert.equal(await refusal(row(newKeyId(), { replaces: anothersHeir, replace_kind: 'adoption', lineage_id: another })), null, 'the chain\'s first key');
    // Replaced once: a second heir of the same key, by either kind, is refused by the unique index.
    for (const kind of ['rotation', 'adoption']) {
        assert.deepEqual(await refusal(row(newKeyId(), { replaces: first, replace_kind: kind, lineage_id: first })),
            { code: '23505', constraint: 'api_keys_replaces_uq' }, kind);
    }
    // A key replaces no key of another app, and inherits no other app's lineage: the first case breaks the heir's key
    // alone; the second the lineage's too, which the server checks first.
    const other = await world.app(PROJECT);
    const otherFirst = newKeyId();
    assert.equal(await refusal(row(otherFirst, { app_id: other })), null);
    assert.deepEqual(await refusal(row(newKeyId(), { app_id: other, replaces: heir, replace_kind: 'rotation', lineage_id: otherFirst })),
        { code: '23503', constraint: 'api_keys_replaces_fk' });
    assert.deepEqual(await refusal(row(newKeyId(), { app_id: other, replaces: otherFirst, replace_kind: 'rotation', lineage_id: first })),
        { code: '23503', constraint: 'api_keys_lineage_fk' });
    // A chain closed on itself -- two heirs written in one statement, each naming the other -- has no first key, so the
    // heir's key holds nothing of its lineage; the lineage's own key still holds it to a key of the app: another
    // project's, another app's, or none is refused. One of the app's own first keys is the writer's to refuse, which
    // appends one heir a statement.
    const elsewhere = newKeyId();
    assert.equal(await refusal(row(elsewhere, { project_id: OTHER_PROJECT, app_id: await world.app(OTHER_PROJECT) })), null);
    const cycle = (lineage: string) => {
        const [a, b] = [newKeyId(), newKeyId()];
        return refusal(s.sql`INSERT INTO core.api_keys ${s.sql([
            valuesOf(a, { replaces: b, replace_kind: 'rotation', lineage_id: lineage }), valuesOf(b, { replaces: a, replace_kind: 'rotation', lineage_id: lineage }),
        ])}`);
    };
    const lineageKey = { code: '23503', constraint: 'api_keys_lineage_fk' };
    assert.deepEqual({ anotherProjects: await cycle(elsewhere), anotherApps: await cycle(otherFirst), none: await cycle(newKeyId()) },
        { anotherProjects: lineageKey, anotherApps: lineageKey, none: lineageKey });
    // A key never replaces itself.
    const self = newKeyId();
    assert.deepEqual(await refusal(row(self, { replaces: self, replace_kind: 'rotation', lineage_id: first })), chk);
});

test('a key is of an app of its project, held by an account that exists', async () => {
    const elsewhere = await world.app(OTHER_PROJECT);
    assert.deepEqual(await refusal(row(newKeyId(), { app_id: elsewhere })), { code: '23503', constraint: 'api_keys_app_fk' });
    assert.deepEqual(await refusal(row(newKeyId(), { held_by: 'nobody-keys' })), { code: '23503', constraint: 'api_keys_held_by_fk' });
    assert.deepEqual(await refusal(row(newKeyId(), { held_by: ' ' })), { code: '23514', constraint: 'api_keys_held_by_chk' });
});

test('an audit line names who acted: a key by its id, a subject or the operator by a name not blank; a kind no list holds refused', async () => {
    const line = (over: Record<string, unknown>) => s.sql`INSERT INTO core.audit_logs ${s.sql({
        project_id: PROJECT, actor_kind: 'api_key', actor_id: newKeyId(), action: 'api_key_revoked',
        target_collection: 'memories', target_doc_path: 'memories:1', ...over,
    })}`;
    assert.equal(await refusal(line({})), null);
    assert.equal(await refusal(line({ actor_kind: 'subject', actor_id: ADMIN })), null);
    assert.equal(await refusal(line({ actor_kind: 'system', actor_id: 'operator' })), null);
    for (const [over, constraint] of [
        [{ actor_id: ADMIN }, 'audit_logs_actor_id_chk'],
        [{ actor_kind: 'subject', actor_id: ' ' }, 'audit_logs_actor_id_chk'],
        [{ actor_kind: 'admin_api_key' }, 'audit_logs_actor_kind_chk'],
        [{ actor_kind: 'robot' }, 'audit_logs_actor_kind_chk'],
    ] as const) {
        assert.deepEqual(await refusal(line(over)), { code: '23514', constraint }, JSON.stringify(over));
    }
});

// ------------------------------------------------------------------------------------------------ what a read costs

test('a read writes nothing: the row is the same version after a hundred reads, and a revocation is a new one', async () => {
    const written = await key();
    const version = async () => (await s.sql`SELECT xmin::text AS xmin, ctid::text AS ctid FROM core.api_keys WHERE key_id = ${written.keyId}`)[0];
    const first = await version();
    for (let i = 0; i < 100; i++) assert.equal(await held(written.proof(READ_AT + i)), written.keyId);
    assert.deepEqual(await version(), first, 'a read wrote the row');
    await world.revoke(written.keyId, new Date(READ_AT));
    assert.notDeepEqual(await version(), first, 'the control: a write is seen by the same measure');
});

test('@lesson a key read on its own is one statement, with no lock, which names the holder\'s role and barrier and sends the digest alone, never the proof\'s thumbprint; a bearer of no key\'s shape sends none', async () => {
    const written = await key();
    // A name padded to a thumbprint's 43 characters, which the thumbprint's shape admits: compared in memory, it reaches no parameter.
    const padded = 'tessa_coppervale_12500_eur'.padEnd(43, 'x');
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    const product = connectDatabase(log.url, { max: 1 });
    const texts: Record<string, string[]> = {};
    const details: string[] = [];
    try {
        // The driver's own first statement -- its read of the array types, once a connection -- is not the reader's.
        await readApiKey(product.db, { tokenHash: bearerSecretHash('gbk_warm'), thumbprint: RFC9449_JKT, at: READ_AT });
        const measure = async (label: string, work: () => Promise<unknown>) => {
            log.clear();
            await work();
            texts[label] = log.statements().map((text) => text.trim().toLowerCase());
            details.push(...log.details());
        };
        await measure('a key that holds', async () => { assert.equal((await readApiKey(product.db, written.proof(READ_AT))).key?.keyId, written.keyId); });
        await measure('a key that does not', async () => { assert.equal((await readApiKey(product.db, written.proof(AT + 365 * 86_400_000))).key, null); });
        await measure('a proof under another key', async () => {
            const proof = proveApiKey(written.bearer, padded, READ_AT);
            assert.ok(proof !== null, 'a thumbprint\'s shape');
            assert.deepEqual(await readApiKey(product.db, proof), { key: null, reason: 'client_proof_invalid' });
        });
        await measure('a bearer of no key\'s shape', async () => {
            const proof = proveApiKey('not a key', written.client.thumbprint, READ_AT);
            assert.equal(proof === null ? null : (await readApiKey(product.db, proof)).key, null);
        });
    } finally {
        await product.close();
        await log.close();
    }
    assert.deepEqual(Object.fromEntries(Object.entries(texts).map(([label, t]) => [label, t.map((text) => text.split(/\s+/)[0])])), {
        'a key that holds': ['select'],
        'a key that does not': ['select'],
        'a proof under another key': ['select'],
        'a bearer of no key\'s shape': [],
    });
    // Every parameter the server logged: the digest, the instant, never a thumbprint -- the row's is read, the proof's compared in memory.
    const sent = details.join('\n');
    assert.ok(sent.includes(bearerSecretHash(written.bearer)), 'the control: the digest is a parameter, and the log holds the parameters');
    for (const thumbprintSent of [written.client.thumbprint, padded]) assert.ok(!sent.includes(thumbprintSent), thumbprintSent);
    const [text] = texts['a key that holds'];
    for (const table of ['"api_keys"', '"apps"', '"projects"', '"project_admins"', '"authentication_barriers"']) assert.ok(text.includes(table), table);
    assert.doesNotMatch(text, /\bfor (share|update|no key update|key share)\b/);
});
