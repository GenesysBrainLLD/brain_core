// What a write of the masker's brings to the registry at its commit: its identities held and their types guarded against the claim's
// verdict, each identity's canonical value in its Space, and the write's dictionary, as CTEs of one statement in the transaction that
// commits the write (documentStages.ts, saveRegistry): a page's write at its first stage, with the relations its identities stand in --
// the writings inside its URLs, and the identities seen together --, a derived write -- a brief, a record's section -- at the stage that
// saves it, with none.

import { sql, type SQL } from 'drizzle-orm';
import type { Transaction } from '../../../../packages/db/src/index.ts';
import type { FamilyRegistryWrite, SpaceScope } from '../ingest/ports.ts';
import { ENTITY_TYPES } from '../schema/columns.ts';

/** The types an identity of a page's write is seen together by: every type but an organization's and a place's. */
export const SEEN_TYPES: readonly string[] = ENTITY_TYPES.filter((type) => type !== 'ORGANIZATION' && type !== 'LOCATION');

export const hexOf = (bytes: Uint8Array): string => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('hex');

export const textList = (list: readonly string[]): SQL => sql`${sql.param([...list])}::pg_catalog.text[]`;

/**
 * What a write's statement carries beside its rows, as CTEs, no statement and no round trip more. A writing CTE runs whether read or not
 * and a SELECT one only when read: the registry's writes read the guard, which reads the identities; a row's INSERT that carries them
 * runs first and reads neither, and a guard that raises takes it back with the statement.
 */
