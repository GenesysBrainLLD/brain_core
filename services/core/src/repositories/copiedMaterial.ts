// What a write's copied tags read, in its first statement (packages/masker-wire, copies.ts): for each
// tag its envelope declares, the first writing the statement finds that holds it, of a row its writer reads in clear in a live Space -- a
// passage of a document's visible version, else a brief: a Tier 3 tag's own namespace by passages_tier3_ns_idx and documents_brief_ns_idx, its text holding
// the tag, which an erasure takes from every row in the transaction that takes its value; an identity's by passages_tags_idx and documents_tags_idx,
// and a name's that no such writing holds as it is written, by one that holds it under another type, whose exit the copy then asks too --,
// with the facts the request's gate reads of its Space; the pieces of those writings, every wrap of their Spaces, the project's switches. The
// statement narrows to the rows its writer reads in clear by the rule's predicate (readRule.ts, clearReadBy), a subject's in the Spaces the
// gate's rule reads; the route decides each holder's Space with the kernel's request gate, as a read naming it would, and its row with the
// read rule (copiedOf), before a byte goes to the masker. Nothing where a job names the operation.

import { and, eq, exists, isNotNull, isNull, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import {
    decideMemoryRead, decideRequestRead, keyReadOperation, readInClear, type MemoryReader, type SpaceReadCaller, type SpaceReadFacts, type StoredMemoryReadFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import { familyExits, type ClearLevel, type CopiedMaterial, type ExitFamily, type ExitPolicy, type HostApproval } from '../../../../packages/masker-wire/src/index.ts';
import { clusterMembers, clusters, documents, passages } from '../schema/index.ts';
import { administersLiveProject } from './apiKeys.ts';
import { tagsOfTag } from './nameTags.ts';
import { exitSwitchesColumn, exitSwitchesOf } from './exitSwitches.ts';
import { clearReadBy, type ReadFactColumns, type ReaderColumns } from './readRule.ts';

/**
 * A document's facts as the rule reads them, its own columns, as storeReads.ts's DOCUMENT_READ_COLUMNS are: a module the edge's admission
 * imports reaches no store's reads (search-reached-through-its-doors).
 */
const DOCUMENT_COLUMNS: ReadFactColumns = {
    projectId: documents.projectId, clusterId: documents.clusterId, ownerKind: documents.ownerKind, ownerId: documents.ownerId,
    spacePublication: documents.spacePublication, id: documents.documentId,
};

/** A holder's document as the kernel decides it, as storeReads.ts's documentReadFacts gives it: its own id, never deleted. */
const documentFacts = (projectId: string, clusterId: string, documentId: string, ownerKind: string, ownerId: string, spacePublication: unknown): StoredMemoryReadFacts => ({
    projectId, clusterId, memoryId: documentId, ownerKind, ownerId, deleted: false, deletionClaimed: false, spacePublication: spacePublication ?? null,
});

/** Whose rows a write's copied tags are read in: a subject's, by the column that carries it; a key's namespace and two cones, by theirs. */
export type CopyReader = ReaderColumns;

/**
 * A holder as the column carries it: its namespace, its document's facts the kernel decides it by, and its Space's as the request's gate
 * reads them, the subject's live membership there and whether its row is live; and the tag of the name that it holds, where that is what found it.
 */
type HolderRow = readonly [string, string, string, string, string, unknown, boolean, boolean, readonly string[]];

/** The column as the statement wrote it: each declared tag's holder, none for one the statement found none of; the writings, wraps and switches. */
export type CopiedColumn = {
    readonly holders: ReadonlyArray<readonly [string, HolderRow | null]>;
    readonly writings: ReadonlyArray<readonly [string, string, string, readonly string[]]>;
    readonly wraps: ReadonlyArray<readonly [number, string, number, string, string]>;
    readonly switches: Parameters<typeof exitSwitchesOf>[0];
};

/**
 * The rows `reader` reads in clear, on a document's columns `d`: the rule's predicate (clearReadBy), a subject's in the Spaces it reads by
 * the gate's rule -- one it holds a live membership in, `member` as its statement joined it, or every Space of a project it administers --,
 * a key's in its cones.
 */
function readsInClear(db: Executor, project: SQLWrapper, reader: CopyReader, d: ReadFactColumns, member: SQLWrapper): SQL {
    if (reader.kind === 'key') return clearReadBy(d, reader);
    return and(or(member, exists(administersLiveProject(db, project, reader.subject))), clearReadBy(d, reader)) as SQL;
}

/**
 * A holder as the column carries it, of the namespace `namespace` names and a document's columns `d`: what the kernel decides it by, its
 * document's facts and its Space's, the live membership `member` and the live row `live` its statement joined; and of `tags`, those it was sought
 * by, the ones that its row `holds`.
 */
const holderFacts = (namespace: SQLWrapper, d: ReadFactColumns, member: SQLWrapper, live: SQLWrapper, holds: SQLWrapper, tags: readonly string[]) => sql`pg_catalog.jsonb_build_array(${namespace},
    ${d.clusterId}, ${d.ownerKind}, ${d.ownerId}, ${d.id}, ${d.spacePublication}, ${member}, ${live}, ARRAY(SELECT h.tag FROM pg_catalog.unnest(${holds}) AS h(tag) WHERE h.tag = ANY(${sql.param([...tags])}::pg_catalog.text[])))`;

/** A holder's document's Space's live row, as its statement joins it: none where the Space is gone or marked deleted. */
const liveSpace = () => and(eq(clusters.projectId, documents.projectId), eq(clusters.clusterId, documents.clusterId), isNull(clusters.deletedAt));

/** The live membership of `subject` in a holder's document's Space, as its statement joins it: one row at most, by its key. */
const membershipOf = (subject: SQLWrapper) => and(eq(clusterMembers.projectId, documents.projectId), eq(clusterMembers.clusterId, documents.clusterId),
    eq(clusterMembers.subject, sql`${subject}`), isNull(clusterMembers.deletedAt));

/**
 * The first holder the statement finds of a copied tag, `tags` it alone or a name's others, a writing of a row `reader` reads in clear in a live
 * Space: a passage's write, else a brief's, each joined to its Space's live row and to a subject's live membership there, which its narrowing and
 * its facts read alike. A Space marked deleted is narrowed out before the limit, so that its row never stands for a live one's.
 */
function holderOf(db: Executor, project: SQLWrapper, reader: CopyReader, tags: readonly string[]): SQL {
    const tag = tags[0]!, parsed = parseTags(tag)[0]!;
    const holds = (column: SQLWrapper) => (tags.length === 1 ? sql`${column} @> ARRAY[${tag}::pg_catalog.text]` : sql`${column} && ${sql.param([...tags])}::pg_catalog.text[]`);
    const subject = reader.kind === 'subject' ? reader.subject : null;
    const member = subject === null ? sql`false` : isNotNull(clusterMembers.subject);
    const live = isNotNull(clusters.clusterId);
    const passageRows = db.select({ holder: holderFacts(passages.tier3Ns, DOCUMENT_COLUMNS, member, live, passages.tags, tags) }).from(passages)
        .innerJoin(documents, and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId), eq(documents.version, passages.version),
            isNull(documents.withheldAt)))
        .leftJoin(clusters, liveSpace())
        .where(and(eq(passages.projectId, project), parsed.kind === 'tier3' ? and(eq(passages.tier3Ns, parsed.namespace), sql`pg_catalog.strpos(${passages.text}, ${tag}::pg_catalog.text) > 0`)
            : and(holds(passages.tags), sql`pg_catalog.cardinality(${passages.tags}) > 0`, isNotNull(passages.tier3Ns)),
        live, readsInClear(db, project, reader, DOCUMENT_COLUMNS, member)))
        .limit(1)
        .$dynamic();
    const briefRows = db.select({ holder: holderFacts(documents.briefNs, DOCUMENT_COLUMNS, member, live, documents.tags, tags) }).from(documents)
        .leftJoin(clusters, liveSpace())
        .where(and(eq(documents.projectId, project), isNull(documents.withheldAt), parsed.kind === 'tier3'
            ? and(eq(documents.briefNs, parsed.namespace), sql`pg_catalog.strpos(${documents.brief}::pg_catalog.text, ${tag}::pg_catalog.text) > 0`)
            : and(holds(documents.tags), sql`pg_catalog.cardinality(${documents.tags}) > 0`, isNotNull(documents.briefNs)),
        live, readsInClear(db, project, reader, DOCUMENT_COLUMNS, member)))
        .limit(1)
        .$dynamic();
    // A subject's arms joined to her live membership there, which `member` reads; a key's statement names no subject, and reads none.
    const [passage, brief] = subject === null ? [passageRows, briefRows]
        : [passageRows.leftJoin(clusterMembers, membershipOf(subject)), briefRows.leftJoin(clusterMembers, membershipOf(subject))];
    return sql`coalesce((${passage}), (${brief}))`;
}

