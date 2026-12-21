// The routes of a project's API keys, served on the public listener: listKeys,
// createKey (an issue, or with `replaces` a rotation by the key's holder), getKey, revokeKey, adoptKey and revokeKeysHeldBy. Before any
// statement, the request alone: its bearer and proof, a creation's Idempotency-Key, its body held to its schema, the proof of the key it binds.
// A delegation -- an issue, a rotation, an adoption -- reads its caller, then in the subject's transaction, its lock shared, writes by one
// INSERT ... SELECT conditioned on what holds after the wait: 5 statements and 8 round trips, a rotation 6 and 10, its old key read first
// under that row's lock. The statement says itself when the key's Spaces alone held it back; any other refusal one read after it says, in
// one order: the caller, the operation asked again, the key replaced and its heir, the app, the end. The killer reads its caller before the
// subject's lock, exclusive, and again in its one statement, rolled back and answered from that read where it does not hold: 5 and 8 either
// way. A key's revocation and its reads, one statement each (services/core/src/repositories/delegation.ts, KEY_JSON: a key of a removed app
// reads revoked).

import { randomBytes } from 'node:crypto';
import { ecPublicKey, thumbprint, type EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import { clientKeyProofHolds, configuredOrigins } from '../../../../packages/seal/src/index.ts';
import { AdoptionRequest, ApiKeyCreate, KEY_SCOPE_FIXED, KeyRevocation } from '../../../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { mintApiKeyBearer, type ApiKeyOperation } from '../keys/apiKeys.ts';
import { AdministrationReadFailure } from '../repositories/administration.ts';
import { PostgresSessionStore, SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import {
    DelegationStoreFailure, getKeyStatement, listKeysStatement, readDelegationAfter, readKeyAsked, revokeKeyStatement, type DelegationAfter,
} from '../repositories/delegation.ts';
import { API_KEY_LIFETIME_DEFAULT_SECONDS, API_KEY_LIFETIME_MAX_SECONDS, API_KEY_SPACES_MAX, KEY_ID } from '../schema/index.ts';
import type { Delegated, Delegation, DelegationScope, KeyRecord, ReplacedKey, SpacesGone } from '../session/ports.ts';
import { storableSubject } from '../session/sessions.ts';
import { idempotencyKeyDigest, operationFingerprint, readIdempotencyKey } from './administrationOperation.ts';
import { admittedWriter, asKiller, callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions, type ProvenRequest } from './administrationRoute.ts';
import { internal, statementFailure, thrown, unavailable } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues, type BodyIssue } from './problem.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** The most bytes a key's body may hold: its two cones' Spaces, each id of the minted form, a client's key and its proof, a few members. */
export const KEY_BODY_LIMIT_BYTES = 16 * 1024;

/**
 * Twice the structure of a key's largest body: { appId, name, spaces: [50], readSpaces: [50], operations: [4], clear, readClear, clientKey: {4},
 * clientKeyProof, expiresAt, replaces, overlapSeconds }.
 */
export const KEY_BODY_STRUCTURE = twice({ depth: 2, values: 123, keys: 16 });

/** Twice an adoption's body: { clientKey: { kty, crv, x, y }, clientKeyProof }. */
export const ADOPTION_BODY_STRUCTURE = twice({ depth: 2, values: 8, keys: 6 });

/** Twice a revocation of what a subject holds: { heldBy }. */
export const HELD_BY_BODY_STRUCTURE = twice({ depth: 1, values: 2, keys: 1 });

const KEY_ID_FORMAT = new RegExp(`^${KEY_ID}$`);

/** A new key's id: 'key_' and 24 lowercase hex from the CSPRNG, the actor's format. */
export function mintKeyId(): string {
    return `key_${randomBytes(12).toString('hex')}`;
}

export type KeyRouteOptions = AdministrationRouteOptions & {
    /** The core's configured public origins, held to their canonical form when the routes are made: a key's proof names one. */
    readonly origins: readonly string[];
};

/** A key's metadata as the surface's ApiKey writes it: never its secret. */
export function keyAnswer(key: KeyRecord): Record<string, unknown> {
    return {
        keyId: key.keyId, appId: key.appId, ...(key.name === null ? {} : { name: key.name }), spaces: [...key.spaceIds], readSpaces: [...key.readSpaceIds],
        operations: [...key.operations], clear: key.clear, readClear: key.readClear, clientKeyThumbprint: key.clientKeyThumbprint, createdAt: key.createdAt.toISOString(), expiresAt: key.expiresAt.toISOString(),
        revokedAt: key.revokedAt?.toISOString() ?? null, replaces: key.replaces, lineageId: key.lineageId, heldBy: key.heldBy, replaceKind: key.replaceKind,
    };
}

/**
 * A key created, its secret the first time alone; an heir's with the places, in the read cone of the key it replaced, of the Spaces gone since
 * that its own drops; an adoption's with the key it replaced, revoked.
 */
function created(key: KeyRecord, secret: string | null, replaced: ReplacedKey | null, adoption: boolean): RouteAnswer {
    return {
        status: 201,
        body: {
            ...keyAnswer(key), apiKey: secret, secretShown: secret !== null,
            ...(replaced === null ? {} : { readSpacesDropped: replaced.readSpaceIds.flatMap((space, at) => (key.readSpaceIds.includes(space) ? [] : [at])) }),
            ...(!adoption || replaced === null || replaced.revokedAt === null ? {} : { replaced: { keyId: replaced.keyId, revokedAt: replaced.revokedAt.toISOString() } }),
        },
        outcome: secret === null ? { keyId: key.keyId, repeated: true } : { keyId: key.keyId },
    };
}

/** A statement's failure as a route answers it. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof DelegationStoreFailure || error instanceof AdministrationReadFailure || error instanceof SessionStoreFailure) return statementFailure(error.name, error.code);
    return thrown(error);
}

/** Nothing written, and nothing read after it says why: a defect, never a refusal a client could act on. */
const unexplained = (): RouteAnswer => internal({ failure: 'DelegationStoreFailure' });

/** One issue of the body, at `path`, in the words given. */
const bodyIssue = (path: string, message: string, code = 'custom'): BodyIssue => ({ path, code, message });

/** An end that comes no later than the key is made. */
const NO_END = bodyIssue('/expiresAt', 'After the issue, a year after it at the latest');

/**
 * A key's Spaces that are no live Space of its project, refused by their cone and their positions, from 0, in the lists the request names --
 * an adoption's, the key's own --, and by the form a key's Space takes, never by a Space's id; the next step: listSpaces.
 */
function spacesRefused(gone: SpacesGone, of: 'request' | 'key'): RouteAnswer {
    const where = [...(gone.spaces === null ? [] : ['spaces at spacePositions']), ...(gone.readSpaces === null ? [] : ['readSpaces at readSpacePositions'])].join(' and ');
    return refused('space_not_found', {
        ...(gone.spaces === null ? {} : { spacePositions: gone.spaces }), ...(gone.readSpaces === null ? {} : { readSpacePositions: gone.readSpaces }),
        detail: `A key names live Spaces of its project alone, each by the id the server minted, as listSpaces lists them: ${of === 'request'
            ? `the Spaces of ${where} are none` : "the key's own Spaces at spacePositions, as getKey lists them, are none"}`,
    });
}

/** What a delegation's body names, held to its grammar: the key it binds and its proof checked, or the 400. */
function boundKey(request: RouteRequest, proven: ProvenRequest, origins: readonly string[], clientKey: unknown, proof: unknown): { readonly jwk: EcPublicJwk; readonly thumbprint: string } | RouteAnswer {
    const key = ecPublicKey(clientKey);
    if (key === null) return invalidRequest([bodyIssue('/clientKey', "A P-256 public key of exactly kty, crv, x and y, on the curve")], 'invalid_body');
    if (!clientKeyProofHolds(proof, { method: request.method, target: request.target, bearer: proven.bearer, clientKey: key.jwk }, origins, proven.at)) {
        return invalidRequest([bodyIssue('/clientKeyProof', "The client key's proof over this request does not hold")], 'invalid_body');
    }
    return { jwk: key.jwk, thumbprint: thumbprint(key.jwk) };
}

/** Each item of the list at `at` that repeats one before it, by its pointer, its place from 0: never by what it holds. */
function repeats(list: readonly string[], at: string, message: string): BodyIssue[] {
    const seen = new Set<string>();
    const issues: BodyIssue[] = [];
    for (const [place, item] of list.entries()) {
        if (seen.has(item)) issues.push(bodyIssue(`${at}/${place}`, message));
        seen.add(item);
    }
    return issues;
}

/** What the declaration's schema cannot say of a key's scope: each Space of a cone and each operation once, both cones 50 distinct Spaces at most. */
function scopeIssues(spaces: readonly string[], readSpaces: readonly string[], operations: readonly string[]): BodyIssue[] {
    const issues = [...repeats(spaces, '/spaces', 'Each Space once'), ...repeats(readSpaces, '/readSpaces', 'Each Space once')];
    if (new Set([...spaces, ...readSpaces]).size > API_KEY_SPACES_MAX) {
        issues.push(bodyIssue('/readSpaces', `Both cones ${API_KEY_SPACES_MAX} distinct Spaces at most, a Space of both counted once`));
    }
    return [...issues, ...repeats(operations, '/operations', 'Each operation once')];
}

/** Whether two lists hold the same values, whatever their order. */
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('\u0000') === [...b].sort().join('\u0000');

/** What a rotation decided under the lock on the key it replaces, before it wrote: an answer, null for its caller's, which is read again; or what it wrote. */
type RotationDecided = { readonly answer: RouteAnswer | null } | { readonly delegated: Delegated };

/** The routes of a project's keys, by operationId. */
export function createKeyRoutes(options: KeyRouteOptions): Readonly<Record<'listKeys' | 'createKey' | 'getKey' | 'revokeKey' | 'adoptKey' | 'revokeKeysHeldBy', Handler>> {
    const origins = configuredOrigins(options.origins);
    const now = options.now ?? Date.now;

    /**
     * What refuses a delegation, on what a read found, in the one order every delegation answers in: the caller first, then the operation
     * asked again -- the same 201 without its secret, or 422 --, then the key it replaces and the app, a rotation's scope (`scope`), then its
     * end, where it came no later than its holder's grant (`ended`); null where none of them does.
     */
    function refusedAfter(after: DelegationAfter, projectId: string, fingerprint: string, kind: Delegation['kind'], appId: string | null, ended: boolean,
        scope?: (old: KeyRecord) => RouteAnswer | null): RouteAnswer | null {
        const refusal = callerRefused(after.caller, 'admin');
        if (refusal !== null) return refusal;
        if (after.operation !== null) {
            if (after.operation.key.projectId !== projectId || after.operation.fingerprint !== fingerprint) return refused('idempotency_key_reused');
            return created(after.operation.key, null, after.operation.replaced, kind === 'adoption');
        }
        const end = (): RouteAnswer | null => (!ended ? null : kind === 'adoption' ? refused('key_not_found') : invalidRequest([NO_END], 'invalid_body'));
        if (kind === 'issue') return after.appLive ? end() : refused('app_not_found');
        const old = after.replaced;
        if (old === null || (appId !== null && old.appId !== appId)) return refused('key_not_found');
        if (after.heir !== null) return refused('key_already_replaced', { heir: after.heir });
        if (old.revokedAt !== null || old.expiresAt.getTime() <= now()) return refused('key_not_found');
        if (kind === 'rotation' && old.heldBy !== after.caller.session?.subject) return refused('key_not_held');
        return scope?.(old) ?? end();
    }

    /** Why a delegation wrote nothing, answered as refusedAfter says; nothing that says so is a defect's 500. */
    const afterNothing = (after: DelegationAfter, projectId: string, fingerprint: string, kind: Delegation['kind'], appId: string | null, ended: boolean): RouteAnswer =>
        refusedAfter(after, projectId, fingerprint, kind, appId, ended) ?? unexplained();

    /** A rotation's scope, the old key's it inherits: another is the 400 every reader of the request answers, which says the next step. */
    const scopeRefused = (scope: Pick<DelegationScope, 'spaceIds' | 'readSpaceIds' | 'operations' | 'clear' | 'readClear'>) => (old: KeyRecord): RouteAnswer | null =>
        (!sameSet(old.spaceIds, scope.spaceIds) || !sameSet(old.readSpaceIds, scope.readSpaceIds) || !sameSet(old.operations, scope.operations)
            || old.clear !== scope.clear || old.readClear !== scope.readClear
            ? invalidRequest([bodyIssue('', KEY_SCOPE_FIXED, 'scope_changed')], 'invalid_body') : null);

    /** A replacement whose INSERT met another's heir (23505 on api_keys_replaces_uq), answered from the read after it: the caller first, as afterNothing answers it, then 409 with the heir. */
    function afterLostRace(after: DelegationAfter): RouteAnswer {
        return callerRefused(after.caller, 'admin') ?? (after.heir === null ? unexplained() : refused('key_already_replaced', { heir: after.heir }));
    }

    const createKeyRoute: Handler = {
        bodyLimitBytes: KEY_BODY_LIMIT_BYTES,
        bodyStructure: KEY_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const operationKey = readIdempotencyKey(request.headers);
            if (!operationKey.ok) return refused(operationKey.reason);
            const parsed = ApiKeyCreate.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const body = parsed.data;
            const readSpaces = body.readSpaces ?? [];
            const issues = scopeIssues(body.spaces, readSpaces, body.operations);
            if (body.replaces === undefined && body.overlapSeconds !== undefined) issues.push(bodyIssue('/overlapSeconds', 'An overlap is a rotation\'s alone: it names the key it replaces'));
            const expiresAt = body.expiresAt === undefined ? null : Date.parse(body.expiresAt);
            if (expiresAt !== null && (expiresAt <= proven.at || expiresAt > proven.at + API_KEY_LIFETIME_MAX_SECONDS * 1000)) {
                issues.push(NO_END);
            }
            if (issues.length > 0) return invalidRequest(issues, 'invalid_body');
            const key = boundKey(request, proven, origins, body.clientKey, body.clientKeyProof);
            if ('status' in key) return key;
            const projectId = request.params.projectId as string;
            // The read cone's two members only where one is given: an operation of a body of neither keeps the fingerprint it was stored with.
            const asked = [projectId, body.appId, body.name ?? null, [...body.spaces], [...body.operations], body.clear ?? null, key.thumbprint, body.expiresAt ?? null,
                body.replaces ?? null, body.overlapSeconds ?? null];
            const fingerprint = operationFingerprint('createKey', body.readSpaces === undefined && body.readClear === undefined ? asked
                : [...asked, body.readSpaces === undefined ? null : [...body.readSpaces], body.readClear ?? null]);
            const keyDigest = idempotencyKeyDigest(operationKey.key);
            const scope = {
                appId: body.appId, name: body.name ?? null, spaceIds: body.spaces, readSpaceIds: readSpaces as readonly string[], operations: body.operations as readonly ApiKeyOperation[],
                clear: body.clear ?? 'on_request' as const, readClear: body.readClear ?? 'forbidden' as const,
            };
            const replaces = body.replaces ?? null;
            try {
                if (request.query.dryRun === 'true') {
                    // Its one statement reads what the write and the read after it read: answered as the issue's or the rotation's write would be, in its order.
                    const asked = await readKeyAsked(proven.db, proven.proof, projectId, { appId: body.appId, spaceIds: body.spaces, readSpaceIds: scope.readSpaceIds, keyDigest, replaces, at: proven.at });
                    const ended = (expiresAt ?? proven.at + API_KEY_LIFETIME_DEFAULT_SECONDS * 1000) <= asked.madeAt;
                    const kind = replaces === null ? 'issue' : 'rotation';
                    // A rotation's read cone drops a Space gone, as its write would: only its write cone refuses it.
                    const gone = kind === 'rotation' ? { spaces: asked.spacesGone.spaces, readSpaces: null } : asked.spacesGone;
                    return refusedAfter(asked, projectId, fingerprint, kind, body.appId, ended, kind === 'rotation' ? scopeRefused(scope) : undefined)
                        ?? (gone.spaces !== null || gone.readSpaces !== null ? spacesRefused(gone, 'request') : { status: 200, body: { wouldAccept: true } });
                }
                const allowed = await admittedWriter(proven, projectId);
                if ('answer' in allowed) return allowed.answer;
                const subject = allowed.caller.session.subject;
                const secret = mintApiKeyBearer();
                const keyId = mintKeyId();
                const store = new PostgresSessionStore(proven.db);
                let decided: RotationDecided;
                try {
                    decided = await store.forSubject(subject, 'mint', async (tx): Promise<RotationDecided> => {
                        const common = { proof: proven.proof, projectId, keyId, tokenHash: bearerSecretHash(secret), clientKey: { jwk: key.jwk, thumbprint: key.thumbprint }, operation: { keyDigest, fingerprint } };
                        if (replaces === null) {
                            // The instant, read after the subject's lock: an end the request named that the wait passed is no end.
                            const at = now();
                            if (expiresAt !== null && expiresAt <= at) return { answer: invalidRequest([NO_END], 'invalid_body') };
                            return { delegated: await tx.delegate({ ...common, ...scope, kind: 'issue', at, expiresAt: expiresAt ?? at + API_KEY_LIFETIME_DEFAULT_SECONDS * 1000 }) };
                        }
                        const under = await tx.lockReplaced(proven.proof, projectId, replaces, keyDigest);
                        if (under.callerOk && under.operationKey !== null) {
                            const named = under.operationKey;
                            const old = under.key === null ? null : { keyId: under.key.keyId, expiresAt: under.key.expiresAt, revokedAt: under.key.revokedAt, readSpaceIds: under.key.readSpaceIds };
                            return { answer: named.key.projectId !== projectId || named.fingerprint !== fingerprint ? refused('idempotency_key_reused') : created(named.key, null, old, false) };
                        }
                        // The instant the old key is shortened at, read once its row is locked: a commit that held it came before.
                        const at = now();
                        const old = under.key;
                        const writable = under.callerOk && old !== null && old.appId === body.appId && under.heir === null && old.revokedAt === null
                            && old.expiresAt.getTime() > at && old.heldBy === subject;
                        // Anything else is answered by the read after the transaction, on a snapshot of its own, in the one order every
                        // delegation answers in: an heir committed meanwhile, which this statement's snapshot did not see, is a 409.
                        if (!writable) return { answer: null };
                        const changed = scopeRefused(scope)(old);
                        if (changed !== null) return { answer: changed };
                        if (expiresAt !== null && expiresAt <= at) return { answer: invalidRequest([NO_END], 'invalid_body') };
                        const delegated = await tx.delegate({
                            ...common, ...scope, kind: 'rotation', replaces, at, expiresAt: expiresAt ?? at + API_KEY_LIFETIME_DEFAULT_SECONDS * 1000,
                            overlapEndsAt: at + (body.overlapSeconds ?? 0) * 1000,
                        });
                        // The statement names the Spaces gone by their places in the old key's list; the request names the same, in its own order.
                        if (delegated.written !== null || delegated.spacesGone?.spaces == null) return { delegated };
                        const places = delegated.spacesGone.spaces.map((place) => scope.spaceIds.indexOf(old.spaceIds[place]!)).sort((a, b) => a - b);
                        return { delegated: { ...delegated, spacesGone: { spaces: places, readSpaces: null } } };
                    });
                } catch (error) {
                    if (error instanceof DelegationStoreFailure && error.code === '23505' && error.constraint === 'api_keys_replaces_uq') {
                        // Another replacement of the key committed first: its heir is the answer's, once the caller holds.
                        return afterLostRace(await readDelegationAfter(proven.db, proven.proof, projectId, keyDigest, replaces, body.appId));
                    }
                    throw error;
                }
                if ('answer' in decided && decided.answer !== null) return decided.answer;
                if ('answer' in decided) {
                    const after = await readDelegationAfter(proven.db, proven.proof, projectId, keyDigest, replaces, body.appId);
                    return afterNothing(after, projectId, fingerprint, 'rotation', body.appId, false);
                }
                if (decided.delegated.written !== null) return created(decided.delegated.written, secret, decided.delegated.replaced, false);
                if (decided.delegated.spacesGone != null) return spacesRefused(decided.delegated.spacesGone, 'request');
                const after = await readDelegationAfter(proven.db, proven.proof, projectId, keyDigest, replaces, body.appId);
                return afterNothing(after, projectId, fingerprint, replaces === null ? 'issue' : 'rotation', body.appId, decided.delegated.ended);
            } catch (error) {
                return failed(error);
            }
        },
    };

    const adoptKeyRoute: Handler = {
        bodyLimitBytes: KEY_BODY_LIMIT_BYTES,
        bodyStructure: ADOPTION_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const operationKey = readIdempotencyKey(request.headers);
            if (!operationKey.ok) return refused(operationKey.reason);
            const parsed = AdoptionRequest.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const key = boundKey(request, proven, origins, parsed.data.clientKey, parsed.data.clientKeyProof);
            if ('status' in key) return key;
            const projectId = request.params.projectId as string;
            const replaces = request.params.keyId as string;
            const fingerprint = operationFingerprint('adoptKey', [projectId, replaces, key.thumbprint]);
            const keyDigest = idempotencyKeyDigest(operationKey.key);
            try {
                const allowed = await admittedWriter(proven, projectId);
                if ('answer' in allowed) return allowed.answer;
                const secret = mintApiKeyBearer();
                let delegated: Delegated;
                try {
                    delegated = await new PostgresSessionStore(proven.db).forSubject(allowed.caller.session.subject, 'mint', (tx) => tx.delegate({
                        kind: 'adoption', proof: proven.proof, projectId, keyId: mintKeyId(), tokenHash: bearerSecretHash(secret),
                        clientKey: { jwk: key.jwk, thumbprint: key.thumbprint }, at: now(), operation: { keyDigest, fingerprint }, replaces,
                    }));
                } catch (error) {
                    if (error instanceof DelegationStoreFailure && error.code === '23505' && error.constraint === 'api_keys_replaces_uq') {
                        return afterLostRace(await readDelegationAfter(proven.db, proven.proof, projectId, keyDigest, replaces, null));
                    }
                    throw error;
                }
                if (delegated.written !== null) return created(delegated.written, secret, delegated.replaced, true);
                if (delegated.spacesGone != null) return spacesRefused(delegated.spacesGone, 'key');
                const after = await readDelegationAfter(proven.db, proven.proof, projectId, keyDigest, replaces, null);
                return afterNothing(after, projectId, fingerprint, 'adoption', null, delegated.ended);
            } catch (error) {
                return failed(error);
            }
        },
    };

    const revokeKeysHeldByRoute: Handler = {
        bodyLimitBytes: KEY_BODY_LIMIT_BYTES,
        bodyStructure: HELD_BY_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const parsed = KeyRevocation.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const projectId = request.params.projectId as string;
            const heldBy = parsed.data.heldBy;
            try {
                // The caller first, before any lock: an invented bearer takes none.
                const allowed = await admittedWriter(proven, projectId);
                if ('answer' in allowed) return allowed.answer;
                // A subject no row can hold holds no key: answered after the caller, before the lock, which it would refuse.
                if (!storableSubject(heldBy)) return { status: 200, body: { revoked: 0 }, outcome: { rows: 0 } };
                const killed = await asKiller(proven, heldBy, (tx) => tx.kill({ proof: proven.proof, projectId, at: now() }));
                // What the caller became while it waited, answered as its first read would answer it. The re-read and the caller are one
                // snapshot's: a caller that does not hold has a refusal, or the two rules disagree, a defect's 500.
                if (!killed.callerOk) return callerRefused(killed.caller, 'admin') ?? unexplained();
                return { status: 200, body: { revoked: killed.keysRevoked }, outcome: { rows: killed.keysRevoked } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const revokeKeyRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const read = await revokeKeyStatement(proven.db, proven.proof, request.params.projectId as string, request.params.keyId as string, proven.at);
                const refusal = callerRefused(read.caller, 'admin');
                if (refusal !== null) return refusal;
                if (!read.present) return refused('key_not_found');
                // A row of the lineage another write changed while the statement waited -- a delegation, whose heir it did not see, or another
                // end of its keys --: nothing written, and the next sees what is left of the lineage.
                if (read.moved) return unavailable({ refusal: 'lineage_moved' });
                return { status: 204, outcome: { revoked: read.revoked > 0, rows: read.revoked } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const listKeysRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const after = request.query.cursor ?? null;
            if (after !== null && !KEY_ID_FORMAT.test(after)) return invalidRequest([{ in: 'query', name: 'cursor', code: 'malformed_parameter' }]);
            const limit = request.query.limit === undefined ? 25 : Number(request.query.limit);
            try {
                const page = await listKeysStatement(proven.db, proven.proof, request.params.projectId as string, after, limit + 1);
                const refusal = callerRefused(page.caller, 'any');
                if (refusal !== null) return refusal;
                const keys = page.keys ?? [];
                const shown = keys.slice(0, limit);
                return { status: 200, body: { data: shown.map(keyAnswer), nextCursor: keys.length > limit ? shown.at(-1)?.keyId ?? null : null }, outcome: { rows: shown.length } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const getKeyRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            try {
                const read = await getKeyStatement(proven.db, proven.proof, request.params.projectId as string, request.params.keyId as string);
                const refusal = callerRefused(read.caller, 'any');
                if (refusal !== null) return refusal;
                return read.key === null ? refused('key_not_found') : { status: 200, body: keyAnswer(read.key) };
            } catch (error) {
                return failed(error);
            }
        },
    };

    return Object.freeze({
        listKeys: listKeysRoute, createKey: createKeyRoute, getKey: getKeyRoute, revokeKey: revokeKeyRoute, adoptKey: adoptKeyRoute, revokeKeysHeldBy: revokeKeysHeldByRoute,
    });
}
