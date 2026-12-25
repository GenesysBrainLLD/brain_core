// In which Spaces may this reader read, now? Decided from stored facts, never from a token, and pure: it reads nothing and logs nothing.
// THE REQUEST'S GATE, open through a rekey, an access rotation and a frozen workspace, which refuse none of a request's reads. THE ORDER
// decides what a refused caller learns: whether the project exists is answered first, to a subject and to a key given the operation it
// asks for; a reader that may not read in a Space is refused before it can tell whether the Space exists. ONE READ A REQUEST: the facts
// read in one statement, its Spaces' among the reader's candidates (services/core/src/repositories/spaceReadFacts.ts), decided in memory,
// and the admitted MemoryReadScope carried, no statement after asking again. Verifying a credential, and what an API key is bound to, are
// the binding's.

import type { MemoryReadScope, NamespaceKind } from './memoryRead.ts';

/**
 * What an API key may be given to do: the data plane's operations alone -- a key issues no key, app or policy, so a chain of delegations has
 * one link. `ingest` takes reading the key's own jobs' state: an agent that writes must learn whether it wrote. The schema, which imports
 * nothing outside its directory, holds the list too (API_KEY_OPERATIONS), kept equal to this one by services/core/src/schema/apiKeyColumns.test.ts.
 */
export const KEY_OPERATIONS = ['ingest', 'search', 'chat', 'history'] as const;
export type KeyOperation = typeof KEY_OPERATIONS[number];

/**
 * An API key as a gate reads it, off its row, never off a header: its project, its operations, and two cones of its Spaces -- `spaceIds`,
 * where it writes and reads its own rows, and `readSpaceIds`, where it also reads what others published: a read in either, a write in the
 * first alone, in its project alone. It acts in nobody's name: no subject's ownership, grant or membership is read for it, none admits it.
 */
export type ApiKeyCaller = {
    readonly kind: 'api_key';
    readonly projectId: string;
    readonly spaceIds: readonly string[];
    readonly readSpaceIds: readonly string[];
    readonly operations: readonly KeyOperation[];
};

/** Who asks to read. Neither form has a field a token claim could fill. */
export type SpaceReadCaller =
    /** A subject the identity port verified: reads where it administers the project or holds a live membership. */
    | { readonly kind: 'subject'; readonly subject: string }
    | ApiKeyCaller;

/**
 * Whether the key may do `operation`: one of its own. Decided first for a key, before anything about the project it
 * names, so that a key refused an operation learns nothing else. `operation` not an operation at all is a fault, thrown.
 */
export function keyMayDo(caller: ApiKeyCaller, operation: KeyOperation): boolean {
    if (!(KEY_OPERATIONS as readonly string[]).includes(operation)) throw new TypeError(`no operation a key may be given: ${String(operation)}`);
    return caller.operations.includes(operation);
}

/**
 * What each call of the API a key may make asks of its operations, by the call's operationId (packages/surface); null where a live key is
 * enough. The one place that says it: the core refuses a key by it, and the clients' generator writes it beside each tool of the local MCP
 * server (tools/clients/generate.ts), whose list of a key's tools is made by that, so that the two cannot part. No client loads this module:
 * the licence does not name this package among the client software (LICENSE.md, "Client Software").
 */
export const KEY_OPERATION_OF = Object.freeze({
    getCurrentCredential: null, listSpaces: null, createEndUser: null, askErasure: null, askVeto: null, getPersonRequest: null,
    ingestMemory: 'ingest', getJob: 'ingest', deleteEndUser: 'ingest',
    search: 'search', listTypes: 'search', readChanges: 'search',
    toolRecords: 'search', toolUnitHistory: 'search', toolEntity: 'search', toolRead: 'search', toolRecordSearch: 'search', toolPrivate: 'search',
    createConversation: 'chat', sendMessage: 'chat', deleteConversation: 'chat', deleteMessage: 'chat', forgetFacts: 'chat',
    readHistory: 'history', readMaskedHistory: 'history', listConversations: 'history',
} as const satisfies Readonly<Record<string, KeyOperation | null>>);

/**
 * A key's caller as a request's gate reads it, its cones off its row: both for a request of its app's own; its write cone alone for one in
 * an end user's name, which reads her rows alone, in the write cone, and nothing published (memoryRead.ts, delegatedNamespace).
 */
