// May this subject write into this Space, now? Decided from stored facts, never from a token: the identity provider proves WHO a subject is,
// and WHAT it may do is read from our own tables -- ownership, grants, live membership, the lifecycle of the project and of the Space.
// The facts' type has no field a token's claim could fill. ONE decision, evaluated twice on the ingest path: at
// admission, to refuse before a model's call is paid for, and inside the commit's transaction on facts read under row locks, since between
// the two a membership can be revoked, a rekey start or a project be suspended. TWO WRITERS: a subject, whose ownership, grant and membership
// the facts hold; and an API key, held to the project, the Spaces and the operations of its row (ApiKeyCaller, spaceRead.ts), never to a
// subject's facts: those are refused for it, thrown, so that a read for its holder can never admit it. Whether the key holds at all -- not
// revoked, not ended, its holder the owner or an administrator since before it was made, and not barred -- is the statement's that read it.

import { KEY_OPERATION_OF, keyMayDo, type ApiKeyCaller } from './spaceRead.ts';

/** The stored facts decideSpaceWrite reads. Absent rows are `null`, not defaults. */
export type SpaceWriteFacts = {
    /** The live project row; `null` when it does not exist or is tombstoned. */
    readonly project: null | {
        /** `projects.status`: 'active' | 'inactive' | 'suspended' | 'read_only'. */
        readonly status: string;
        /** `projects.state`: 'active' | 'frozen'. */
        readonly state: string;
        readonly subjectIsOwner: boolean;
        /** A live (unrevoked) `project_admins` grant for the subject. */
        readonly subjectIsAdministrator: boolean;
    };
    /** The Space row in that project; `null` when it does not exist. */
    readonly cluster: null | {
        /** `clusters.state`: 'active' | 'rekeying'. */
        readonly state: string;
        readonly currentEpoch: number;
    };
    /** A live `cluster_members` row holds the subject in this Space. */
    readonly subjectIsClusterMember: boolean;
};

/**
 * Whether a write's writer holds the project's mandate on the facts its first statement read: a verified subject, the project's owner or
 * an administrator by a live grant; a key never, whatever its facts, for it acts in nobody's name. What a document keeps of its writes.
 */
export function administersProject(facts: SpaceWriteFacts, writer: 'subject' | 'api_key'): boolean {
    return writer === 'subject' && facts.project !== null && (facts.project.subjectIsOwner || facts.project.subjectIsAdministrator);
}

/** Why a write is refused. A closed set: callers branch on it and logs count it. */
export const SPACE_WRITE_REFUSALS = [
    'operation_not_permitted',
    'project_not_found',
    'not_a_member',
    'project_not_active',
    'project_frozen',
    'space_not_found',
    'space_rekeying',
    'stale_epoch',
] as const;
export type SpaceWriteRefusal = typeof SPACE_WRITE_REFUSALS[number];

/**
 * A write asked for: the epoch the request supplies; and for an API key, the key and the project and Space the request
 * names, which the key is held to. A subject's request names neither: its facts were read for that Space.
 */
export type SpaceWriteRequest =
    | { readonly suppliedEpoch: number; readonly caller?: undefined }
    | { readonly suppliedEpoch: number; readonly caller: ApiKeyCaller; readonly projectId: string; readonly spaceId: string };

export type SpaceWriteDecision =
    | { readonly allowed: true; readonly currentEpoch: number }
    | { readonly allowed: false; readonly reason: SpaceWriteRefusal; readonly currentEpoch?: number; readonly readOnly?: true };

/**
 * The order decides what a refused caller learns: a key is asked its operation, `ingest`, first; a subject neither an administrator nor a
 * member of the Space, and a key outside its own project and Spaces, are refused alike, not_a_member, before either learns whether the
 * Space exists, is rekeying or at which epoch. A `frozen` project refuses the write, though nothing in the product sets that state.
 */
export function decideSpaceWrite(facts: SpaceWriteFacts, request: SpaceWriteRequest): SpaceWriteDecision {
    const { project, cluster } = facts;
    if (request.caller !== undefined) {
        if (facts.subjectIsClusterMember || project?.subjectIsOwner === true || project?.subjectIsAdministrator === true) {
            throw new TypeError("a key's write was handed facts read for a subject: a key passes no ownership check");
        }
        if (!keyMayDo(request.caller, KEY_OPERATION_OF.ingestMemory)) return { allowed: false, reason: 'operation_not_permitted' };
    }
    if (project === null) return { allowed: false, reason: 'project_not_found' };
    const writes = request.caller !== undefined
        ? request.caller.projectId === request.projectId && request.caller.spaceIds.includes(request.spaceId)
        : project.subjectIsOwner || project.subjectIsAdministrator || facts.subjectIsClusterMember;
    if (!writes) return { allowed: false, reason: 'not_a_member' };
    if (project.status !== 'active') return { allowed: false, reason: 'project_not_active', ...(project.status === 'read_only' ? { readOnly: true as const } : {}) };
    if (project.state === 'frozen') return { allowed: false, reason: 'project_frozen' };
    if (cluster === null) return { allowed: false, reason: 'space_not_found' };
    if (cluster.state === 'rekeying') {
        return { allowed: false, reason: 'space_rekeying', currentEpoch: cluster.currentEpoch };
    }
    if (request.suppliedEpoch !== cluster.currentEpoch) {
        return { allowed: false, reason: 'stale_epoch', currentEpoch: cluster.currentEpoch };
    }
    return { allowed: true, currentEpoch: cluster.currentEpoch };
}
