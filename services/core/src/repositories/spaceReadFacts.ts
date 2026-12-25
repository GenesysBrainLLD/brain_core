// What a read's FIRST STATEMENT reads, for the kernel's request gate (packages/kernel-authorization, decideRequestRead): the credential by its
// own predicate, the project -- its reader's ownership and live administrator grant (core.project_admins) --, and the reader's CANDIDATES:
// every live Space of the project with the subject's live membership in it, or the Spaces of a key's two cones, one gone as none, each with its
// current epoch and its parts' generations (search/readerView.ts); with what the masker's call carries -- the roots, the registry's
// generation, the families the project's switches forbid and release -- and, for an opened tool, the catalog's names. ONE statement, so one
// snapshot, and no lock. It binds no Space: the ones a request names are compared with the candidates in memory (http/readGate.ts). The
// Spaces' list reads the same candidates with their names, and the families the switches release, in its own one statement
// (readSpacesUnderSession and the two beside it). Data access only, nothing decided here. A tombstoned project, Space, grant or membership
// reads as no row, and a project's id no row can hold (a NUL, a lone surrogate) as no project, never sent. No credential that holds reads
// no project; a key's facts hold no subject's.

import { and, eq, exists, isNull, sql, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { DelegatedNamespace, SpaceReadFacts, SpaceReadSpaceFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import type { ApiKey, ApiKeyProof } from '../keys/apiKeys.ts';
import type { ClientKeyJwk } from '../keys/clientKey.ts';
import type { ExitFamily, MaskingProfile, ToolCatalog, Vetoes } from '../../../../packages/masker-wire/src/index.ts';
import { apiKeys, projectAdmins, projects, vocabularyParts } from '../schema/index.ts';
import { candidatesColumn, gateCandidates, gateOf, namedCandidates, namedOf, vocabularyPart, type CandidatesOf, type GateCandidate, type NamedCandidate, type ViewParts } from './spaceCandidates.ts';
import type { Session, SessionProof, SessionRefusal } from '../session/ports.ts';
import { apiKeyOf, keyRefused, presentedApiKey, type ApiKeyRefusal } from './apiKeys.ts';
import { liveSession, sessionKeysOf, underAnotherKey } from './authenticationSessions.ts';
import { boundUnder, hostAppIn, hostAppOf, hostAppsIn, hostAppsOf, type HostApp, type HostAppRow, type HostClear } from './edgeAdmission.ts';
import { namedEndUser } from './endUsers.ts';
import { liveEdgeCredential, type EdgeAudience, type EdgeCredentialProof } from './edgeCredential.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { exitSwitchesColumn, exitSwitchesOf } from './exitSwitches.ts';
import { catalogColumn, catalogOf, typePageColumn, type ListedVersion, type TypePageAsk } from './catalogNames.ts';
import { carriedOf, carriedParts, keyOwner, ownerRead, registryGenerationColumn, type CarriedWrap, type DocumentOwner, type VetoRow, type WrapRow } from './sealedIngestFacts.ts';
import { profileOfRow } from './maskingProfile.ts';
import { errorChain } from './postgresError.ts';
import {
    listColumns, madeConversation, madeOf, type ConversationListAsk, type ConversationMade, type ListedConversation, type MadeRow,
} from './conversations.ts';
import {
    deletionColumns, historyColumns, historyOf, turnColumns, turnOf, type DeletionColumnsInput, type DeletionRow, type HistoryColumnsInput, type HistoryRead,
    type TurnColumnsInput, type TurnRead, type TurnRow,
} from './conversationTurns.ts';

/**
 * The facts could not be read, reduced to a code: the first a cause under the failure carries, the driver's for a connection or
 * Postgres' SQLSTATE, else none. Never the driver's error, whose message carries the statement and every parameter -- the subject, the
 * scope, the project --; whether the failure may clear is the code's (statementFailures.ts, isTransientStatementFailure).
 */
export class SpaceReadFactsFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`the request's facts could not be read${code === null ? '' : `: ${code}`}`);
        this.name = 'SpaceReadFactsFailure';
        this.code = code;
    }
}

/** The statement's rows, or its failure as a SpaceReadFactsFailure. */
async function rowsOrFailure<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        let code: string | null = null;
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') {
                code = e.code;
                break;
            }
        }
        throw new SpaceReadFactsFailure(code);
    }
}

/** A project's id as a statement may compare it: one no row can hold compares as none, which equals nothing. */
function comparable(projectId: string): string | null {
    return holdsUnstorableCharacter(projectId) ? null : projectId;
}

/** A live administrator grant, in the statement's project, of the subject its column names. */
function liveGrant(subject: SQLWrapper) {
    return and(eq(projectAdmins.projectId, projects.projectId), eq(projectAdmins.subject, sql`${subject}`), isNull(projectAdmins.revokedAt));
}

/** The gate's facts of a request's project and reader, the Spaces aside: the ones it names are compared with the candidates (http/readGate.ts). */
export type ProjectReadFacts = { readonly projectId: string; readonly subject: string | null; readonly project: SpaceReadFacts['project'] };