/**
 * The column of a write's copied tags, `copies` its envelope's, on the statement's project: each tag a card or a pending one is none of
 * with no probe; the pieces of the writings found, every wrap of their Spaces, the switches. None where it declares none or `job` names it.
 */
export function copiedColumn(db: Executor, project: SQLWrapper, reader: CopyReader, copies: readonly string[], job: SQL): SQL<CopiedColumn | null> {
    if (copies.length === 0) return sql`NULL::pg_catalog.jsonb`;
    const held = (tag: string) => {
        const kind = parseTags(tag)[0]?.kind;
        if (kind !== 'tier12' && kind !== 'tier3') return sql`NULL::pg_catalog.jsonb`;
        // The very tag first; a name that no writing holds so, by one that holds it under another type, looked for only then.
        const [, ...others] = kind === 'tier12' ? tagsOfTag(tag) : [tag];
        const exact = holderOf(db, project, reader, [tag]);
        return others.length === 0 ? exact : sql`coalesce(${exact}, ${holderOf(db, project, reader, others)})`;
    };
    const rows = sql.join(copies.map((tag, n) => sql`(${n}::pg_catalog.int4, ${tag}::pg_catalog.text, ${held(tag)})`), sql`, `);
    return sql<CopiedColumn | null>`(SELECT pg_catalog.jsonb_build_object(
            'holders', h.holders,
            'writings', coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.ns, w.memory_id, w.cluster_id, w.pieces) ORDER BY w.ns)
                FROM (SELECT d.ns, d.memory_id, d.cluster_id, pg_catalog.array_agg(pg_catalog.encode(d.ciphertext, 'hex') ORDER BY d.piece) AS pieces
                    FROM core.family_tier3_dictionaries d WHERE d.project_id = ${project} AND d.ns = ANY(h.namespaces)
                    GROUP BY d.ns, d.memory_id, d.cluster_id) AS w), '[]'::pg_catalog.jsonb),
            'wraps', coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(e.purpose, e.cluster_id, e.counter, e.key_id, pg_catalog.encode(e.ciphertext, 'hex'))
                    ORDER BY e.scope, e.counter, e.key_id)
                FROM core.enclave_wraps e WHERE e.project_id = ${project} AND e.purpose IN (2, 4) AND e.scope = ANY(h.spaces)), '[]'::pg_catalog.jsonb),
            'switches', ${exitSwitchesColumn(project)})
        FROM (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(c.tag, c.holder) ORDER BY c.n) AS holders,
                coalesce(pg_catalog.array_agg(c.holder ->> 0) FILTER (WHERE c.holder IS NOT NULL), '{}') AS namespaces,
                coalesce(pg_catalog.array_agg(c.holder ->> 1) FILTER (WHERE c.holder IS NOT NULL), '{}') AS spaces
            FROM (VALUES ${rows}) AS c (n, tag, holder)) AS h
        WHERE NOT EXISTS (${job}))`;
}

