// POST /v1/projects, createProject, and POST /v1/projects/{projectId}/spaces, createSpace: the creation of a project and of a Space
// (packages/surface/src/operations/projects.ts), handler factories the composition serves on the public listener, its channel to the masker theirs.
// THE ORDER: the bearer and the operation's key before the body, 401 or 400; the request's proof in memory, the credential's limit and the
// body, 400, no statement yet. Then ONE statement, who asks -- a project's caller its session of the administrator's use, a Space's the
// administration's caller, refused in that order --; the id minted here, never named by a client, a project's held to PROJECT_ID or none;
// the masker asked to mint the root or the Space's first epoch key (keys.mint), 503 when it does not answer, nothing written; then ONE
// transaction at READ COMMITTED, the product's client's: the row, conditioned on the caller, and its wrap (repositories/creations.ts), 201.
// Lost to another's row of the operation, or failed with its outcome unknown: that row and its caller read again in one statement, the caller
// answered first, then the row, 201 or 422; none, 503. A counter minted already is this route's defect, 500. No id, subject, name or wrap
// is on a line: the outcome holds codes, the creation's repetition and its failure's code.


import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { PROJECT_ID, type KeyMintAnswer, type KeyMintRequest } from '../../../../packages/masker-wire/src/index.ts';
import { ProjectCreate, SpaceCreate } from '../../../../packages/surface/src/schemas/projects.ts';
import { AccountsUnavailable } from '../accounts/client.ts';
import type { ProjectRegistrar } from '../accounts/registration.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { refusalAnswer } from '../masker/refusals.ts';
import { AdministrationReadFailure, readAdministrationCaller } from '../repositories/administration.ts';
import { PostgresSessionStore, SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import { EnclaveWrapStoreFailure, WrapAlreadyMinted } from '../repositories/enclaveWraps.ts';
import {
    CreationFailure, readProjectCreation, readSpaceCreation, writeProject, writeSpace, type CreationOperation, type MintedWrap, type ProjectCreated, type SpaceCreated, type Written,
} from '../repositories/creations.ts';
import type { Session, SessionProof, SessionRefusal } from '../session/ports.ts';
import type { SessionReader } from '../session/sessions.ts';
import { callerRefused } from './administrationRoute.ts';
import { accountsUnavailable, internal, maskerDeadline, maskerUnavailable, rateLimited, refusedBearer, statementFailure, thrown, unauthorized, unavailable } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { limitedAs, type CredentialLimiter, type LimitClass } from './credentialLimits.ts';
import { idempotencyKeyDigest, readIdempotencyKey } from './ingestOperation.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import { refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';
import { UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';

/** The most bytes a creation's body may hold: a name and a description, each a few thousand bytes at most. */
export const CREATION_BODY_LIMIT_BYTES = 16 * 1024;

/** The most structure a creation's body may hold, twice its largest valid one's: { name, description }, or { name, account }: one level, three values, two keys. */
export const CREATION_BODY_STRUCTURE = twice({ depth: 1, values: 3, keys: 2 });

/**
 * What a creation keeps of its request's time for the write after the masker's call -- the transaction and the answer -- and so does not
 * give the call. At rest the write takes milliseconds. Provisional, to the final benchmark.
 */
export const AFTER_THE_MINT_MS = 1_000;

/** A project's id: prj_ and 12 bytes of a CSPRNG in lowercase hex, 28 characters, in the authority's grammar. */
export function mintProjectId(): string {
    return `prj_${randomBytes(12).toString('hex')}`;
}

/** A Space's id: space_ and 12 bytes of a CSPRNG in lowercase hex, 30 characters, in the grammar clusters_cluster_id_format holds. */
export function mintSpaceId(): string {
    return `space_${randomBytes(12).toString('hex')}`;
}

/** The request a creation's operation names, in one spelling: the operation, its project for a Space, and its body's members, as read. */
function fingerprintOf(parts: readonly unknown[]): string {
    return createHash('sha256').update(JSON.stringify(parts), 'utf8').digest('hex');
}

export type CreationRouteOptions = {
    /** The product's client: each request reads and writes through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The session layer's: the proof each statement carries. */
    readonly reader: Pick<SessionReader, 'prove'>;
    /** The channel to the masker, on mTLS: its mint alone. */
    readonly masker: Pick<MaskerChannel, 'keyMint'>;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
    /** The limits per credential, this replica's: none, and nothing is limited. */
    readonly limiter?: CredentialLimiter;
    /** The id the creation mints: mintProjectId or mintSpaceId, unless a suite gives its own. */
    readonly mintId?: () => string;
};

/** A failure of the masker's call, as a creation answers it: absent, 503; its budget run out, 503 deadline_exceeded; any refusal, the core's own defect. */
function mintFailure(error: unknown): RouteAnswer {
    if (error instanceof MaskerUnavailable) return maskerUnavailable('masker_unavailable');
    if (error instanceof MaskerRefused) {
        const answer = refusalAnswer(error.refusal);
        if (answer.kind === 'deadline') return maskerDeadline(error.refusal);
        if (answer.kind === 'unavailable') return maskerUnavailable(error.refusal);
        // The core named the scope: a refusal of it is the core's defect, 500 and the alarm its outcome is.
        return internal({ maskerRefusal: error.refusal });
    }
    return thrown(error);
}

/** The wrap the masker answered, as the store keeps it, or null when it is not the one asked for: a root of no Space, or the Space's epoch key, its counter 0, 60 bytes. */
function storedWrap(answer: KeyMintAnswer, asked: KeyMintRequest): MintedWrap | null {
    const ciphertext = Buffer.from(answer.blob, 'base64url');
    const purpose = asked.space === null ? 1 : 2;
    if (answer.purpose !== purpose || answer.space !== asked.space || answer.counter !== 0 || ciphertext.length !== 60) return null;
    return { keyId: answer.kid, ciphertext: new Uint8Array(ciphertext) };
}

/** A failure of the creation's transaction: a minting's refusal is this route's defect, any other an outcome unknown, read again. */
function isDefect(error: unknown): boolean {
    return error instanceof WrapAlreadyMinted;
}

/** The code of a transaction's failure, for its outcome: the store's, or the first a cause under it carries. */
function failureCode(error: unknown): string | null {
    if (error instanceof CreationFailure || error instanceof EnclaveWrapStoreFailure) return error.code;
    for (let at: unknown = error, depth = 0; at !== null && typeof at === 'object' && depth < 8; at = (at as { cause?: unknown }).cause, depth++) {
        const code = (at as { code?: unknown }).code;
        if (typeof code === 'string') return code;
    }
    return null;
}

/** What both creations share before their own: the bearer, the proof, the limit, the key and the body read. */
type Admitted<B> = { readonly bearer: string; readonly thumbprint: string; readonly key: string; readonly body: B };

function admit<B>(request: RouteRequest, options: CreationRouteOptions, limitClass: LimitClass, read: (body: unknown) => { success: true; data: B } | { success: false; error: { issues: Parameters<typeof schemaIssues>[0] } }): Admitted<B> | RouteAnswer {
    const { method, target, headers, bytes, body } = request;
    const early = refusedBearer(headers);
    if (early !== null) return early;
    const bearer = presentedBearer(headers) as string;
    const verified = options.verifyRequestProof({ method, target, headers, bearer, ...(bytes === undefined ? {} : { bytes }) });
    if ('refusal' in verified) return verified.refusal;
    const limited = options.limiter?.take(limitedAs(bearer, verified.thumbprint), limitClass);
    if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
    const key = readIdempotencyKey(headers);
    if (!key.ok) return refused(key.reason);
    const parsed = read(body ?? {});
    if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, body ?? {}), 'invalid_body');
    return { bearer, thumbprint: verified.thumbprint, key: key.key, body: parsed.data };
}