export function registryCtes(tx: Transaction, scope: SpaceScope, write: FamilyRegistryWrite) {
    const { sealed, memoryId } = write;
    const types = [...sealed.typeMap.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    const values = [...sealed.values].sort((a, b) => (a.id < b.id ? -1 : 1));
    // Read FOR SHARE in their ids' order, or a claim deadlocks: a correction of a type waits for them, and one committed first is read
    // here.
    const identities = tx.$with('identities', { id: sql<string>`entity_id`, type: sql<string>`entity_type` }).as(sql`
        SELECT entity_id, entity_type FROM core.entity_identity
        WHERE project_id = ${scope.projectId} AND entity_id = ANY(${textList(types.map(([id]) => id))})
        ORDER BY entity_id FOR SHARE`);
    // GB004, the writer's error; GB002, a type other than the map's, which the stage answers by reading the map again. Compared by sets,
    // not by a join of CTEs: a nested loop over two lists of 512 took most of a statement's time.
    const typeGuard = tx.$with('type_guard', { ok: sql<boolean>`ok` }).as(sql`
        SELECT CASE
            WHEN (SELECT count(*) FROM identities) <> ${types.length}::pg_catalog.int4 THEN core.raise_gb('GB004', NULL)
            WHEN EXISTS (SELECT entity_id, entity_type FROM identities
                EXCEPT SELECT m.id, m.type FROM ROWS FROM (pg_catalog.unnest(${textList(types.map(([id]) => id))}), pg_catalog.unnest(${textList(types.map(([, type]) => type))})) AS m(id, type)) THEN core.raise_gb('GB002', NULL)
            ELSE true END AS ok`);
    // ON CONFLICT DO NOTHING here alone, where the identity is verified: the value is the same for whoever writes it.
    const newValues = tx.$with('new_values', { id: sql<string>`entity_id` }).as(sql`
        INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext)
        SELECT ${scope.projectId}, ${scope.clusterId}, v.id, pg_catalog.decode(v.blob, 'hex')
        FROM ROWS FROM (pg_catalog.unnest(${textList(values.map((value) => value.id))}), pg_catalog.unnest(${textList(values.map((value) => hexOf(value.blob)))})) AS v(id, blob), type_guard
        WHERE type_guard.ok
        ORDER BY v.id
        ON CONFLICT (project_id, cluster_id, entity_id) DO NOTHING
        RETURNING entity_id`);
    const pieces = sealed.dictionary;
    // An INSERT that refuses a duplicate, never a replacement: the write's namespace is its own.
    const newPieces = tx.$with('new_pieces', { piece: sql<number>`piece` }).as(sql`
        INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
        SELECT ${scope.projectId}, ${sealed.namespace}, p.ord::pg_catalog.int2, ${pieces.length}::pg_catalog.int2, ${scope.clusterId}, ${memoryId}, pg_catalog.decode(p.blob, 'hex')
        FROM pg_catalog.unnest(${textList(pieces.map(hexOf))}) WITH ORDINALITY AS p(blob, ord), type_guard
        WHERE type_guard.ok
        RETURNING piece`);
    // A page's relations, by the verdict's types and the pairs the masker handed in clear, both of the write's own identities, read above
    // FOR SHARE; a derived write's none. Refused twice, as the dictionary is: the write's namespace is its own.
    const seen = write.page === undefined ? [] : types.filter(([, type]) => SEEN_TYPES.includes(type)).map(([id]) => id);
    const writings = write.page?.urlWritings ?? [];
    const newSeen = tx.$with('new_seen', { id: sql<string>`entity_id` }).as(sql`
        INSERT INTO core.seen_together (project_id, ns, entity_id)
        SELECT ${scope.projectId}, ${sealed.namespace}, s.id FROM pg_catalog.unnest(${textList(seen)}) AS s(id), type_guard
        WHERE type_guard.ok
        RETURNING entity_id`);
    const newWritings = tx.$with('new_writings', { id: sql<string>`writing_id` }).as(sql`
        INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for)
        SELECT ${scope.projectId}, ${sealed.namespace}, u.writing, u.stands_for
        FROM ROWS FROM (pg_catalog.unnest(${textList(writings.map((u) => u.writing))}), pg_catalog.unnest(${textList(writings.map((u) => u.inPlaceOf))})) AS u(writing, stands_for), type_guard
        WHERE type_guard.ok
        RETURNING writing_id`);
    return [identities, typeGuard, newValues, newPieces, newSeen, newWritings] as const;
}

/**
 * An identity a write proposes, as the masker's answer names it (packages/masker-wire, WireIdentity; a derived write's, DerivedIdentity):
 * `partsOnly`, a name the masker minted of its parts alone, its whole never read, or read in a card's words alone; absent, a whole one.
 */
export type ProposedIdentity = { readonly id: string; readonly class: string; readonly type: string; readonly commitment: string; readonly partsOnly?: boolean; readonly words?: readonly string[] };

/**
 * What a claim writes of an identity the registry holds, its ON CONFLICT's SET, the one copy: nothing of a whole one, never marked again; a name read
 * in part alone, once a claim proposes it whole, is whole, of that reading's type -- its version one more where it is another -- and words' keys, a
 * person's kept where the claim names none.
 */
export const promotion: SQL = ((promotes: SQL) => sql`
        entity_type = CASE WHEN ${promotes} THEN EXCLUDED.entity_type ELSE core.entity_identity.entity_type END,
        type_version = core.entity_identity.type_version + CASE WHEN ${promotes} AND EXCLUDED.entity_type <> core.entity_identity.entity_type THEN 1 ELSE 0 END,
        word_keys = CASE WHEN ${promotes} AND (EXCLUDED.entity_type <> 'PERSON' OR pg_catalog.cardinality(EXCLUDED.word_keys) > 0) THEN EXCLUDED.word_keys
            ELSE core.entity_identity.word_keys END,
        parts_only = core.entity_identity.parts_only AND EXCLUDED.parts_only`)(sql.raw('(core.entity_identity.parts_only AND NOT EXCLUDED.parts_only)'));

/**
 * What a claim came to: the winning type of each identity, by id (contract.ts, retyped); and the names among them whose rows may write another, read in
 * part alone or of a type that a whole reading gave after such a one (nameTags.ts), which a write that names one so stores as it composed it.
 */
export type Claimed = { readonly types: ReadonlyMap<string, string>; readonly rewritten: ReadonlySet<string> };

/**
 * A derived write's identities claimed at the stage that saves it, as the enqueue claims a page's (maskedIngest.ts): one the registry holds kept, its type the verdict, but one
 * read in part alone that the write proposes whole promoted (`promotion`), its type the write's; each other inserted in the order of the ids, ON CONFLICT so that
 * it waits for whoever inserts it and returns the winning row; another commitment under an id raises GB001.
 */
export async function claimIdentities(tx: Transaction, projectId: string, identities: readonly ProposedIdentity[]): Promise<Claimed> {
    if (identities.length === 0) return { types: new Map(), rewritten: new Set() };
    const sorted = [...identities].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const rows = await tx.execute<{ entity_id: string; entity_type: string; rewritten: boolean }>(sql`
WITH proposed AS (
    SELECT p.entity_id, p.entity_class, p.entity_type, p.commitment, p.parts_only::pg_catalog.bool AS parts_only,
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(p.words::pg_catalog.jsonb)) AS word_keys
    FROM ROWS FROM (pg_catalog.unnest(${textList(sorted.map((i) => i.id))}), pg_catalog.unnest(${textList(sorted.map((i) => i.class))}),
        pg_catalog.unnest(${textList(sorted.map((i) => i.type))}), pg_catalog.unnest(${textList(sorted.map((i) => i.commitment))}),
        pg_catalog.unnest(${textList(sorted.map((i) => String(i.partsOnly === true)))}), pg_catalog.unnest(${textList(sorted.map((i) => JSON.stringify(i.words ?? [])))}))
        AS p(entity_id, entity_class, entity_type, commitment, parts_only, words)
),
seen AS (
    SELECT e.entity_id, e.entity_type, e.commitment, e.parts_only, e.type_version FROM core.entity_identity e
    WHERE e.project_id = ${projectId} AND e.entity_id = ANY(${textList(sorted.map((i) => i.id))})
),
claimed AS (
    INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, parts_only, word_keys)
    SELECT ${projectId}, p.entity_id, p.entity_class, p.entity_type, p.commitment, p.parts_only, p.word_keys FROM proposed p
    WHERE NOT EXISTS (SELECT 1 FROM seen s WHERE s.entity_id = p.entity_id) OR EXISTS (SELECT 1 FROM seen s WHERE s.entity_id = p.entity_id AND s.parts_only AND NOT p.parts_only)
    ORDER BY p.entity_id
    ON CONFLICT (project_id, entity_id) DO UPDATE SET ${promotion}
    RETURNING entity_id, entity_type, commitment, parts_only, type_version
),
verdict AS (
    SELECT entity_id, entity_type, commitment, parts_only, type_version FROM seen s WHERE NOT EXISTS (SELECT 1 FROM claimed c WHERE c.entity_id = s.entity_id)
    UNION ALL SELECT entity_id, entity_type, commitment, parts_only, type_version FROM claimed
),
guard AS (
    SELECT CASE WHEN EXISTS (SELECT entity_id, commitment FROM proposed EXCEPT SELECT entity_id, commitment FROM verdict)
        THEN core.raise_gb('GB001', NULL) ELSE true END AS ok
)
SELECT v.entity_id, v.entity_type, v.parts_only OR v.type_version > 1 AS rewritten FROM verdict v, guard WHERE guard.ok`);
    return { types: new Map(rows.map((row) => [row.entity_id, row.entity_type])), rewritten: new Set(rows.flatMap((row) => (row.rewritten ? [row.entity_id] : []))) };
}
