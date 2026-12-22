// May this reader read this stored memory? Decided from stored facts, never from a token: a live row of the read's project and
// Spaces, its own in a Space where it reads its own rows (W, ownSpacesOf), or published to its Space by a publication that covers it
// in a Space where it reads what is published (R, publishedSpacesOf). A subject the identity port verified has every Space of the read
// in both; a key's app its write cone in W and its read cone in R; a request in an app's end user's name the key's write cone in W, none in R.
// The rule is held a second time, as SQL, written once in services/core/src/repositories/readRule.ts and spread into the reads of the
// stores (storeReads.ts); the crossing suites (storeReadRule.test.ts and those its head names) hold each read to this function, and each
// read checks every row it returns against it. A NAMESPACE IS A PAIR, its kind and its id: a subject's, an app's, or an end user's of
// an app, whose id a key's first statement composes from the app's and her row, so that no two apps' end users share one. The facts
// are read off the row by the repository that holds it; nothing here takes a token or a request.

import { z } from 'zod/v3';

/** The kinds of a namespace, a closed set: a subject's own, an app's, and an end user's of an app. */
export const NAMESPACE_KINDS = ['subject', 'app', 'app_end_user'] as const;
export type NamespaceKind = typeof NAMESPACE_KINDS[number];

/** Whose rows: `memories.owner_kind` and `memories.owner_id`, the same only when both are. */
export type Namespace = { readonly kind: NamespaceKind; readonly id: string };

/** A namespace a credential's holder names and nobody verifies: an app's, or an end user's of an app; never a subject's. */
export type DelegatedNamespace = { readonly kind: Exclude<NamespaceKind, 'subject'>; readonly id: string };

/** An app's id: 'app_' and 24 lowercase hex, which holds no '/'. The surface's APP_ID is this one. */
export const APP_ID_FORMAT = /^app_[a-f0-9]{24}$/;

/**
 * An app's end user, as a request with an API key names one: the id the server minted for the app, 'eu_' and 24 lowercase
 * hex (core.end_users), which holds no '/'. The surface's GB-End-User is this one.
 */
export const END_USER_FORMAT = /^eu_[a-f0-9]{24}$/;

/** The levels of the clear an issuer gives a key's read cone: what it reads of others' published rows stays masked, or may be asked. */
export type ReadConeLevel = 'forbidden' | 'on_request';

/**
 * A key's two cones, as its row holds them: the Spaces where it writes and reads its own rows, those where it also reads what is
 * published, and the level of the clear that reading is given, which only narrows the key's own.
 */
export type KeyCones = { readonly spaceIds: readonly string[]; readonly readSpaceIds: readonly string[]; readonly readClear: ReadConeLevel };

/** The cones of a reader made for its namespace alone: no Space, so that a key's reader made so reads nothing it was not given. */
const NO_CONES: KeyCones = Object.freeze({ spaceIds: Object.freeze([]), readSpaceIds: Object.freeze([]), readClear: 'forbidden' });

/** Who is reading. Its namespace is the pair that the reader's own rows carry. */
export type MemoryReader =
    /** A subject the identity port verified, reading its own rows: its namespace is the subject, of the kind 'subject'. */
    | { readonly kind: 'subject'; readonly subject: string }
    /** A namespace a key's holder names and nobody verifies, with the key's two cones, both off its rows: delegatedNamespace makes it. */
    | {
        readonly kind: 'delegated_namespace'; readonly namespace: DelegatedNamespace; readonly spaceIds: readonly string[]; readonly readSpaceIds: readonly string[];
        readonly readClear: ReadConeLevel;
    };

/**
 * The reader of the namespace an API key's request reads and writes in, as its first statement composed it from the rows it read: the
 * key's app's own, its id; or its end user's, minted for the app, the app's id, a '/', which no app's id holds, and hers; with the key's
 * two cones, none where it is given none. An app's id outside its format is the caller's fault.
 */
