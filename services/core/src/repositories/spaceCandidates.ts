// A reader's candidate Spaces as one column of a first statement, which the kernel's request gate decides in memory
// (packages/kernel-authorization, decideRequestRead; services/core/src/search/readerView.ts, admittedSpaces): for a subject every live
// Space of the statement's project with its membership, for a key the Spaces of its two cones. A search's and the Spaces' list's, with
// what each reads beside them, and a write's that names a memory it replaces, which is read in the Spaces the gate admits of them. One copy
// of the facts the gate reads of a candidate, a copied tag's holder carrying its own Space's beside its row (copiedMaterial.ts); data
// access only, nothing decided here.

import { and, eq, exists, inArray, isNull, sql, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { SpaceReadSpaceFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { clusterMembers, clusters, vocabularyParts } from '../schema/index.ts';

/** Whose candidates a statement reads: a subject's, by the column that carries it, or a key's, by the columns of its two cones. */
export type CandidatesOf = { readonly subject: SQLWrapper } | { readonly keySpaces: SQLWrapper; readonly keyReadSpaces: SQLWrapper };

/** A part of the vocabulary's, of a kind and an owner, every Space's of the statement's project, `project`: its Space and its generation, for a join. */
export function vocabularyPart(db: Executor, name: string, kind: string, ownerKind: string | SQLWrapper, ownerId: string | SQLWrapper, project: SQLWrapper) {
    return db.select({
        spaceId: sql<string>`${vocabularyParts.spaceId}`.as(`${name}_space`), generation: sql<string>`${vocabularyParts.generation}::pg_catalog.text`.as(`${name}_generation`),
    }).from(vocabularyParts).where(and(eq(vocabularyParts.projectId, project), eq(vocabularyParts.kind, kind),
        sql`${vocabularyParts.ownerKind} = ${ownerKind}::pg_catalog.text`, sql`${vocabularyParts.ownerId} = ${ownerId}::pg_catalog.text`)).as(name);
}

/** The parts a search reads beside its candidates: the Space's published part and the namespace's two parts in it. */
export type ViewParts = readonly [ReturnType<typeof vocabularyPart>, ReturnType<typeof vocabularyPart>, ReturnType<typeof vocabularyPart>];

/**
 * The candidates, a column of `project`'s: each live Space for a subject, its membership a probe of the key a Space (spaceReadFactsPlan.test.ts),
 * or a key's write cone's Spaces then its read cone's, a Space of both once, one gone as none; each its id, membership and whether its row
 * is live, a search's its epoch and generations, the list's its name, a write's and the feed's no more; `only` the Space a sub-select names (sealedIngestFacts.ts, replacedSpaceOf).
 */
export function candidatesColumn<T>(db: Executor, reader: CandidatesOf, of: ViewParts | 'list' | 'gate', project: SQLWrapper, only?: SQLWrapper) {
    const space = 'subject' in reader ? clusters.clusterId : sql`k.space_id`;
    const held = sql`${clusters.clusterId} IS NOT NULL${of === 'gate' ? sql`` : of === 'list' ? sql`, ${clusters.clusterName}`
        : sql`, ${clusters.currentEpoch}, ${of[0].generation}, ${of[1].generation}, ${of[2].generation}`}`;
    const membership = (subject: SQLWrapper) => exists(db.select({ one: sql`1` }).from(clusterMembers).where(and(eq(clusterMembers.projectId, project),
        eq(clusterMembers.clusterId, clusters.clusterId), sql`${clusterMembers.subject} = ${subject}`, isNull(clusterMembers.deletedAt))));
    const live = and(eq(clusters.projectId, project), isNull(clusters.deletedAt), only === undefined ? undefined : inArray(clusters.clusterId, only));
    const on = (part: ViewParts[number]) => sql`${part.spaceId} = ${space}::pg_catalog.text`;
    let candidates: SQLWrapper;
    if ('subject' in reader) {
        const read = db.select({ list: sql<T[]>`coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(${clusters.clusterId}, ${membership(reader.subject)}, ${held})
            ORDER BY ${clusters.clusterId}), '[]'::pg_catalog.jsonb)` }).from(clusters);
        candidates = typeof of === 'string' ? read.where(live) : read.leftJoin(of[0], on(of[0])).leftJoin(of[1], on(of[1])).leftJoin(of[2], on(of[2])).where(live);
    } else {
        const read = db.select({ list: sql<T[]>`coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(k.space_id, false, ${held})
            ORDER BY k.position), '[]'::pg_catalog.jsonb)` }).from(sql`pg_catalog.unnest(${reader.keySpaces} || ${reader.keyReadSpaces}) WITH ORDINALITY AS k (space_id, position)`)
            .leftJoin(clusters, and(eq(clusters.projectId, project), sql`${clusters.clusterId} = k.space_id`, isNull(clusters.deletedAt)));
        const once = and(sql`(k.position <= pg_catalog.cardinality(${reader.keySpaces}) OR k.space_id <> ALL (${reader.keySpaces}))`,
            only === undefined ? undefined : sql`k.space_id IN (${only})`);
        candidates = typeof of === 'string' ? read.where(once) : read.leftJoin(of[0], on(of[0])).leftJoin(of[1], on(of[1])).leftJoin(of[2], on(of[2])).where(once);
    }
    return sql<T[] | null>`(${candidates})`;
}

/** A candidate as the request gate decides it: its Space's facts, none where it is gone. */
export type GateCandidate = { readonly facts: SpaceReadSpaceFacts };

/** A candidate of the Spaces' list: its facts for the gate, and its name, none where it is gone. */
export type NamedCandidate = GateCandidate & { readonly name: string | null };

/** A candidate as a write's or the feed's column holds it: its id, the subject's membership, whether the Space's row is live. */
type GateRow = readonly [string, boolean, boolean];

/** A candidate as the list's column holds it: a write's, and the Space's name. */
type NamedRow = readonly [...GateRow, string | null];

/** What the gate reads of a candidate's Space, as its row holds it. */
const spaceFactsOf = ([spaceId, subjectIsMember, live]: GateRow | NamedRow): SpaceReadSpaceFacts => ({ spaceId, subjectIsMember, live });

/** The candidates of the list (candidatesColumn), each with what the gate reads of its Space and its name, nothing of the masker's. */
export const namedCandidates = (db: Executor, reader: CandidatesOf, project: SQLWrapper) => candidatesColumn<NamedRow>(db, reader, 'list', project);

export const namedOf = (rows: NamedRow[] | null): readonly NamedCandidate[] => (rows ?? []).map((row) => ({ facts: spaceFactsOf(row), name: row[3] }));

/**
 * A write's candidates of the Space `only` names, or the feed's of every Space (candidatesColumn), each with what the gate reads of it alone: no
 * name, which neither answers, and no epoch, as neither hands the masker what it reads.
 */
export const gateCandidates = (db: Executor, reader: CandidatesOf, project: SQLWrapper, only?: SQLWrapper) => candidatesColumn<GateRow>(db, reader, 'gate', project, only);

export const gateOf = (rows: GateRow[] | null): readonly GateCandidate[] => (rows ?? []).map((row) => ({ facts: spaceFactsOf(row) }));