/** The project's facts as a statement's row holds them: no status where it is absent or tombstoned. */
function projectFactsOf(projectId: string, subject: string | null, row: {
    readonly status: string | null; readonly incarnationId: string | null; readonly subjectIsOwner: boolean; readonly subjectIsAdministrator: boolean;
}): ProjectReadFacts {
    const { status, incarnationId, subjectIsOwner, subjectIsAdministrator } = row;
    return { projectId, subject, project: status === null || incarnationId === null ? null : { status, incarnationId, subjectIsOwner, subjectIsAdministrator } };
}

/** A candidate Space as the first statement read it: its facts for the gate, its current epoch, none where it is gone, and its parts' generations (int8, as text). */
export type CandidateSpace = {
    readonly facts: SpaceReadSpaceFacts;
    readonly currentEpoch: number | null;
    /** The Space's published part, and the reader's namespace's published and unpublished parts in it; null where the database holds none. */
    readonly generations: { readonly space: string | null; readonly published: string | null; readonly unpublished: string | null };
};

/** A candidate the gate alone reads, in the shape it decides: of no epoch and no generation, where its reader hands nothing to the masker. */
export const epochless = (candidate: GateCandidate): CandidateSpace => ({ facts: candidate.facts, currentEpoch: null, generations: { space: null, published: null, unpublished: null } });

/** A reader's candidates, which its view (services/core/src/search/readerView.ts) and the Spaces of its request are decided from, and the catalog's part's generation. */
export type ViewCandidates = { readonly spaces: readonly CandidateSpace[]; readonly catalog: string | null };

/** What a first statement carries beside the project's facts, read on its one snapshot: the masker's call's, and the candidates. */
export type SearchCarry = {
    readonly roots: readonly CarriedWrap[];
    /** The project's vetoes, read beside the generation (sealedIngestFacts.ts, vetoesOf): no join a question's masking makes crosses one. */
    readonly vetoes: Vetoes;
    readonly registryGeneration: number;
    /** The project's masking profile, read beside the generation (sealedIngestFacts.ts, profileOf): what a question's and a turn's maskings run under. */
    readonly maskingProfile: MaskingProfile;
    readonly view: ViewCandidates;
};

/** A statement that finds no job: what carriedParts reads under for a read, which names no operation's key. */
const NO_JOB = sql`SELECT NULL::pg_catalog.text AS job_id, NULL::pg_catalog.text AS request_fingerprint, NULL::pg_catalog.text AS state,
    NULL::pg_catalog.text AS document_id, NULL::pg_catalog.int4 AS document_version WHERE false`;

/** A candidate as the statement's column holds it: its id, the subject's membership, whether the Space's row is live, its epoch, its three generations. */
type CandidateRow = readonly [string, boolean, boolean, number | null, string | null, string | null, string | null];

/** The search's candidates, each with whether its row is live, its epoch and the generations of its published part and of the namespace's two parts in it; and the catalog's. */
function viewColumns(db: Executor, reader: { readonly subject: SQLWrapper } | { readonly keySpaces: SQLWrapper; readonly keyReadSpaces: SQLWrapper; readonly owner: DocumentOwner }) {
    const owner = 'subject' in reader ? { kind: 'subject', id: reader.subject } : reader.owner;
    const parts: ViewParts = [vocabularyPart(db, 'space_part', 'space', '', '', projects.projectId), vocabularyPart(db, 'published_part', 'published', owner.kind, owner.id, projects.projectId),
        vocabularyPart(db, 'unpublished_part', 'unpublished', owner.kind, owner.id, projects.projectId)];
    const catalog = db.select({ generation: sql`${vocabularyParts.generation}::pg_catalog.text` }).from(vocabularyParts).where(and(eq(vocabularyParts.projectId, projects.projectId),
        eq(vocabularyParts.kind, 'catalog'), eq(vocabularyParts.spaceId, ''), eq(vocabularyParts.ownerKind, ''), eq(vocabularyParts.ownerId, '')));
    return { viewSpaces: candidatesColumn<CandidateRow>(db, reader, parts, projects.projectId), catalogGeneration: sql<string | null>`(${catalog})` };
}

/** The candidates as the statement read them. */
function viewOf(rows: CandidateRow[] | null, catalog: string | null): ViewCandidates {
    return {
        spaces: (rows ?? []).map(([spaceId, subjectIsMember, live, currentEpoch, space, published, unpublished]) => ({
            facts: { spaceId, subjectIsMember, live },
            currentEpoch,
            generations: { space, published, unpublished },
        })),
        catalog,
    };
}

/**
 * The carry's columns, by the statement's project, whose row it holds: the roots, the vetoes and the registry's generation (carriedParts), and
 * the masking profile off the row itself, so that a statement that reads no project reads none for it.
 */
function searchCarryColumns() {
    const parts = carriedParts(projects.projectId, null, sql`NULL`, NO_JOB);
    return { roots: parts.roots, vetoes: parts.vetoes, registryGeneration: parts.registryGeneration, maskingProfile: profileOfRow(projects.maskingVersion, projects.maskingOff) };
}