export function delegatedNamespace(namespace: DelegatedNamespace, cones: KeyCones = NO_CONES): Extract<MemoryReader, { readonly kind: 'delegated_namespace' }> {
    if (namespace.kind === 'app' && !APP_ID_FORMAT.test(namespace.id)) throw new TypeError('a delegated namespace is an app\'s, whose id has its format');
    return Object.freeze({
        kind: 'delegated_namespace' as const, namespace: Object.freeze({ kind: namespace.kind, id: namespace.id }), spaceIds: Object.freeze([...cones.spaceIds]),
        readSpaceIds: Object.freeze([...cones.readSpaceIds]), readClear: cones.readClear,
    });
}

/**
 * Whether `reader` reads its own rows in `spaceId`, a Space of the read: every one for a subject the identity port verified; for a key,
 * those its write cone names, its app's rows and an end user's alike, so that its read cone reads no private row.
 */
export function readsOwnIn(reader: MemoryReader, spaceId: string): boolean {
    return reader.kind === 'subject' || reader.spaceIds.includes(spaceId);
}

/** W: the Spaces among `spaceIds` where `reader` reads its own rows (readsOwnIn), in their order. */
export function ownSpacesOf(reader: MemoryReader, spaceIds: readonly string[]): readonly string[] {
    return spaceIds.filter((spaceId) => readsOwnIn(reader, spaceId));
}

/**
 * Whether `reader` reads what is published in `spaceId`, a Space of the read: every one for a subject the identity port verified; for a
 * key's app, those its read cone names; none for a request in an end user's name, which reads her rows alone.
 */
function readsPublishedIn(reader: MemoryReader, spaceId: string): boolean {
    return reader.kind === 'subject' || (reader.namespace.kind === 'app' && reader.readSpaceIds.includes(spaceId));
}

/** R: the Spaces among `spaceIds` where `reader` reads what is published (readsPublishedIn), in their order. */
export function publishedSpacesOf(reader: MemoryReader, spaceIds: readonly string[]): readonly string[] {
    return spaceIds.filter((spaceId) => readsPublishedIn(reader, spaceId));
}

/**
 * Whether every published row `reader` reads may be rendered in clear as its own may: a subject's, an end user's request, which reads none,
 * and a key whose read cone names no Space or was given `on_request`. Where not, its own rows alone are the clear's (readInClear).
 */
export function clearsPublished(reader: MemoryReader): boolean {
    if (reader.kind === 'subject' || reader.namespace.kind !== 'app') return true;
    return reader.readSpaceIds.length === 0 || reader.readClear === 'on_request';
}

/** The namespace a reader's own rows carry: `memories.owner_kind` and `memories.owner_id`. */
export function readerNamespace(reader: MemoryReader): Namespace {
    return reader.kind === 'subject' ? { kind: 'subject', id: reader.subject } : reader.namespace;
}

/** Whether a row whose owner is `owner` belongs to `namespace`: its kind and its id, both. */
export function ownedBy(owner: { readonly ownerKind: string; readonly ownerId: string }, namespace: Namespace): boolean {
    return owner.ownerKind === namespace.kind && owner.ownerId === namespace.id;
}

/**
 * The Spaces a read covers. Deciding that the reader may read in them is the read gate's, before this rule (spaceRead.ts): the rule
 * decides one row in a scope already admitted, and neither authorizes Spaces nor caches grants.
 */
export type MemoryReadScope = {
    readonly projectId: string;
    readonly clusterIds: readonly string[];
};

/** What decideMemoryRead reads of a stored row. */
export type StoredMemoryReadFacts = {
    readonly projectId: string;
    readonly clusterId: string;
    readonly memoryId: string;
    /** `memories.owner_kind`, as stored. */
    readonly ownerKind: string;
    /** `memories.owner_id`. */
    readonly ownerId: string;
    /** `deleted_at IS NOT NULL`. */
    readonly deleted: boolean;
    /** `deletion_claim IS NOT NULL`. */
    readonly deletionClaimed: boolean;
    /** `memories.space_publication` as stored; `null` for a private row. */
    readonly spacePublication: unknown;
};

/**
 * Why a row is not readable. For tests and logs only: a reader told that a row exists but is
 * someone else's has learned something it may not read, so a reason never reaches a caller.
 */