const isAnswer = (value: unknown): value is RouteAnswer => typeof (value as { status?: unknown }).status === 'number';

/** The refusals a creation's route answers from its headers alone, its body unread: the bearer, the operation's key, the proof's absence. */
function refuseUnread(headers: RouteRequest['headers']): RouteAnswer | null {
    const bearer = refusedBearer(headers);
    if (bearer !== null) return bearer;
    const key = readIdempotencyKey(headers);
    if (!key.ok) return refused(key.reason);
    return refusedNoRequestProof(headers);
}

/** The time the masker's call is given, in whole milliseconds; none, and the call is not made. */
function budgetOf(timeLeft: () => number): number {
    return Math.floor(timeLeft() - AFTER_THE_MINT_MS);
}

/** A project as a creation answers it, for the caller `subject`. */
function projectAnswer(project: Pick<ProjectCreated, 'projectId' | 'name' | 'status' | 'ownerId' | 'createdAt' | 'grants' | 'recordExtraction' | 'masking'>, subject: string): Record<string, unknown> {
    const role = project.ownerId === subject ? 'owner' : project.grants.includes(subject) ? 'admin' : 'member';
    // Who administers it, as the discovery rebuilds it (repositories/discovery.ts): the owner, then the live grants, each once.
    const administrators = [project.ownerId, ...project.grants.filter((granted) => granted !== project.ownerId)];
    return {
        projectId: project.projectId, name: project.name, role, status: project.status, ownerId: project.ownerId, administrators, recordExtraction: project.recordExtraction, masking: project.masking,
        createdAt: project.createdAt.toISOString(),
    };
}