function searchCarryOf(row: {
    readonly roots: readonly WrapRow[] | null; readonly vetoes: VetoRow | null; readonly registryGeneration: unknown; readonly maskingProfile: unknown; readonly viewSpaces: CandidateRow[] | null;
    readonly catalogGeneration: string | null;
}): SearchCarry {
    const carried = carriedOf({
        roots: row.roots ?? [], epochKeys: [], job: null, known: [], vetoes: row.vetoes ?? [], registryGeneration: row.registryGeneration, maskingProfile: row.maskingProfile, erasureMark: 0,
    });
    return { roots: carried.roots, vetoes: carried.vetoes, registryGeneration: carried.registryGeneration, maskingProfile: carried.maskingProfile, view: viewOf(row.viewSpaces, row.catalogGeneration) };
}

/** What a first statement reads beside the search's: the catalog's names, for an opened tool whose call names them; a chat turn's columns; a history's page. */
export type SearchFactsOptions = {
    readonly catalog?: boolean; readonly turn?: Omit<TurnColumnsInput, 'actor' | 'owner'>; readonly history?: Omit<HistoryColumnsInput, 'owner'>;
};
type CatalogRow = { readonly catalog?: Array<[string, string[][]]> | null };
/** A turn's columns where the statement read them (conversationTurns.ts), none for a search's or a tool's. */
const turnRead = (row: object, options: SearchFactsOptions): TurnRead | null => (options.turn === undefined ? null : turnOf(row as TurnRow));
/** A history's page where the statement read it, none for any other read. */
const historyRead = (row: object, options: SearchFactsOptions): HistoryRead | null => (options.history === undefined ? null
    : historyOf(row as Parameters<typeof historyOf>[0], options.history.limit));

export type SearchFactsUnderSession =
    | { readonly session: null }
    | {
        readonly session: Session; readonly facts: ProjectReadFacts; readonly carry: SearchCarry; readonly catalog: ToolCatalog | null;
        /** The families the project's exit switches forbid (policy.ts), its policy's level of the clear. */
        readonly forbidden: readonly ExitFamily[];
        /** The families the project's switches release to a model (policy.ts). */
        readonly released: readonly ExitFamily[];
        readonly turn: TurnRead | null;
        readonly history: HistoryRead | null;
    };

/**
 * A sealed read's first statement under a session: the session `proof` names, live at its instant, with the keys that verify the envelope's
 * proof; the project, its subject's ownership and grant, a join, read once; the candidates; and what the masker's call carries. No live
 * session: no row, and no project read.
 */
export async function readSearchFactsUnderSession(db: Executor, scope: { readonly projectId: string }, proof: SessionProof,
    options: SearchFactsOptions = {}): Promise<SearchFactsUnderSession> {
    const session = liveSession(db, proof).as('live_session');
    const [row] = await rowsOrFailure(db.select({
        sessionId: session.sessionId, sessionSubject: session.subject, sessionExpiresAt: session.expiresAt, sessionUse: session.use,
        profile: session.profile, clientKeyJwk: session.clientKeyJwk, clientKeyThumbprint: session.clientKeyThumbprint,
        previousKeyJwk: session.previousKeyJwk, previousKeyThumbprint: session.previousKeyThumbprint, previousKeyUntil: session.previousKeyUntil,
        status: projects.status, incarnationId: projects.incarnationId,
        subjectIsOwner: sql<boolean>`coalesce(${projects.ownerId} = ${session.subject}, false)`,
        subjectIsAdministrator: sql<boolean>`${projectAdmins.projectId} IS NOT NULL`,
        ...searchCarryColumns(), ...viewColumns(db, { subject: session.subject }), ...(options.catalog === true ? { catalog: catalogColumn(db, projects.projectId) } : {}),
        ...(options.turn === undefined ? {} : turnColumns(db, projects.projectId, { ...options.turn, actor: { kind: 'subject', id: session.subject }, owner: { kind: 'subject', id: session.subject } })),
        ...(options.history === undefined ? {} : historyColumns(projects.projectId, { ...options.history, owner: { kind: 'subject', id: session.subject } })),
        switches: exitSwitchesColumn(projects.projectId),
    })
        .from(session)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt)))
        .leftJoin(projectAdmins, liveGrant(session.subject)));
    if (row === undefined) return { session: null };
    const vouched: Session = Object.freeze({ sessionId: row.sessionId, subject: row.sessionSubject, expiresAt: row.sessionExpiresAt, use: row.sessionUse as Session['use'], key: sessionKeysOf(row) });
    return {
        session: vouched, facts: projectFactsOf(scope.projectId, vouched.subject, row), carry: searchCarryOf(row), catalog: catalogOf((row as CatalogRow).catalog),
        ...exitSwitchesOf(row.switches), turn: turnRead(row, options), history: historyRead(row, options),
    };
}