export const MEMORY_READ_REFUSALS = [
    'no_reader_namespace',
    'memory_deleted',
    'outside_the_read_scope',
    'private_to_another_namespace',
    'private_outside_the_write_spaces',
    'published_outside_the_read_spaces',
    'publication_does_not_cover_the_row',
] as const;
export type MemoryReadRefusal = typeof MEMORY_READ_REFUSALS[number];

export type MemoryReadDecision =
    | { readonly readable: true; readonly as: 'own' | 'space_published' }
    | { readonly readable: false; readonly reason: MemoryReadRefusal };

// A stored publication as the rule parses it: strict, so an extra key refuses it, and an id is 1 to 1500 UTF-16 code units, which is
// how zod's v3 form counts a string's length, without a '/'.
const publicationId = z.string().min(1).max(1500).refine((value) => !value.includes('/'));
const spacePublication = z.object({
    version: z.literal(1),
    audience: z.literal('space'),
    projectId: publicationId,
    clusterId: publicationId,
    ownerId: publicationId,
    memoryId: publicationId,
    sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

/** A row's publication to its Space, the shape the rule below parses. */
export type SpacePublication = z.infer<typeof spacePublication>;

/**
 * The publication a writer stamps on its rows, built where the rule that reads it parses it, so that no writer stores a
 * publication no reader reads. Null where the rule would parse none for its fields -- an owner's id that holds a '/', as an app's end
 * user's does (delegatedNamespace), or one past 1500 UTF-16 code units --, which the writer refuses rather than store.
 */
export function spacePublicationOf(source: {
    readonly projectId: string; readonly clusterId: string; readonly ownerId: string; readonly memoryId: string; readonly sourceDigest: string;
}): SpacePublication | null {
    const parsed = spacePublication.safeParse({ version: 1, audience: 'space', ...source });
    return parsed.success ? Object.freeze(parsed.data) : null;
}

/**
 * Whether a publication parses and names this very row's project, Space, owner and id, so that it covers the row in its own Space
 * and no other row.
 */
function publishesTheRowInItsSpace(row: StoredMemoryReadFacts): boolean {
    const parsed = spacePublication.safeParse(row.spacePublication);
    if (!parsed.success) return false;
    const p = parsed.data;
    return p.projectId === row.projectId && p.clusterId === row.clusterId && p.ownerId === row.ownerId
        && p.memoryId === row.memoryId;
}

/**
 * May `reader` read `row` in `scope`: a live row of the read's Spaces, its own where it reads its own rows (readsOwnIn), or published by a
 * publication that covers it where it reads what is published (publishedSpacesOf). The order only names the reason: a row of no publication
 * is named private before the read Spaces are asked, so that a key refused another namespace's private row learns nothing of its cone.
 */
export function decideMemoryRead(
    row: StoredMemoryReadFacts,
    reader: MemoryReader,
    scope: MemoryReadScope,
): MemoryReadDecision {
    const namespace = readerNamespace(reader);
    if (namespace.id.length === 0) return { readable: false, reason: 'no_reader_namespace' };
    if (row.deleted || row.deletionClaimed) return { readable: false, reason: 'memory_deleted' };
    if (row.projectId !== scope.projectId || !scope.clusterIds.includes(row.clusterId)) {
        return { readable: false, reason: 'outside_the_read_scope' };
    }
    const own = ownedBy(row, namespace);
    if (own && readsOwnIn(reader, row.clusterId)) return { readable: true, as: 'own' };
    if (row.spacePublication === null || row.spacePublication === undefined) {
        return { readable: false, reason: own ? 'private_outside_the_write_spaces' : 'private_to_another_namespace' };
    }
    if (!readsPublishedIn(reader, row.clusterId)) return { readable: false, reason: 'published_outside_the_read_spaces' };
    if (!publishesTheRowInItsSpace(row)) return { readable: false, reason: 'publication_does_not_cover_the_row' };
    return { readable: true, as: 'space_published' };
}

/** The kernel's twin of the clear's predicate (services/core/src/repositories/readRule.ts, clearRows): whether a row it admitted is the clear's. */
export function readInClear(decision: Extract<MemoryReadDecision, { readonly readable: true }>, reader: MemoryReader): boolean {
    return decision.as === 'own' || clearsPublished(reader);
}