/** The writer's levels of the clear the masker reads, as the first statement read them: a key's own, its app's, an mcp_client's host. */
export type CopyLevels = { readonly key: ClearLevel | null; readonly app: ClearLevel | null; readonly host: HostApproval | null };

const base64url = (hex: string): string => Buffer.from(hex, 'hex').toString('base64url');

/**
 * What the request's gate decides a holder's Space on: the project's facts the write's first statement read, as a read's facts hold them
 * (spaceReadFacts.ts, ProjectReadFacts), and who the write reads as, a key's caller with the cones a read of its request takes.
 */
export type CopyGate = {
    readonly facts: Pick<SpaceReadFacts, 'projectId' | 'subject'> & { readonly project: SpaceReadFacts['project'] };
    readonly caller: SpaceReadCaller;
};

/**
 * The material the masker reads for a write's copied tags, of the column read, none where it read none: each holder whose Space the request's
 * gate admits the writer to, as a read naming that Space would -- a key's search, or its chat where it may not search --, and whose row the kernel then
 * decides `reader` reads in clear in the scope admitted (decideMemoryRead, readInClear); the writings of those, the wraps, the levels. One found by a
 * name's other tags holds it for its writer where each of those kinds of name may leave too, as a rendering lets such a name out (clearMaterial.ts).
 */
export function copiedOf(column: CopiedColumn | null, reader: MemoryReader, gate: CopyGate, levels: CopyLevels): CopiedMaterial | undefined {
    if (column === null) return undefined;
    const { facts: { projectId, subject, project }, caller } = gate;
    const policy: ExitPolicy = { ...exitSwitchesOf(column.switches), ...levels };
    const exits = familyExits(policy), leaves = (tag: string) => exits[tag.slice(1, tag.indexOf('_')) as ExitFamily].exit === 'on_request';
    const holders: Array<readonly [string, string]> = [];
    for (const [tag, row] of column.holders) {
        if (row === null) continue;
        const [namespace, clusterId, ownerKind, ownerId, documentId, spacePublication, subjectIsMember, live, by] = row;
        if (!by.includes(tag) && !by.every(leaves)) continue;
        const admitted = decideRequestRead(project === null ? { projectId, subject, project } : { projectId, subject, project, spaces: [{ spaceId: clusterId, subjectIsMember, live }] },
            { projectId, caller, spaceIds: [clusterId], ...(caller.kind === 'api_key' ? { operation: keyReadOperation(caller) } : {}) });
        if (!admitted.admitted) continue;
        const decision = decideMemoryRead(documentFacts(projectId, clusterId, documentId, ownerKind, ownerId, spacePublication), reader, admitted.scope);
        if (decision.readable && readInClear(decision, reader)) holders.push([tag, namespace]);
    }
    const kept = new Set(holders.map(([, namespace]) => namespace));
    const writings = column.writings.filter(([namespace]) => kept.has(namespace)).map(([namespace, family, space, pieces]) => ({ namespace, family, space, pieces: pieces.map(base64url) }));
    const spaces = new Set(writings.map((w) => w.space));
    return {
        holders, writings, policy,
        wraps: column.wraps.filter(([, space]) => spaces.has(space)).map(([purpose, space, counter, kid, blob]) => ({ purpose, space, counter, kid, blob: base64url(blob) })),
    };
}