/** A Space as a creation answers it. */
function spaceAnswer(space: Pick<SpaceCreated, 'projectId' | 'spaceId' | 'name' | 'description' | 'createdAt'>): Record<string, unknown> {
    return { spaceId: space.spaceId, projectId: space.projectId, name: space.name, description: space.description, createdAt: space.createdAt.toISOString() };
}

/**
 * The operation's row as the creation answers it: the same request, 201 with what it made, the wrap read with it, for as long as the row
 * lives; another request under the key, 422, and any request once the row is deleted -- the key makes it no more, as the declaration
 * says --; none, null. A live row without its wrap is a defect: the two are written in one transaction.
 */
function answerFound<T extends { readonly fingerprint: string; readonly gone: boolean }>(found: T | null, fingerprint: string, wrapped: (row: T) => boolean, body: (row: T) => Record<string, unknown>): RouteAnswer | null {
    if (found === null) return null;
    if (found.gone || found.fingerprint !== fingerprint) return refused('idempotency_key_reused');
    if (!wrapped(found)) return internal({ failure: 'no_wrap' });
    return { status: 201, body: body(found), outcome: { repeated: true } };
}

/** A project's caller as the session layer resolved its session, in the route's order: none 401, the data plane's 403; the administrator's, its session. */
function projectCaller<S extends Pick<Session, 'use'>>(session: S | SessionRefusal): S | RouteAnswer {
    if (typeof session === 'string') return unauthorized(session);
    return session.use === 'admin' ? session : refused('admin_session_required');
}

/** The operation's row read again with its caller: the caller's refusal, as the route's first read would answer it now, or none; and the row's answer, or none. */
type ReadAgain = { readonly refusal: RouteAnswer | null; readonly found: RouteAnswer | null };

/** A project's creation in an installation that answers to no account service: no account is named. */
const ProjectCreateAlone = ProjectCreate.omit({ account: true });

/** A place asked of the account service for the project: null where it gives one; its refusal, or its absence, as the creation answers it. */
async function placeRefused(registrar: ProjectRegistrar, asked: Parameters<ProjectRegistrar['askPlace']>[0], signal: AbortSignal): Promise<RouteAnswer | null> {
    try {
        const answer = await registrar.askPlace(asked, signal);
        if (answer.allowed) return null;
        if (answer.code === 'account_required') return refused('account_required', { accounts: answer.accounts });
        return refused(answer.code === 'not_a_member' ? 'not_an_account_member' : answer.code);
    } catch (error) {
        return error instanceof AccountsUnavailable ? accountsUnavailable(error) : thrown(error);
    }
}

/**
 * The project's creation, createProject. With a `registrar`, where the installation answers to an account service, two steps come before the
 * masker's: the operation's row read, so that a request answered already asks for nothing; then the project's place asked of the service,
 * under the id and the incarnation the request derives. Refused or not answered there, nothing is minted and nothing written.
 */