export type SearchFactsUnderApiKey =
    | { readonly key: null; readonly reason: 'no_live_key' | 'client_proof_invalid' }
    | {
        readonly key: ApiKey; readonly clientKey: { readonly jwk: ClientKeyJwk; readonly thumbprint: string }; readonly facts: ProjectReadFacts; readonly carry: SearchCarry;
        readonly catalog: ToolCatalog | null;
        /** The families the project's exit switches forbid (policy.ts), its policy's level beside the key's and its app's. */
        readonly forbidden: readonly ExitFamily[];
        /** The families the project's switches release to a model (policy.ts). */
        readonly released: readonly ExitFamily[];
        /** The namespace the statement composed (keyOwner), which the key reads in: none where no row of the key's app holds the end user named. */
        readonly owner: DelegatedNamespace | null;
        readonly turn: TurnRead | null;
        readonly history: HistoryRead | null;
    };

/**
 * A sealed read's first statement under an API key: the key the bearer's digest names, its thumbprint held to the envelope proof's kid in
 * memory (keyRefused); the project; the row of the end user the request names, of the key's app; its cones' Spaces, with the parts of the
 * namespace it reads in, its app's or hers; what the masker's call carries. No key that holds, no project; no row of hers, no namespace of hers.
 */
export async function readSearchFactsUnderApiKey(
    db: Executor, scope: { readonly projectId: string; readonly endUser?: string }, proof: ApiKeyProof, options: SearchFactsOptions = {},
): Promise<SearchFactsUnderApiKey> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const clientKey = db.select({ jwk: jsonbAsStored(apiKeys.clientKeyJwk) }).from(apiKeys).where(eq(apiKeys.keyId, key.keyId));
    const named = scope.endUser === undefined ? null : namedEndUser(db, scope.endUser, key);
    const owner = keyOwner(key.appId, named);
    const read = db.select({
        keyId: key.keyId, keyProjectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, keySpaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
        operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
        clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds,
        clientKeyJwk: sql<ClientKeyJwk | null>`(${clientKey})`,
        status: projects.status, incarnationId: projects.incarnationId,
        ownerId: sql<string | null>`${owner.id}`,
        ...searchCarryColumns(), ...viewColumns(db, { keySpaces: key.spaceIds, keyReadSpaces: key.readSpaceIds, owner }),
        ...(options.catalog === true ? { catalog: catalogColumn(db, projects.projectId) } : {}),
        ...(options.turn === undefined ? {} : turnColumns(db, projects.projectId, { ...options.turn, actor: { kind: 'api_key', id: key.lineageId }, owner })),
        ...(options.history === undefined ? {} : historyColumns(projects.projectId, { ...options.history, owner })),
        switches: exitSwitchesColumn(projects.projectId),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(key, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${key.holds}`));
    const [row] = await rowsOrFailure(named === null ? read : read.leftJoin(named.row, named.on));
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null || row.clientKeyJwk === null || row.clientKeyThumbprint === null) return { key: null, reason: refusal ?? 'no_live_key' };
    const held = apiKeyOf({ ...row, projectId: row.keyProjectId, spaceIds: row.keySpaceIds } as Parameters<typeof apiKeyOf>[0]);
    const facts = projectFactsOf(scope.projectId, null, { ...row, subjectIsOwner: false, subjectIsAdministrator: false });
    return {
        key: held, clientKey: { jwk: row.clientKeyJwk, thumbprint: row.clientKeyThumbprint }, facts, carry: searchCarryOf(row), catalog: catalogOf((row as CatalogRow).catalog),
        owner: ownerRead(named, row.ownerId), ...exitSwitchesOf(row.switches), turn: turnRead(row, options), history: historyRead(row, options),
    };
}

/** What the edge's admission of a search read: no live credential, and whether a bound one holds the digest; or the credential and its facts. */
export type EdgeSearchFacts =
    | { readonly credential: null; readonly bound: boolean }
    | {
        readonly credential: { readonly sessionId: string; readonly subject: string; readonly audience: EdgeAudience; readonly clientId: string | null };
        readonly facts: ProjectReadFacts;
        readonly carry: SearchCarry;
        /** An MCP host's app in the project, the family's client, read with its levels (edgeAdmission.ts, hostAppsIn); none for the REST edge, never read. */
        readonly hostApp: HostApp | null;
        /** An MCP host's levels of the clear, the narrowest of its apps in the project, read with its app (edgeAdmission.ts, hostAppsIn); none for the REST edge, never read. */
        readonly hostClear: HostClear | null;
        /** The families the project's exit switches forbid (policy.ts). */
        readonly forbidden: readonly ExitFamily[];
        /** The families the project's switches release to a model (policy.ts). */
        readonly released: readonly ExitFamily[];
    };

/** The host's column of the edge's search admission: an MCP host's app and its levels, in one read of its apps; none at the REST edge. */
type HostRow = { readonly host?: Parameters<typeof hostAppsOf>[0] };

/**
 * The edge's admission of a search, one statement: the edge credential `proof` names, live (edgeCredential.ts), its project, its subject's
 * ownership and grant, the candidates, what the masking carries, and an MCP host's app with its levels of the clear, its apps read once;
 * the REST edge's, whose credential has no host, reads no app. No live credential: whether a bound one holds the digest, and nothing past it read.
 */
export async function readEdgeSearchFacts(db: Executor, scope: { readonly projectId: string }, proof: EdgeCredentialProof): Promise<EdgeSearchFacts> {
    const credential = liveEdgeCredential(db, proof).as('edge_credential');
    const [row] = await rowsOrFailure(db.select({
        sessionId: credential.sessionId, subject: credential.subject, audience: credential.audience, clientId: credential.clientId, bound: boundUnder(proof),
        status: projects.status, incarnationId: projects.incarnationId,
        subjectIsOwner: sql<boolean>`coalesce(${projects.ownerId} = ${credential.subject}, false)`,
        subjectIsAdministrator: sql<boolean>`${projectAdmins.projectId} IS NOT NULL`,
        ...searchCarryColumns(), ...viewColumns(db, { subject: credential.subject }),
        ...(proof.audience === 'edge-mcp' ? { host: hostAppsIn(projects.projectId, credential.clientId) } : {}),
        switches: exitSwitchesColumn(projects.projectId),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(credential, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${credential.sessionId} IS NOT NULL`))
        .leftJoin(projectAdmins, liveGrant(credential.subject)));
    if (row === undefined || row.sessionId === null || row.subject === null || row.audience === null) return { credential: null, bound: row?.bound === true };
    const held = Object.freeze({ sessionId: row.sessionId, subject: row.subject, audience: row.audience as EdgeAudience, clientId: row.clientId });
    const { host } = row as HostRow;
    const read = host === undefined ? { app: null, clear: null } : hostAppsOf(host);
    return {
        credential: held, facts: projectFactsOf(scope.projectId, held.subject, row), carry: searchCarryOf(row), hostApp: read.app, hostClear: read.clear,
        ...exitSwitchesOf(row.switches),
    };
}