export function keyCallerOf(key: Omit<ApiKeyCaller, 'kind'>, inNameOf: Exclude<NamespaceKind, 'subject'>): ApiKeyCaller {
    return { kind: 'api_key', projectId: key.projectId, spaceIds: key.spaceIds, readSpaceIds: inNameOf === 'app_end_user' ? [] : key.readSpaceIds, operations: key.operations };
}

/**
 * The operation a key's write reads another Space for, as a read naming that Space would: a search, or a chat where it may not search --
 * the memory it names as replaced, the tags it copies. A key that may do neither reads none of them.
 */
export const keyReadOperation = (caller: ApiKeyCaller): 'search' | 'chat' => (keyMayDo(caller, 'search') ? 'search' : 'chat');

/**
 * The most Spaces one read may name, counted before deduplication, so that the bound holds on the list a caller sends: a read of no
 * bound on its list has none on what it reads. Provisional until the final benchmark measures a read at it.
 */
export const MAX_READ_SCOPE_SPACES = 50;

/**
 * Why a read is refused: one closed set for the gate and the scope, which callers branch on and logs count. The status is the binding's
 * (services/core/src/http/readGate.ts).
 */
export const SPACE_READ_REFUSALS = [
    'no_scope',
    'scope_too_large',
    'malformed_space_id',
    'operation_not_permitted',
    'project_not_found',
    'not_a_member',
    'project_not_active',
    'space_not_found',
] as const;
export type SpaceReadRefusal = typeof SPACE_READ_REFUSALS[number];

/** A scope deduplicated in its order, the first Space the primary one. */
export type ReadScope =
    | { readonly ok: true; readonly spaceIds: readonly string[] }
    | { readonly ok: false; readonly reason: 'no_scope' | 'scope_too_large' | 'malformed_space_id' };

/**
 * A list, not empty, of at most MAX_READ_SCOPE_SPACES entries, its length read before them so that a list past the cap is refused unread;
 * each entry a string, not empty and already trimmed -- white space around one is malformed, never trimmed into an id the caller did not
 * send --; deduplicated with the first occurrence kept, so the order is the caller's and the first Space stays the primary one.
 */
export function normalizeReadScope(requested: unknown): ReadScope {
    if (!Array.isArray(requested) || requested.length === 0) return { ok: false, reason: 'no_scope' };
    if (requested.length > MAX_READ_SCOPE_SPACES) return { ok: false, reason: 'scope_too_large' };
    const spaceIds: string[] = [];
    const seen = new Set<string>();
    for (const entry of requested) {
        if (typeof entry !== 'string' || entry.length === 0 || entry !== entry.trim()) return { ok: false, reason: 'malformed_space_id' };
        if (!seen.has(entry)) {
            seen.add(entry);
            spaceIds.push(entry);
        }
    }
    return { ok: true, spaceIds: Object.freeze(spaceIds) };
}

/** What one Space of the scope is, read by the one statement. */
export type SpaceReadSpaceFacts = {
    readonly spaceId: string;
    /** A live `cluster_members` row holds the subject in this Space; never for an API key. */
    readonly subjectIsMember: boolean;
    /** A live `clusters` row is this Space: false where it does not exist or is tombstoned, the one fact of it the gate decides. */
    readonly live: boolean;
};

/**
 * The stored facts the gate reads, for one project, one subject -- or none, for an API key -- and the Spaces of one scope, in its
 * order. An absent or tombstoned project is read as no row, and then nothing else is read: the gate refuses there first.
 */
export type SpaceReadFacts = {
    readonly projectId: string;
    /** The subject whose grant and memberships were read; `null` when none were, for an API key. */
    readonly subject: string | null;
} & (
    | { readonly project: null }
    | {
        readonly project: {
            /** `projects.status`: 'active' | 'inactive' | 'suspended' | 'read_only'. */
            readonly status: string;
            /** `projects.incarnation_id`. */
            readonly incarnationId: string;
            /** `projects.owner_id` is the subject. */
            readonly subjectIsOwner: boolean;
            /** A live (unrevoked) `project_admins` grant holds the subject: the source decideSpaceWrite's facts read. */
            readonly subjectIsAdministrator: boolean;
        };
        readonly spaces: readonly SpaceReadSpaceFacts[];
    }
);

