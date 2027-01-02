// The edge's three statements at the core: the admission of an ingest at the edge, the job's
// state the edge reads, and a credential read alone for the hosted MCP. Each is ONE statement carrying the one predicate of a live edge
// credential (edgeCredential.ts), as the sealed route's first statement carries the session's (sealedIngestFacts.ts), so that a
// credential is read by its digest with no lock and no write beside what the request needs: for the admission, its subject's write facts,
// what a masking carries (carriedParts) and the logout clock, whose epoch row is written at a subject's first admission, the one write of
// these statements (logoutEpoch.ts); for the job, the job its subject sees (ingestJobs.ts, jobSeenBy). An MCP
// host's credential reads its host's app as a column of the same statement, no statement more; the hosted MCP's search admission, its
// host's levels of the clear too, in the same read of its apps (hostAppsIn). A bound credential's digest, a session's or a key's,
// is no edge credential: each statement says whether one holds it, the route refusing it by its own code,
// bound_credential_requires_request_proof. Nothing past an absent credential is read: the project is joined under a credential alone.

import { and, eq, exists, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { SpaceWriteFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { CALLERS_OWN, type ClearLevel, type EdgeCallKey, type HostApproval, type MaskingProfile, type NamedPage, type Vetoes } from '../../../../packages/masker-wire/src/index.ts';
import type { SpaceScope } from '../ingest/ports.ts';
import { ingestJobs } from '../schema/index.ts';
import { liveEdgeCredential, type EdgeAudience, type EdgeCredentialProof } from './edgeCredential.ts';
import { clockValue, epochRowWritten, logoutOrder } from './logoutEpoch.ts';
import { IngestJobReadFailure, jobSeenBy, laterStagesAsked, laterStagesOf, publicJobState, type IngestJobOutcome, type IngestJobView, type JobAsked, type PublicJobState } from './ingestJobs.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { profileOfRow } from './maskingProfile.ts';
import { failureCode } from './postgresError.ts';
import {
    NAMED_JOB, carriedOf, carriedParts, jobNamed, knownWithSession, namedJob, readSession, replacedSpaceOf, sessionColumn, ticketColumn, ticketOf, type CarriedWrap, type DocumentSession,
    type KnownRow, type NamedJob, type SessionRow, type VetoRow, type WrapRow,
} from './sealedIngestFacts.ts';
import { comparable, factParts, factsOf, NO_PROJECT, rowsOrFailure } from './spaceWriteFacts.ts';
import { gateCandidates, gateOf, type GateCandidate } from './spaceCandidates.ts';
import { copiedColumn, type CopiedColumn, type CopyLevels } from './copiedMaterial.ts';

/** The edge credential an admission read: its row, and for an MCP host's its family's grant. */
export type AdmittedEdgeCredential = {
    readonly sessionId: string;
    readonly subject: string;
    readonly audience: EdgeAudience;
    readonly family: { readonly clientId: string; readonly redirectClass: string; readonly resource: string } | null;
};

export type EdgeAdmissionFacts =
    | { readonly credential: null; readonly bound: boolean }
    | {
        readonly credential: AdmittedEdgeCredential;
        readonly facts: SpaceWriteFacts;
        readonly incarnationId: string | null;
        readonly roots: readonly CarriedWrap[];
        readonly epochKeys: readonly CarriedWrap[];
        readonly job: NamedJob | null;
        readonly known: ReadonlyArray<{ readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>;
        /** The project's vetoes, read beside its generation (sealedIngestFacts.ts, vetoesOf). */
        readonly vetoes: Vetoes;
        /** The project's registry's generation, read with the known identities: what the admission's answer names (sealedIngestFacts.ts, registryGenerationOf). */
        readonly registryGeneration: number;
        /** The project's masking profile, read beside it (sealedIngestFacts.ts, profileOf): what the admission's answer names. */
        readonly maskingProfile: MaskingProfile;
        /** An MCP host's app in the project, the family's client: its id and its limit a minute; none for the REST edge, or a host not registered. */
        readonly hostApp: HostApp | null;
        /** The logout clock as this statement read it, beside the credential, on one snapshot: the attempt's order, its ticket's `lo` (logoutEpoch.ts, logoutOrder). */
        readonly logoutOrder: number;
        /** The project's erasure mark as this statement read it, before the masking: its ticket's `em`, which the page's held job names (sealedIngestFacts.ts, erasureMarkOf). */
        readonly erasureMark: number | null;
        /** The digest the operation is written under, its ticket's `idk`: its client's key's, or its call's own, made its caller's in this statement. */
        readonly operationKey: string;
        /** The receipt's ticket this statement took, its ticket's `rt`; null where a job has the key, or the prior ticket of this subject is kept. */
        readonly receiptTicket: number | null;
        /** The session of the subject's document the admission's page names, where the core holds it (sealedIngestFacts.ts, sessionColumn). */
        readonly documentSession: DocumentSession | null;
        /** The subject's candidate of the Space of the memory the admission names as replaced (sealedIngestFacts.ts); none where it names none. */
        readonly candidates: readonly GateCandidate[] | null;
        /** What the tags the payload copies read, where no job names it (copiedMaterial.ts), and the levels its subject reads them under at this edge. */
        readonly copied: CopiedColumn | null;
        readonly copyLevels: CopyLevels;
    };

/** The admission that a request was given before, where the edge admits it again: whose, and the digest its operation is written under, its ticket's. */
export type PriorAdmission = { readonly subject: string; readonly keyDigest: string };

/** Whether a bound credential holds the digest: a session's row of the bound profile, or a key's. */
export const boundUnder = (proof: EdgeCredentialProof) => sql<boolean>`(EXISTS (SELECT 1 FROM core.authentication_sessions bound_session
        WHERE bound_session.token_hash = ${proof.tokenHash} AND bound_session.profile = 'bound')
    OR EXISTS (SELECT 1 FROM core.api_keys bound_key WHERE bound_key.token_hash = ${proof.tokenHash}))`;

const familyOf = (row: { readonly clientId: string | null; readonly redirectClass: string | null; readonly resource: string | null }) =>
    (row.clientId === null || row.redirectClass === null || row.resource === null ? null : { clientId: row.clientId, redirectClass: row.redirectClass, resource: row.resource });

/** An MCP host's app as a statement reads it: its id and its limit a minute, none set by its administrator. */
export type HostApp = { readonly appId: string; readonly requestsPerMinute: number | null };

/** The app a statement's column read, a pair or none. */
export const hostAppOf = (pair: readonly [string, number | null] | null): HostApp | null => (pair === null ? null : Object.freeze({ appId: pair[0], requestsPerMinute: pair[1] }));

/**
 * The host's app as a statement's row holds it, a column an MCP host's credential alone reads: the REST edge's, a session's child, names
 * no client, so its statement reads no app.
 */
export type HostAppRow = { readonly hostApp?: readonly [string, number | null] | null };

/** The host and its app as one column of a read: the pair of the family's client id and the app, each null for none. */
type HostColumn = readonly [string | null, readonly [string, number | null] | null];

/**
 * The host and its app, one column of a read that gains them -- the job's, the credential's alone --: a column added to the statement,
 * no statement more.
 */
const hostColumn = (clientId: SQLWrapper, app: SQL) => sql<HostColumn>`pg_catalog.jsonb_build_array(${clientId}, ${app})`;

/**
 * The host's app in a project, the one copy each statement that carries it reads -- an admission's, in its project; the job's read, in the
 * job's --: an mcp_client of the family's client id, not deleted. No unique key keeps a project to one app of a client, so of two the least
 * limit, none counted as no limit, then the least id: a pair, never more rows than one, which the scalar subquery could not hold (21000).
 */
export const hostAppIn = (projectId: SQLWrapper, clientId: SQLWrapper) => sql<readonly [string, number | null] | null>`(SELECT pg_catalog.jsonb_build_array(a.app_id, a.requests_per_minute)
        FROM core.apps a WHERE ${hostAppsWhere(projectId, clientId)} ORDER BY ${HOST_APP_ORDER} LIMIT 1)`;

/** The host's apps in a project, as `a`: the mcp_clients of the family's client id, not deleted -- hostAppIn's and hostAppsIn's one predicate. */
const hostAppsWhere = (projectId: SQLWrapper, clientId: SQLWrapper) => sql`a.project_id = ${projectId} AND a.kind = 'mcp_client' AND a.mcp_client_id = ${clientId}
        AND a.deleted_at IS NULL`;

/** Of the host's apps, the one whose limit the host takes first: the least limit, none counted as no limit, then the least id -- one order. */
const HOST_APP_ORDER = sql`a.requests_per_minute ASC NULLS LAST, a.app_id`;

/**
 * An MCP host's levels of the clear in a project: its apps' level and their approval, the
 * narrowest of them where it has two -- forbidden where one forbids it, approved where every one is. No app, no level of its own, and
 * unverified: a host no administrator registered is no host one approved.
 */
export type HostClear = { readonly app: ClearLevel | null; readonly host: HostApproval };

/** The host's apps as one column of the search's admission: the app its limit takes, a pair or none, whether one forbids the clear, whether every one is approved. */
type HostAppsColumn = readonly [readonly [string, number | null] | null, boolean | null, boolean | null];

/**
 * The host's apps in a project read once, a column of the hosted MCP's search admission: the app its limit takes, in hostAppIn's order,
 * and of them all whether one forbids the clear and whether every one is approved; for none, none, null and null.
 */
export const hostAppsIn = (projectId: SQLWrapper, clientId: SQLWrapper) => sql<HostAppsColumn>`(SELECT pg_catalog.jsonb_build_array(
        (pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(a.app_id, a.requests_per_minute) ORDER BY ${HOST_APP_ORDER}) -> 0),
        pg_catalog.bool_or(a.clear_policy = 'forbidden'), pg_catalog.bool_and(a.clear_approval = 'approved'))
    FROM core.apps a WHERE ${hostAppsWhere(projectId, clientId)})`;

/** The host's app and its levels as the column read them: for none, no app, no level of its own, and unverified. */
export function hostAppsOf(column: HostAppsColumn | null): { readonly app: HostApp | null; readonly clear: HostClear } {
    const [app, forbids, approved] = column ?? [null, null, null];
    return { app: hostAppOf(app), clear: Object.freeze({ app: forbids === null ? null : forbids ? 'forbidden' : 'on_request', host: approved === true ? 'approved' : 'unverified' }) };
}

/**
 * The strictest app of an MCP host among the projects its subject owns, each live, a column of the credential's read, which names no
 * project: an mcp_client of the family's client id, not deleted, with a limit; the least limit, then the least id. Those alone, since
 * an administrator adds a person unasked (people.ts): who administers a project the subject owns sets that rate, and no one else.
 */
const strictestHostApp = (subject: SQLWrapper, clientId: SQLWrapper) => sql<readonly [string, number | null] | null>`(SELECT pg_catalog.jsonb_build_array(a.app_id, a.requests_per_minute)
        FROM core.apps a JOIN core.projects p ON p.project_id = a.project_id AND p.deleted_at IS NULL AND p.owner_id = ${subject}
        WHERE a.kind = 'mcp_client' AND a.mcp_client_id = ${clientId} AND a.deleted_at IS NULL AND a.requests_per_minute IS NOT NULL
        ORDER BY a.requests_per_minute, a.app_id LIMIT 1)`;

/** The caller a statement's credential names, whose own it makes what was drawn of a call: its subject and its host's client id. */
type CallerColumns = { readonly subject: SQLWrapper; readonly clientId: SQLWrapper };

/** The caller's own of what was drawn of a call for none, in lowercase hex, as callersOwn writes the text it is the SHA-256 of (packages/masker-wire). */
const ownOf = (caller: CallerColumns, what: keyof typeof CALLERS_OWN, drawn: SQLWrapper) => sql<string>`pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
        ${CALLERS_OWN[what]}::pg_catalog.text || E'\\n' || ${drawn} || E'\\n' || ${caller.clientId} || E'\\n' || ${caller.subject}, 'UTF8')), 'hex')`;

/**
 * The job of a call of the hosted MCP's, as namedJob reads a key's: of the keys that the same call may have been written under, each made its caller's, the
 * first that names a job whose memory is the call's there. Another write's, of the same arguments and longer before, has the key of the time before and
 * another memory: it is none of this one's. A memory's id by its digits after the first, which its form takes a bit of. A subquery of one row at the most for
 * each key, which the planner runs as one probe of ingest_jobs_operation_uq by all its columns; a plain join to the list may read every job the caller has.
 */
function calledJob(db: Executor, caller: CallerColumns, keys: readonly EdgeCallKey[]) {
    const asked = JSON.stringify(keys.map(({ keyDigest, memories }, at) => ({ at, key_digest: keyDigest, memories })));
    const probed = db.select(NAMED_JOB).from(ingestJobs).where(and(
        eq(ingestJobs.actorKind, 'subject'), sql`${ingestJobs.actorId} = ${caller.subject}`, sql`${ingestJobs.idempotencyKeyDigest} = ${ownOf(caller, 'key', sql`c.key_digest`)}`,
        sql`pg_catalog.substr(${ingestJobs.memoryId}, 2) IN (SELECT pg_catalog.substr(${ownOf(caller, 'memory', sql`d.memory`)}, 2, 31) FROM pg_catalog.unnest(c.memories) AS d(memory))`,
    )).limit(1).as('probed_job');
    const { jobId, requestFingerprint, state, documentId, documentVersion, replacesDocument, replacesBecause } = probed;
    return jobNamed(db.select({ jobId, requestFingerprint, state, documentId, documentVersion, replacesDocument, replacesBecause })
        .from(sql`pg_catalog.jsonb_to_recordset(${asked}::pg_catalog.jsonb) AS c(at pg_catalog.int4, key_digest pg_catalog.text, memories pg_catalog.text[])`)
        .innerJoinLateral(probed, sql`true`).orderBy(sql`c.at`).limit(1).as('named_job'));
}

/** The edge's admission of an ingest in one statement: the live credential `proof` names, its subject's write facts in `scope`'s Space, what
 * a masking carries, the job of (its subject, the key's digest), or, of a call of the hosted MCP's, of any of the keys it may have been written under, made
 * its caller's here (calledJob); none live, only whether a bound one holds the digest. The logout clock on
 * the credential's snapshot, the ticket's order (logoutEpoch.ts); the subject's epoch row written at 0 where
 * the snapshot holds none, waiting on no kill that updates one, so that the enqueue's FOR SHARE behind the subject's lock always finds the
 * row a kill updates. The credential a CTE the insert and the FROM read, run once: a subquery in each is parsed, planned and run twice. */
export async function readEdgeAdmission(
    db: Executor, scope: SpaceScope, proof: EdgeCredentialProof, operation: string | readonly EdgeCallKey[], prior: PriorAdmission | null = null, page: NamedPage | null = null,
    replaces: string | null = null, copies: readonly string[] = [],
): Promise<EdgeAdmissionFacts> {
    const credential = db.$with('edge_credential').as(liveEdgeCredential(db, proof));
    const epochRow = epochRowWritten(db, credential);
    const clusterId = comparable(scope.clusterId);
    const { live, grant, spaceState, spaceEpoch, membership } = factParts(db, comparable(scope.projectId), clusterId, credential.subject, false);
    const operationJob = typeof operation === 'string' ? namedJob(db, 'subject', credential.subject, operation) : calledJob(db, credential, operation);
    // A call's own key, its caller's: what its ticket names, and its job is written under. A client's key is named before the statement.
    const ownKey = typeof operation === 'string' ? null : ownOf(credential, 'key', sql`${operation[0]!.keyDigest}::pg_catalog.text`);
    const { job } = operationJob;
    const parts = carriedParts(live.projectId, clusterId, spaceEpoch, job, replaces !== null, profileOfRow(live.maskingVersion, live.maskingOff));
    const [row] = await rowsOrFailure(db.with(credential, epochRow).select({
        sessionId: credential.sessionId,
        subject: credential.subject,
        audience: credential.audience,
        logoutOrder: logoutOrder(),
        clientId: credential.clientId,
        redirectClass: credential.redirectClass,
        resource: credential.resource,
        bound: boundUnder(proof),
        incarnationId: live.incarnationId,
        status: live.status,
        state: live.state,
        subjectIsOwner: sql<boolean>`coalesce(${live.ownerId} = ${credential.subject}, false)`,
        subjectIsAdministrator: sql<boolean>`${exists(grant)}`,
        spaceState: sql<string | null>`${spaceState}`,
        currentEpoch: sql<number | null>`${spaceEpoch}`,
        subjectIsMember: sql<boolean>`${exists(membership)}`,
        roots: parts.roots,
        epochKeys: parts.epochKeys,
        job: parts.job,
        known: parts.known,
        vetoes: parts.vetoes,
        registryGeneration: parts.registryGeneration,
        maskingProfile: parts.maskingProfile,
        erasureMark: parts.erasureMark,
        // A ticket for a live credential whose key names no job, but where the edge admits again its first admission's request, of this subject; and of a
        // call, of its own key, which a client's is held to before the statement (edgeRoutes.ts).
        receiptTicket: ticketColumn(sql`${credential.sessionId} IS NOT NULL AND NOT EXISTS (${job}) AND ${ownKey === null ? sql`${prior?.subject ?? null}::pg_catalog.text IS DISTINCT FROM ${credential.subject}`
            : sql`(${prior?.subject ?? null}::pg_catalog.text IS DISTINCT FROM ${credential.subject} OR ${prior?.keyDigest ?? null}::pg_catalog.text IS DISTINCT FROM ${ownKey})`}`),
        ...(ownKey === null ? {} : { operationKey: ownKey }),
        documentSession: sessionColumn(db, page, { projectId: live.projectId, clusterId, owner: { kind: 'subject', id: credential.subject } }, job),
        ...(proof.audience === 'edge-mcp' ? { hostApp: hostAppIn(live.projectId, credential.clientId) } : {}),
        ...(replaces === null ? {} : { candidates: gateCandidates(db, { subject: credential.subject }, live.projectId, replacedSpaceOf(db, live.projectId, replaces)) }),
        // The tags the payload copies, read in clear by the edge: a writing of a live Space its subject reads in clear of each, with that
        // Space's facts for the request's gate, and an MCP host's levels.
        ...(copies.length === 0 ? {} : {
            copied: copiedColumn(db, live.projectId, { kind: 'subject', subject: credential.subject }, copies, job),
            ...(proof.audience === 'edge-mcp' ? { hostClear: hostAppsIn(live.projectId, credential.clientId) } : {}),
        }),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(credential, sql`true`)
        .leftJoin(live, sql`${credential.sessionId} IS NOT NULL`)
        .leftJoinLateral(operationJob.row, sql`true`));
    if (row === undefined || row.sessionId === null || row.subject === null || row.audience === null) return { credential: null, bound: row?.bound === true };
    const admitted: AdmittedEdgeCredential = Object.freeze({ sessionId: row.sessionId, subject: row.subject, audience: row.audience as EdgeAudience, family: familyOf(row) });
    const read = carriedOf(row as {
        readonly roots: readonly WrapRow[]; readonly epochKeys: readonly WrapRow[]; readonly job: Parameters<typeof carriedOf>[0]['job']; readonly known: KnownRow;
        readonly vetoes: VetoRow; readonly registryGeneration: unknown; readonly maskingProfile: unknown; readonly erasureMark: unknown;
    });
    const { session: documentSession, known: proposed } = readSession(row.documentSession as SessionRow | null);
    const candidates = replaces === null ? null : gateOf((row as { candidates?: Parameters<typeof gateOf>[0] }).candidates ?? null);
    const copied = (row as { copied?: CopiedColumn | null }).copied ?? null;
    const copyLevels: CopyLevels = proof.audience === 'edge-mcp'
        ? { key: null, ...hostAppsOf((row as { hostClear?: Parameters<typeof hostAppsOf>[0] }).hostClear ?? null).clear } : { key: null, app: null, host: null };
    const operationKey = typeof operation === 'string' ? operation : (row as { operationKey: string }).operationKey;
    const carried = { ...read, known: knownWithSession(proposed, read.known), operationKey, receiptTicket: ticketOf(row.receiptTicket), documentSession, candidates, copied, copyLevels };
    const app = hostAppOf((row as HostAppRow).hostApp ?? null);
    const order = clockValue(row.logoutOrder);
    if (row.status === null || row.state === null || row.incarnationId === null) return { credential: admitted, facts: NO_PROJECT, incarnationId: null, ...carried, hostApp: app, logoutOrder: order };
    return {
        credential: admitted,
        facts: factsOf({
            status: row.status, state: row.state, subjectIsOwner: row.subjectIsOwner, subjectIsAdministrator: row.subjectIsAdministrator,
            spaceState: row.spaceState, currentEpoch: row.currentEpoch, subjectIsMember: row.subjectIsMember,
        }),
        incarnationId: row.incarnationId,
        ...carried,
        hostApp: app,
        logoutOrder: order,
    };
}

/** A live edge credential as a read alone names it: its row, its subject, and for an MCP host's its family's client. */
export type HeldEdgeCredential = { readonly sessionId: string; readonly subject: string; readonly clientId: string | null };

export type EdgeJobRead =
    | { readonly credential: null; readonly bound: boolean }
    | {
        readonly credential: HeldEdgeCredential;
        readonly job: IngestJobView | null;
        /** An MCP host's app in the job's project, as the admission reads one in the Space's; none for the REST edge, a host not registered, or no job. */
        readonly hostApp: HostApp | null;
    };

/**
 * The credential `proof` names, live, the job `jobId` of the project `projectId` its subject sees, and for an MCP host's the host's app in
 * the job's project, in one statement.
 */
export async function readEdgeJob(db: Executor, target: JobAsked, proof: EdgeCredentialProof): Promise<EdgeJobRead> {
    const credential = liveEdgeCredential(db, proof).as('edge_credential');
    let rows;
    try {
        rows = await db.select({
            sessionId: credential.sessionId,
            subject: credential.subject,
            ...(proof.audience === 'edge-mcp' ? { host: hostColumn(credential.clientId, hostAppIn(ingestJobs.projectId, credential.clientId)) } : {}),
            bound: boundUnder(proof),
            jobId: ingestJobs.jobId,
            state: publicJobState(ingestJobs.state),
            attempts: ingestJobs.attempts,
            enqueuedAt: ingestJobs.enqueuedAt,
            finishedAt: ingestJobs.finishedAt,
            outcome: jsonbAsStored(ingestJobs.outcome).as('outcome'),
            documentId: ingestJobs.documentId,
            documentVersion: ingestJobs.documentVersion,
            ...laterStagesAsked(target),
        }).from(sql`(SELECT 1) AS presented`).leftJoin(credential, sql`true`).leftJoin(ingestJobs, and(
            eq(ingestJobs.jobId, target.jobId),
            eq(ingestJobs.projectId, target.projectId),
            jobSeenBy(db, credential.subject, { actorKind: ingestJobs.actorKind, actorId: ingestJobs.actorId, projectId: ingestJobs.projectId }),
        ));
    } catch (error) {
        // The failure's code as the job's own read names it: the first of the chain's that is a string, a connection's among them.
        throw new IngestJobReadFailure(failureCode(error));
    }
    const [row] = rows;
    if (row === undefined || row.sessionId === null || row.subject === null) return { credential: null, bound: row?.bound === true };
    const { host } = row as { readonly host?: HostColumn | null };
    const held = Object.freeze({ sessionId: row.sessionId, subject: row.subject, clientId: host?.[0] ?? null });
    if (row.jobId === null || row.state === null || row.attempts === null || row.enqueuedAt === null) return { credential: held, job: null, hostApp: null };
    return {
        credential: held,
        job: Object.freeze({
            jobId: row.jobId, state: row.state as PublicJobState, attempts: row.attempts, enqueuedAt: row.enqueuedAt, finishedAt: row.finishedAt,
            outcome: row.outcome as IngestJobOutcome | null, documentId: row.documentId, version: row.documentVersion, laterStages: laterStagesOf(row),
        }),
        hostApp: hostAppOf(host?.[1] ?? null),
    };
}

/** The credential's read alone failed: its code, the first string of the failure's chain, as the job's read names its own. */
export class EdgeCredentialReadFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`the edge credential could not be read${code === null ? '' : `: ${code}`}`);
        this.name = 'EdgeCredentialReadFailure';
        this.code = code;
    }
}

export type EdgeCredentialRead =
    | { readonly credential: null; readonly bound: boolean }
    | {
        readonly credential: HeldEdgeCredential;
        /** For an MCP host's: the strictest of the host's apps with a limit among the projects its subject owns; else none. */
        readonly hostApp: HostApp | null;
    };

/**
 * The credential `proof` names, live for its audience, alone, and for an MCP host's the strictest app of its host, in one statement, no
 * lock and no write: the hosted MCP's read before a method no other call admits. No live credential: whether a bound one holds the digest.
 */
export async function readEdgeCredential(db: Executor, proof: EdgeCredentialProof): Promise<EdgeCredentialRead> {
    const credential = liveEdgeCredential(db, proof).as('edge_credential');
    let rows;
    try {
        rows = await db.select({
            sessionId: credential.sessionId, subject: credential.subject,
            host: hostColumn(credential.clientId, strictestHostApp(credential.subject, credential.clientId)), bound: boundUnder(proof),
        }).from(sql`(SELECT 1) AS presented`).leftJoin(credential, sql`true`);
    } catch (error) {
        throw new EdgeCredentialReadFailure(failureCode(error));
    }
    const [row] = rows;
    if (row === undefined || row.sessionId === null || row.subject === null) return { credential: null, bound: row?.bound === true };
    return { credential: Object.freeze({ sessionId: row.sessionId, subject: row.subject, clientId: row.host?.[0] ?? null }), hostApp: hostAppOf(row.host?.[1] ?? null) };
}