/** What a list of the Spaces reads beside them: a page of the catalog, the catalog's list's (http/typeRoutes.ts, listTypes); none unless asked. */
export type Listed = { readonly types?: TypePageAsk };

export type SpacesUnderSession =
    | { readonly session: null; readonly reason: SessionRefusal }
    | {
        readonly session: Session; readonly facts: ProjectReadFacts; readonly spaces: readonly NamedCandidate[];
        /** The families the project's switches release to a model (policy.ts). */
        readonly released: readonly ExitFamily[];
        /** The catalog's page, where the list asked for it. */
        readonly types: readonly ListedVersion[] | null;
    };

/**
 * The Spaces' list under a session, one statement: the session `proof` names, live at its instant; the project, its subject's ownership and
 * grant, and its switches; the candidates with their names. No live session: why, the outcome's, and no project read.
 */
export async function readSpacesUnderSession(db: Executor, scope: { readonly projectId: string }, proof: SessionProof, options: Listed = {}): Promise<SpacesUnderSession> {
    const session = liveSession(db, proof).as('live_session');
    const [row] = await rowsOrFailure(db.select({
        sessionId: session.sessionId, sessionSubject: session.subject, sessionExpiresAt: session.expiresAt, sessionUse: session.use,
        anotherKey: underAnotherKey(db, proof, sql`${session.sessionId} IS NULL`),
        status: projects.status, incarnationId: projects.incarnationId,
        subjectIsOwner: sql<boolean>`coalesce(${projects.ownerId} = ${session.subject}, false)`,
        subjectIsAdministrator: sql<boolean>`${projectAdmins.projectId} IS NOT NULL`,
        spaces: namedCandidates(db, { subject: session.subject }, projects.projectId),
        switches: exitSwitchesColumn(projects.projectId),
        ...(options.types === undefined ? {} : { types: typePageColumn(db, projects.projectId, options.types).as('types') }),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(session, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${session.sessionId} IS NOT NULL`))
        .leftJoin(projectAdmins, liveGrant(session.subject)));
    if (row === undefined || row.sessionId === null || row.sessionSubject === null || row.sessionExpiresAt === null || row.sessionUse === null) {
        return { session: null, reason: row?.anotherKey === true ? 'client_proof_invalid' : 'no_live_session' };
    }
    const vouched: Session = Object.freeze({ sessionId: row.sessionId, subject: row.sessionSubject, expiresAt: row.sessionExpiresAt, use: row.sessionUse as Session['use'] });
    return {
        session: vouched, facts: projectFactsOf(scope.projectId, vouched.subject, row), spaces: namedOf(row.spaces), released: exitSwitchesOf(row.switches).released,
        types: (row as { types?: ListedVersion[] | null }).types ?? null,
    };
}

export type SpacesUnderApiKey =
    | { readonly key: null; readonly reason: ApiKeyRefusal }
    | {
        readonly key: ApiKey; readonly facts: ProjectReadFacts; readonly spaces: readonly NamedCandidate[];
        /** The families the project's switches release to a model (policy.ts). */
        readonly released: readonly ExitFamily[];
        /** The catalog's page, where the list asked for it. */
        readonly types: readonly ListedVersion[] | null;
    };

/**
 * The Spaces' list under an API key, one statement: the key the bearer's digest names, held to the proof in memory (keyRefused); the
 * project and its switches; the Spaces of its two cones, the candidates, with their names. No key that holds: why, the outcome's, and no
 * project read.
 */
export async function readSpacesUnderApiKey(db: Executor, scope: { readonly projectId: string }, proof: ApiKeyProof, options: Listed = {}): Promise<SpacesUnderApiKey> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const [row] = await rowsOrFailure(db.select({
        keyId: key.keyId, keyProjectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, keySpaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
        operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
        clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds,
        status: projects.status, incarnationId: projects.incarnationId,
        spaces: namedCandidates(db, { keySpaces: key.spaceIds, keyReadSpaces: key.readSpaceIds }, projects.projectId),
        switches: exitSwitchesColumn(projects.projectId),
        ...(options.types === undefined ? {} : { types: typePageColumn(db, projects.projectId, options.types).as('types') }),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(key, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${key.holds}`)));
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { key: null, reason: refusal ?? 'no_live_key' };
    const held = apiKeyOf({ ...row, projectId: row.keyProjectId, spaceIds: row.keySpaceIds } as Parameters<typeof apiKeyOf>[0]);
    return {
        key: held, facts: projectFactsOf(scope.projectId, null, { ...row, subjectIsOwner: false, subjectIsAdministrator: false }), spaces: namedOf(row.spaces),
        released: exitSwitchesOf(row.switches).released, types: (row as { types?: ListedVersion[] | null }).types ?? null,
    };
}

/** What the feed's first statement read beside its credential: the project's facts, the candidates of no epoch, and the identity classes' generation. */
export type FeedFacts = { readonly facts: ProjectReadFacts; readonly candidates: ViewCandidates; readonly generation: number };

export type FeedFactsUnderSession = { readonly session: null; readonly reason: SessionRefusal } | (FeedFacts & { readonly session: Session });

/**
 * The feed's first statement under a session: the session `proof` names, live at its instant; the project, its subject's ownership and grant; the
 * candidates, what the gate reads of each and nothing more; the identity classes' generation. No live session: why, and no project read.
 */
export async function readFeedFactsUnderSession(db: Executor, scope: { readonly projectId: string }, proof: SessionProof): Promise<FeedFactsUnderSession> {
    const session = liveSession(db, proof).as('live_session');
    const [row] = await rowsOrFailure(db.select({
        sessionId: session.sessionId, sessionSubject: session.subject, sessionExpiresAt: session.expiresAt, sessionUse: session.use,
        anotherKey: underAnotherKey(db, proof, sql`${session.sessionId} IS NULL`),
        status: projects.status, incarnationId: projects.incarnationId,
        subjectIsOwner: sql<boolean>`coalesce(${projects.ownerId} = ${session.subject}, false)`,
        subjectIsAdministrator: sql<boolean>`${projectAdmins.projectId} IS NOT NULL`,
        spaces: gateCandidates(db, { subject: session.subject }, projects.projectId),
        generation: registryGenerationColumn(projects.projectId),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(session, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${session.sessionId} IS NOT NULL`))
        .leftJoin(projectAdmins, liveGrant(session.subject)));
    if (row === undefined || row.sessionId === null || row.sessionSubject === null || row.sessionExpiresAt === null || row.sessionUse === null) {
        return { session: null, reason: row?.anotherKey === true ? 'client_proof_invalid' : 'no_live_session' };
    }
    const vouched: Session = Object.freeze({ sessionId: row.sessionId, subject: row.sessionSubject, expiresAt: row.sessionExpiresAt, use: row.sessionUse as Session['use'] });
    return {
        session: vouched, facts: projectFactsOf(scope.projectId, vouched.subject, row), candidates: { spaces: gateOf(row.spaces).map(epochless), catalog: null },
        generation: Number(row.generation ?? 0),
    };
}

export type FeedFactsUnderApiKey =
    | { readonly key: null; readonly reason: ApiKeyRefusal }
    | (FeedFacts & {
        readonly key: ApiKey;
        /** The namespace the statement composed (keyOwner), which the key reads in: none where no row of the key's app holds the end user named. */
        readonly owner: DelegatedNamespace | null;
    });

/**
 * The feed's first statement under an API key: the key the bearer's digest names, held to the proof in memory (keyRefused); the project; the row
 * of the end user the request names, of the key's app; the Spaces of its two cones, what the gate reads of each; the identity classes' generation.
 */
export async function readFeedFactsUnderApiKey(db: Executor, scope: { readonly projectId: string; readonly endUser?: string }, proof: ApiKeyProof): Promise<FeedFactsUnderApiKey> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const named = scope.endUser === undefined ? null : namedEndUser(db, scope.endUser, key);
    const owner = keyOwner(key.appId, named);
    const read = db.select({
        keyId: key.keyId, keyProjectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, keySpaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
        operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
        clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds,
        status: projects.status, incarnationId: projects.incarnationId,
        ownerId: sql<string | null>`${owner.id}`,
        spaces: gateCandidates(db, { keySpaces: key.spaceIds, keyReadSpaces: key.readSpaceIds }, projects.projectId),
        generation: registryGenerationColumn(projects.projectId),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(key, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${key.holds}`));
    const [row] = await rowsOrFailure(named === null ? read : read.leftJoin(named.row, named.on));
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { key: null, reason: refusal ?? 'no_live_key' };
    const held = apiKeyOf({ ...row, projectId: row.keyProjectId, spaceIds: row.keySpaceIds } as Parameters<typeof apiKeyOf>[0]);
    return {
        key: held, facts: projectFactsOf(scope.projectId, null, { ...row, subjectIsOwner: false, subjectIsAdministrator: false }), owner: ownerRead(named, row.ownerId),
        candidates: { spaces: gateOf(row.spaces).map(epochless), catalog: null }, generation: Number(row.generation ?? 0),
    };
}

/** What the edge's list read: no live credential, and whether a bound one holds the digest; or the credential, its facts and the candidates. */
export type EdgeSpaces =
    | { readonly credential: null; readonly bound: boolean }
    | {
        readonly credential: { readonly sessionId: string; readonly subject: string; readonly audience: EdgeAudience; readonly clientId: string | null };
        readonly facts: ProjectReadFacts;
        readonly spaces: readonly NamedCandidate[];
        /** An MCP host's app in the project, the family's client (edgeAdmission.ts, hostAppIn); none for the REST edge. */
        readonly hostApp: HostApp | null;
        /** The families the project's switches release to a model (policy.ts). */
        readonly released: readonly ExitFamily[];
    };

/**
 * The Spaces' list at the edge, one statement: the edge credential `proof` names, live (edgeCredential.ts), the project, its subject's
 * ownership and grant, and its switches, the candidates with their names, and an MCP host's app. No live credential: whether a bound one
 * holds the digest.
 */
export async function readEdgeSpaces(db: Executor, scope: { readonly projectId: string }, proof: EdgeCredentialProof): Promise<EdgeSpaces> {
    const credential = liveEdgeCredential(db, proof).as('edge_credential');
    const [row] = await rowsOrFailure(db.select({
        sessionId: credential.sessionId, subject: credential.subject, audience: credential.audience, clientId: credential.clientId, bound: boundUnder(proof),
        status: projects.status, incarnationId: projects.incarnationId,
        subjectIsOwner: sql<boolean>`coalesce(${projects.ownerId} = ${credential.subject}, false)`,
        subjectIsAdministrator: sql<boolean>`${projectAdmins.projectId} IS NOT NULL`,
        spaces: namedCandidates(db, { subject: credential.subject }, projects.projectId),
        ...(proof.audience === 'edge-mcp' ? { hostApp: hostAppIn(projects.projectId, credential.clientId) } : {}),
        switches: exitSwitchesColumn(projects.projectId),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(credential, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${credential.sessionId} IS NOT NULL`))
        .leftJoin(projectAdmins, liveGrant(credential.subject)));
    if (row === undefined || row.sessionId === null || row.subject === null || row.audience === null) return { credential: null, bound: row?.bound === true };
    const held = Object.freeze({ sessionId: row.sessionId, subject: row.subject, audience: row.audience as EdgeAudience, clientId: row.clientId });
    return {
        credential: held, facts: projectFactsOf(scope.projectId, held.subject, row), spaces: namedOf(row.spaces), hostApp: hostAppOf((row as HostAppRow).hostApp ?? null),
        released: exitSwitchesOf(row.switches).released,
    };
}

/**
 * What a conversation's first statement reads beside the credential's facts: the conversation a creation's operation made, a history's page,
 * the conversation a deletion names, or a page of its author's conversations.
 */
export type ConversationReadOf = { readonly made: string } | { readonly history: Omit<HistoryColumnsInput, 'owner'> } | { readonly deletion: Omit<DeletionColumnsInput, 'owner'> }
    | { readonly list: ConversationListAsk };

/**
 * What a conversation's creation, its masked history, its deletion or its author's list reads in its first statement: the credential, the
 * project, the candidates, and the conversation the creation's operation made, the history's page, the one the deletion names, or the list's page.
 */
export type ConversationRead =
    | { readonly credential: null; readonly reason: SessionRefusal | ApiKeyRefusal }
    | {
        readonly credential: { readonly kind: 'subject'; readonly session: Session } | { readonly kind: 'api_key'; readonly key: ApiKey; readonly owner: DelegatedNamespace | null };
        readonly facts: ProjectReadFacts;
        readonly spaces: readonly NamedCandidate[];
        readonly made: ConversationMade | null;
        readonly history: HistoryRead | null;
        readonly deletion: DeletionRow | null;
        readonly listed: readonly ListedConversation[] | null;
    };

/** The columns of what a conversation's statement reads: `actor` the one its operation is unique for, `owner` the namespace it reads in. */
const conversationColumns = (projectId: SQLWrapper, of: ConversationReadOf, actor: { readonly kind: 'subject' | 'api_key'; readonly id: SQLWrapper },
    owner: HistoryColumnsInput['owner']) => ('made' in of ? { made: madeConversation(actor, of.made) }
    : 'list' in of ? listColumns(projectId, owner, of.list)
    : 'history' in of ? historyColumns(projectId, { ...of.history, owner }) : deletionColumns(projectId, { ...of.deletion, owner }));

/** What the conversation's columns held, read. */
const conversationOf = (row: object, of: ConversationReadOf): Pick<Extract<ConversationRead, { readonly facts: ProjectReadFacts }>, 'made' | 'history' | 'deletion' | 'listed'> => {
    const none = { made: null, history: null, deletion: null, listed: null };
    if ('made' in of) return { ...none, made: madeOf((row as { readonly made: MadeRow | null }).made) };
    if ('history' in of) return { ...none, history: historyOf(row as Parameters<typeof historyOf>[0], of.history.limit) };
    if ('list' in of) return { ...none, listed: (row as { readonly listed: readonly ListedConversation[] }).listed };
    return { ...none, deletion: (row as { readonly deletion: DeletionRow | null }).deletion };
};

/**
 * A conversation's creation, or its masked history, under a session, one statement: the Spaces' list's (readSpacesUnderSession), and the
 * conversation the operation of its subject made under the creation's key, if one did (conversations.ts, madeConversation), or the page.
 */
export async function readConversationUnderSession(db: Executor, scope: { readonly projectId: string }, proof: SessionProof, of: ConversationReadOf): Promise<ConversationRead> {
    const session = liveSession(db, proof).as('live_session');
    const [row] = await rowsOrFailure(db.select({
        sessionId: session.sessionId, sessionSubject: session.subject, sessionExpiresAt: session.expiresAt, sessionUse: session.use,
        anotherKey: underAnotherKey(db, proof, sql`${session.sessionId} IS NULL`),
        status: projects.status, incarnationId: projects.incarnationId,
        subjectIsOwner: sql<boolean>`coalesce(${projects.ownerId} = ${session.subject}, false)`,
        subjectIsAdministrator: sql<boolean>`${projectAdmins.projectId} IS NOT NULL`,
        spaces: namedCandidates(db, { subject: session.subject }, projects.projectId),
        ...conversationColumns(projects.projectId, of, { kind: 'subject', id: session.subject }, { kind: 'subject', id: session.subject }),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(session, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${session.sessionId} IS NOT NULL`))
        .leftJoin(projectAdmins, liveGrant(session.subject)));
    if (row === undefined || row.sessionId === null || row.sessionSubject === null || row.sessionExpiresAt === null || row.sessionUse === null) {
        return { credential: null, reason: row?.anotherKey === true ? 'client_proof_invalid' : 'no_live_session' };
    }
    const vouched: Session = Object.freeze({ sessionId: row.sessionId, subject: row.sessionSubject, expiresAt: row.sessionExpiresAt, use: row.sessionUse as Session['use'] });
    return { credential: { kind: 'subject', session: vouched }, facts: projectFactsOf(scope.projectId, vouched.subject, row), spaces: namedOf(row.spaces), ...conversationOf(row, of) };
}

/**
 * A conversation's creation, or its masked history, under an API key, one statement: the key held to the proof in memory (keyRefused),
 * the project, the end user the request names, of the key's app, the candidates of its cones, and the conversation the operation of its
 * lineage made under the creation's key, if one did, or the page of a conversation of the namespace it reads in.
 */
export async function readConversationUnderApiKey(
    db: Executor, scope: { readonly projectId: string; readonly endUser?: string }, proof: ApiKeyProof, of: ConversationReadOf,
): Promise<ConversationRead> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const named = scope.endUser === undefined ? null : namedEndUser(db, scope.endUser, key);
    const owner = keyOwner(key.appId, named);
    const read = db.select({
        keyId: key.keyId, keyProjectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, keySpaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
        operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
        clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds,
        status: projects.status, incarnationId: projects.incarnationId,
        ownerId: sql<string | null>`${owner.id}`,
        spaces: namedCandidates(db, { keySpaces: key.spaceIds, keyReadSpaces: key.readSpaceIds }, projects.projectId),
        ...conversationColumns(projects.projectId, of, { kind: 'api_key', id: key.lineageId }, owner),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(key, sql`true`)
        .leftJoin(projects, and(sql`${projects.projectId} = ${comparable(scope.projectId)}`, isNull(projects.deletedAt), sql`${key.holds}`));
    const [row] = await rowsOrFailure(named === null ? read : read.leftJoin(named.row, named.on));
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { credential: null, reason: refusal ?? 'no_live_key' };
    const held = apiKeyOf({ ...row, projectId: row.keyProjectId, spaceIds: row.keySpaceIds } as Parameters<typeof apiKeyOf>[0]);
    return {
        credential: { kind: 'api_key', key: held, owner: ownerRead(named, row.ownerId) },
        facts: projectFactsOf(scope.projectId, null, { ...row, subjectIsOwner: false, subjectIsAdministrator: false }), spaces: namedOf(row.spaces), ...conversationOf(row, of),
    };
}