export function createProjectRoute(options: CreationRouteOptions & { readonly registrar: ProjectRegistrar | null }): Handler {
    const { database, reader, masker, registrar } = options;
    const takes: { safeParse(body: unknown): ReturnType<typeof ProjectCreate.safeParse> } = registrar === null ? ProjectCreateAlone : ProjectCreate;
    const mintId = options.mintId ?? mintProjectId;
    return Object.freeze({
        bodyLimitBytes: CREATION_BODY_LIMIT_BYTES,
        bodyStructure: CREATION_BODY_STRUCTURE,
        refuseUnread,
        async handle(request: RouteRequest): Promise<RouteAnswer> {
            const admitted = admit(request, options, 'project_creation', (body) => takes.safeParse(body));
            if (isAnswer(admitted)) return admitted;
            const { bearer, thumbprint, key, body } = admitted;
            const proof = reader.prove(bearer, thumbprint);
            if (proof === null) return unauthorized('malformed_bearer');
            const db = database.forRequest(request.signal);
            const sessions = new PostgresSessionStore(db);
            let caller;
            try {
                caller = projectCaller(await sessions.resolve(proof));
            } catch (error) {
                return error instanceof SessionStoreFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (isAnswer(caller)) return caller;
            const { subject } = caller;
            const operation: CreationOperation = { keyDigest: idempotencyKeyDigest(key), fingerprint: fingerprintOf(['createProject', body.name, ...(body.account === undefined ? [] : [body.account])]) };
            const account = body.account === undefined ? {} : { account: body.account };
            const { project: projectId, incarnation } = registrar === null ? { project: mintId(), incarnation: randomUUID() }
                : registrar.identify({ subject, keyDigest: operation.keyDigest, ...account });
            // An id outside the authority's grammar is never minted: no masker asked, no row.
            if (!PROJECT_ID.test(projectId)) return internal({ failure: 'project_id_outside_its_grammar' });
            const readAgain = async (): Promise<ReadAgain> => {
                const again = await readProjectCreation(db, proof, subject, operation.keyDigest);
                const holds = projectCaller(again.caller);
                return {
                    refusal: isAnswer(holds) ? holds : null,
                    found: again.receipted && again.found === null ? refused('idempotency_key_reused')
                        : answerFound(again.found, operation.fingerprint, (row) => row.rootWrapped, (row) => projectAnswer(row, subject)),
                };
            };
            if (registrar !== null) {
                const answered = await answerHeld(readAgain) ?? await placeRefused(registrar, { project: projectId, incarnation, subject, name: body.name, ...account }, request.signal);
                if (answered !== null) return answered;
            }
            const asked: KeyMintRequest = { workspace: projectId, space: null };
            const budgetMs = budgetOf(request.timeLeft);
            if (budgetMs < 1) return maskerDeadline('deadline_passed');
            let minted;
            try {
                minted = await masker.keyMint(asked, request.signal, request.traceId, budgetMs);
            } catch (error) {
                return mintFailure(error);
            }
            const root = storedWrap(minted, asked);
            if (root === null) return internal({ maskerAnswer: 'refused_by_the_contract' });
            let written: Written;
            try {
                written = await db.transaction((tx) => writeProject(tx, { proof, projectId, incarnation, name: body.name, operation, root }));
            } catch (error) {
                if (isDefect(error)) return internal({ failure: (error as Error).name });
                return answerUnknown(readAgain, error);
            }
            if (written.kind === 'not_admitted') {
                return await answerNotAdmitted(async () => {
                    const again = projectCaller(await sessions.resolve(proof));
                    return isAnswer(again) ? again : null;
                });
            }
            if (written.kind === 'operation_taken') return await answerTaken(readAgain);
            return {
                status: 201,
                body: projectAnswer({ projectId, name: body.name, status: 'active', ownerId: subject, createdAt: written.createdAt, grants: [], recordExtraction: true, masking: UNSET_PROFILE }, subject),
                outcome: { repeated: false },
            };
        },
    });
}

/** The Space's creation, createSpace. */
export function createSpaceRoute(options: CreationRouteOptions): Handler {
    const { database, reader, masker } = options;
    const mintId = options.mintId ?? mintSpaceId;
    return Object.freeze({
        bodyLimitBytes: CREATION_BODY_LIMIT_BYTES,
        bodyStructure: CREATION_BODY_STRUCTURE,
        refuseUnread,
        async handle(request: RouteRequest): Promise<RouteAnswer> {
            const admitted = admit(request, options, 'space_creation', (body) => SpaceCreate.safeParse(body));
            if (isAnswer(admitted)) return admitted;
            const { bearer, thumbprint, key, body } = admitted;
            const projectId = request.params.projectId as string;
            const proof: SessionProof | null = reader.prove(bearer, thumbprint);
            if (proof === null) return unauthorized('malformed_bearer');
            const db = database.forRequest(request.signal);
            let caller;
            try {
                caller = await readAdministrationCaller(db, proof, projectId);
            } catch (error) {
                return error instanceof AdministrationReadFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            const refusal = callerRefused(caller, 'admin');
            if (refusal !== null) return refusal;
            const { subject } = caller.session as Session;
            const description = body.description ?? null;
            const operation: CreationOperation = { keyDigest: idempotencyKeyDigest(key), fingerprint: fingerprintOf(['createSpace', projectId, body.name, description]) };
            const spaceId = mintId();
            const asked: KeyMintRequest = { workspace: projectId, space: spaceId };
            const budgetMs = budgetOf(request.timeLeft);
            if (budgetMs < 1) return maskerDeadline('deadline_passed');
            let minted;
            try {
                minted = await masker.keyMint(asked, request.signal, request.traceId, budgetMs);
            } catch (error) {
                return mintFailure(error);
            }
            const epochKey = storedWrap(minted, asked);
            if (epochKey === null) return internal({ maskerAnswer: 'refused_by_the_contract' });
            const readAgain = async (): Promise<ReadAgain> => {
                const again = await readSpaceCreation(db, proof, projectId, subject, operation.keyDigest);
                const found = again.receipted && again.found === null ? refused('idempotency_key_reused')
                    : answerFound(again.found, operation.fingerprint, (row) => row.epochKeyWrapped, spaceAnswer);
                return { refusal: callerRefused(again.caller, 'admin'), found };
            };
            let written: Written;
            try {
                written = await db.transaction((tx) => writeSpace(tx, { proof, projectId, spaceId, name: body.name, description, operation, epochKey }));
            } catch (error) {
                if (isDefect(error)) return internal({ failure: (error as Error).name });
                return answerUnknown(readAgain, error);
            }
            if (written.kind === 'not_admitted') return await answerNotAdmitted(async () => callerRefused(await readAdministrationCaller(db, proof, projectId), 'admin'));
            if (written.kind === 'operation_taken') return await answerTaken(readAgain);
            return { status: 201, body: spaceAnswer({ projectId, spaceId, name: body.name, description, createdAt: written.createdAt }), outcome: { repeated: false } };
        },
    });
}

/** What the operation's row and its caller answer before anything is asked for it: the caller's refusal, the row's answer, or none. */
async function answerHeld(readAgain: () => Promise<ReadAgain>): Promise<RouteAnswer | null> {
    try {
        const { refusal, found } = await readAgain();
        return refusal ?? found;
    } catch (error) {
        return error instanceof CreationFailure ? statementFailure(error.name, error.code) : thrown(error);
    }
}

/**
 * The operation's row another creation wrote, or the first time's: read again with its caller, the caller's refusal answered first, as its
 * first read would answer it now; then the row, live or marked deleted, or the receipt that keeps its key once the worker has deleted it,
 * 422 (creations.ts, keptAt); neither, which no creation leaves, the same answer as a failure, 503.
 */
async function answerTaken(readAgain: () => Promise<ReadAgain>): Promise<RouteAnswer> {
    try {
        const { refusal, found } = await readAgain();
        return refusal ?? found ?? unavailable({ failure: 'operation_gone' });
    } catch (error) {
        return error instanceof CreationFailure ? statementFailure(error.name, error.code) : thrown(error);
    }
}

/**
 * A write that admitted no caller the route's first read had admitted -- the caller changed while the masker minted --, answered from the
 * caller read again, as the first read answers it: 401 for a session gone alone, 404 for a project tombstoned since, 403 for a role lost;
 * a caller that holds again -- a change undone between the two statements --, 503 caller_changed, nothing written, the key free to retry.
 */
async function answerNotAdmitted(refusalAgain: () => Promise<RouteAnswer | null>): Promise<RouteAnswer> {
    try {
        return (await refusalAgain()) ?? unavailable({ failure: 'caller_changed' });
    } catch (error) {
        return error instanceof AdministrationReadFailure || error instanceof SessionStoreFailure ? statementFailure(error.name, error.code) : thrown(error);
    }
}

/**
 * A transaction whose outcome the route does not know: committed or not, its COMMIT's answer lost, a statement failed. What committed is
 * read again, by the operation, with its caller: the caller's refusal first, as its first read would answer it now; then the winning row,
 * ours or a racing one's, answered with its wrap; none, 503, the same request asked again. The failure in the outcome whatever is answered.
 */
async function answerUnknown(readAgain: () => Promise<ReadAgain>, failure: unknown): Promise<RouteAnswer> {
    const code = failureCode(failure);
    try {
        const { refusal, found } = await readAgain();
        const answer = refusal ?? found;
        if (answer !== null) return { ...answer, outcome: { ...answer.outcome, failure: 'CreationFailure', code } };
    } catch {
        // the read failed too: the same answer as finding nothing
    }
    return unavailable({ failure: 'CreationFailure', code });
}