/** A read asked for: by whom, in which project, in which Spaces as the caller sent them, and for an API key, to do what. */
export type SpaceReadRequest = {
    readonly projectId: string;
    readonly caller: SpaceReadCaller;
    /**
     * Normalized again here, so a caller that skipped normalizeReadScope meets its refusals all the same; the facts
     * must still be read for the list it returns, or the gate throws.
     */
    readonly spaceIds: readonly string[];
    /** The operation the read is for: required of an API key, which is held to its own; a subject is not asked. */
    readonly operation?: KeyOperation;
    /**
     * The read calls no model: said by each that calls none, which a `read_only` project answers. One that does not say it is refused there,
     * so that a read made later is shut until it is declared.
     */
    readonly callsNoModel?: boolean;
};

export type SpaceReadDecision =
    | { readonly admitted: true; readonly scope: MemoryReadScope }
    | {
        readonly admitted: false;
        readonly reason: SpaceReadRefusal;
        /** The Spaces the refusal is about, in the scope's order, for not_a_member and space_not_found. */
        readonly spaceIds?: readonly string[];
        /** For project_not_active: the project is `read_only`, and answers the reads that call no model. */
        readonly readOnly?: true;
    };

/** Facts read for another project, subject or scope than the request decided on: a fault of the caller, never an answer. */
export class ReadFactsOfAnotherRequest extends Error {
    constructor(what: string) {
        super(`the read gate was handed facts read for another ${what}`);
        this.name = 'ReadFactsOfAnotherRequest';
    }
}

function refuse(reason: SpaceReadRefusal, spaces?: readonly SpaceReadSpaceFacts[]): SpaceReadDecision {
    return Object.freeze(spaces === undefined
        ? { admitted: false as const, reason }
        : { admitted: false as const, reason, spaceIds: Object.freeze(spaces.map((s) => s.spaceId)) });
}

/** The subject whose facts a caller's are; none for an API key. A caller of no known kind is a fault, thrown. */
function subjectOf(caller: SpaceReadCaller): string | null {
    switch (caller.kind) {
        case 'subject': return caller.subject;
        case 'api_key': return null;
        default: {
            const unknown: never = caller;
            throw new TypeError(`a read gate's caller of no known kind: ${String((unknown as { kind?: unknown }).kind)}`);
        }
    }
}

/**
 * The request's gate: the Spaces a request reads in -- a search, a list, a conversation, the source of a tag a write copies --, open
 * through a rekey, an epoch and an access rotation, which refuse none of its reads.
 */
export function decideRequestRead(facts: SpaceReadFacts, request: SpaceReadRequest): SpaceReadDecision {
    const scope = normalizeReadScope(request.spaceIds);
    if (!scope.ok) return refuse(scope.reason);
    const { caller } = request;
    const subject = subjectOf(caller);
    if (facts.projectId !== request.projectId) throw new ReadFactsOfAnotherRequest('project');
    if (facts.subject !== subject) throw new ReadFactsOfAnotherRequest('subject');
    if (facts.project !== null && (facts.spaces.length !== scope.spaceIds.length
        || facts.spaces.some((s, i) => s.spaceId !== scope.spaceIds[i]))) throw new ReadFactsOfAnotherRequest('scope');

    if (caller.kind === 'api_key') {
        if (request.operation === undefined) throw new TypeError("a key's read names the operation it is for");
        if (!keyMayDo(caller, request.operation)) return refuse('operation_not_permitted');
    }
    if (facts.project === null) return refuse('project_not_found');
    const { project, spaces } = facts;
    const outside = caller.kind === 'api_key'
        ? spaces.filter((s) => caller.projectId !== request.projectId || !(caller.spaceIds.includes(s.spaceId) || caller.readSpaceIds.includes(s.spaceId)))
        : project.subjectIsOwner || project.subjectIsAdministrator ? [] : spaces.filter((s) => !s.subjectIsMember);
    if (outside.length > 0) return refuse('not_a_member', outside);
    if (project.status === 'read_only') {
        if (request.callsNoModel !== true) return Object.freeze({ admitted: false as const, reason: 'project_not_active' as const, readOnly: true as const });
    } else if (project.status !== 'active') return refuse('project_not_active');
    const absent = spaces.filter((s) => !s.live);
    if (absent.length > 0) return refuse('space_not_found', absent);
    return Object.freeze({ admitted: true as const, scope: Object.freeze({ projectId: request.projectId, clusterIds: scope.spaceIds }) });
}
