// An administrator's list of a project's identities: a page by id, each identity's class at the current generation and how many
// documents, passages and writings name it, counted by its passages' tags under any type its class takes, by the tags' index; for an
// administrator of the project alone. Asked in clear, the same statement reads the writings each identity's forms are read from -- the
// first by namespace, up to the page's limit, every identity's first before any second within the material's bound, half of it with
// pairs --, their wraps and the levels again, and writes the audit line; asked with pairs, within what the page leaves the newest
// generation's sealed state, the pairs an administrator gave an input on and each name identity's first writing, beside the workspace's
// roots: what the masker's rendering opens and the core never does (clearMaterial.ts). At the edge, the caller is an edge credential, read
// with its subject's facts of the project in a statement before the page's.

import { and, eq, isNotNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { WireWrap } from '../../../../packages/masker-wire/src/index.ts';
import { PAIR_TYPES } from '../../../../packages/seal/src/index.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { passages } from '../schema/core-hierarchy.ts';
import { projectFactsColumns, type ProjectFacts } from './administration.ts';
import { administersLiveProject } from './apiKeys.ts';
import { clearMaterialOf, levelsRead, renderingColumn, servedCounts, servedInClear, type ClearMaterial, type ClearRead } from './clearMaterial.ts';
import { blob, wires } from './identityInputs.ts';
import { boundUnder } from './edgeAdmission.ts';
import { liveEdgeCredential, type EdgeCredentialProof } from './edgeCredential.ts';
import { errorChain } from './postgresError.ts';
import { carriedParts, type WrapRow } from './sealedIngestFacts.ts';

/** A LIMIT no project's passages reach: a planner's fence, so that the passages holding a tag are found by the tags' index, never by the key. */
const FENCE = Number.MAX_SAFE_INTEGER;

/** An input's or a first writing's entry in the call: two ids of 16 hex in JSON, ["…","…"] and its comma, 40 bytes. */
const ENTRY_BYTES = 40;

/** A writing's JSON in the call beside its values, {"namespace":"","family":"","space":"","pieces":[]} and its comma: 52 bytes; a piece's quotes and comma 3. */
const WRITING_FRAME_BYTES = 52;

/** A wrap's JSON in the call beside its values, {"purpose":,"space":"","counter":,"kid":"","blob":""} and its comma: 54 bytes, a root's null 2 more. */
const WRAP_FRAME_BYTES = 54;

/** The bytes of a blob of `bytes` as the call writes it, in base64url: 4 for 3, unpadded. */
const base64urlOf = (bytes: SQL): SQL => sql`((${bytes}) * 4 + 2) / 3`;

/** The bytes of the project's wraps `where` holds, each in its JSON as the call writes it. */
const wrapsBytes = (projectId: string, where: SQL): SQL => sql`(SELECT coalesce(pg_catalog.sum(${WRAP_FRAME_BYTES} + pg_catalog.octet_length(e.purpose::pg_catalog.text)
    + coalesce(pg_catalog.octet_length(e.cluster_id), 2) + pg_catalog.octet_length(e.counter::pg_catalog.text) + pg_catalog.octet_length(e.key_id)
    + ${base64urlOf(sql`pg_catalog.octet_length(e.ciphertext)`)}), 0)::pg_catalog.int8 FROM core.enclave_wraps e WHERE e.project_id = ${projectId} AND ${where})`;

/** A statement of the list failed, reduced to a code: the first a cause under the failure carries. */
export class IdentityListFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a statement of the list of identities failed${code === null ? '' : `: ${code}`}`);
        this.name = 'IdentityListFailure';
        this.code = code;
    }
}

/** A failure of a statement of the list, reduced to its code. */
function listFailure(error: unknown): IdentityListFailure {
    for (const e of errorChain(error)) if (typeof e.code === 'string') return new IdentityListFailure(e.code);
    return new IdentityListFailure(null);
}

/** The caller of a list at the edge: no live credential, and whether a bound one holds the digest; or the credential and its subject's facts. */
export type EdgeListCaller =
    | { readonly credential: null; readonly bound: boolean }
    | ({ readonly credential: { readonly sessionId: string; readonly subject: string } } & ProjectFacts);

/**
 * The caller of a list at the edge, in one statement, no lock and no write: the edge credential `proof` names, live for its audience
 * (edgeCredential.ts), and of its subject the project's three facts (administration.ts). None live: whether a bound one holds the digest.
 */
export async function readEdgeListCaller(db: Executor, projectId: string, proof: EdgeCredentialProof): Promise<EdgeListCaller> {
    const credential = liveEdgeCredential(db, proof).as('edge_credential');
    let rows;
    try {
        rows = await db.select({
            sessionId: credential.sessionId, subject: credential.subject, bound: boundUnder(proof), ...projectFactsColumns(db, projectId, sql`${credential.subject}`),
        }).from(sql`(SELECT 1) AS presented`).leftJoin(credential, sql`true`);
    } catch (error) {
        throw listFailure(error);
    }
    const [row] = rows;
    if (row === undefined || row.sessionId === null || row.subject === null) return { credential: null, bound: row?.bound === true };
    return {
        credential: Object.freeze({ sessionId: row.sessionId, subject: row.subject }), projectLive: row.projectLive === true, administers: row.administers === true,
        member: row.member === true,
    };
}

/** An identity of the page as the core holds it, and the namespaces of the writings its forms are read from, in order. */
export type ListedRow = {
    readonly identity: string;
    readonly type: string;
    readonly root: string;
    readonly members: readonly string[];
    readonly documents: number;
    readonly passages: number;
    readonly writings: number;
    readonly namespaces: readonly string[];
};

/** What the masker reads the pairs the judge is unsure of off: the sealed state, its roots, the pairs given an input, each name's first writing. */
export type PairsMaterial = {
    readonly state: string;
    readonly roots: readonly WireWrap[];
    readonly inputs: ReadonlyArray<readonly [string, string]>;
    readonly firsts: ReadonlyArray<readonly [string, string]>;
};

/** A page read: the generation, its identities, whether one follows the last; asked in clear the material of its rendering, of its pairs. */
export type IdentityListRead = {
    readonly generation: number;
    readonly page: readonly ListedRow[];
    readonly more: boolean;
    readonly material: ClearMaterial | null;
    readonly pairs: PairsMaterial | null;
};

/**
 * What a page asks: its size, the id it starts after, asked in clear who it is released to, how many pairs, 0 for none, and the most
 * bytes of material its call may carry (LIST_MATERIAL_MOST_BYTES).
 */
export type ListAsked = { readonly limit: number; readonly after: string; readonly clear: ClearRead | null; readonly pairs: number; readonly materialBytes: number };

/**
 * The tags of the page's identity `l`, every type its class takes -- a name's each of the names' types (PAIR_TYPES), any other its own --:
 * the expression the passages' tags overlap, by the tags' index.
 */
const tagsOf = (): SQL => sql`CASE WHEN l.entity_type IN (${sql.join(PAIR_TYPES.map((t) => sql`${t}`), sql`, `)})
    THEN ARRAY[${sql.join(PAIR_TYPES.map((t) => sql`'[' || ${t}::pg_catalog.text || '_' || l.entity_id || ']'`), sql`, `)}]
    ELSE ARRAY['[' || l.entity_type || '_' || l.entity_id || ']'] END`;

/** A passage of a Space its deletion has not marked: a marked Space (`gone`, the statement's) is read as none, as a search reads it (spaceReadFacts.ts). */
const live = (spaceKey: SQLWrapper): SQL => sql`${spaceKey} NOT IN (SELECT g.space_key FROM gone g)`;

/**
 * Each identity's counts and its writings, a lateral of the page's `l`: its passages in live Spaces, their documents, the writings they were
 * masked in and the first `limit` of those by namespace, which its rendering reads its forms from.
 */
function countsOf(db: Executor, projectId: string, limit: number) {
    const holding = db.select({ documentId: passages.documentId, ns: passages.tier3Ns }).from(passages)
        .where(and(eq(passages.projectId, projectId), sql`pg_catalog.cardinality(${passages.tags}) > 0`, sql`${passages.tags} OPERATOR(pg_catalog.&&) ${tagsOf()}`, live(passages.spaceKey)))
        .limit(FENCE).as('holding');
    return db.select({
        passages: sql<number>`pg_catalog.count(*)::pg_catalog.int4`.as('counted_passages'),
        documents: sql<number>`pg_catalog.count(DISTINCT ${holding.documentId})::pg_catalog.int4`.as('counted_documents'),
        writings: sql<number>`pg_catalog.count(DISTINCT ${holding.ns})::pg_catalog.int4`.as('counted_writings'),
        namespaces: sql<string[]>`coalesce((pg_catalog.array_agg(DISTINCT ${holding.ns} ORDER BY ${holding.ns}) FILTER (WHERE ${holding.ns} IS NOT NULL))[1:${limit}::pg_catalog.int4], '{}')`.as('counted_namespaces'),
    }).from(holding).as('counted');
}

/** The live Spaces' passages that name a write, each one's tags and its write's namespace: what every name's first writing is read off, by the key. */
const namedPassages = (db: Executor, projectId: string) => db.select({ tags: passages.tags, ns: passages.tier3Ns }).from(passages)
    .where(and(eq(passages.projectId, projectId), sql`pg_catalog.cardinality(${passages.tags}) > 0`, isNotNull(passages.tier3Ns), live(passages.spaceKey))).as('named_passages');

/**
 * A page of the project's identities for `subject`, an administrator of it whose caller the route read: one statement on one snapshot, its
 * rows none where the subject does not administer the project; in clear, the page's writings, their wraps, the levels again, whose hold is the
 * administration -- lost before the snapshot, CredentialWithdrawn; lost after, the page as found --, and the audit line where a family goes out.
 */
export async function readIdentityList(db: Executor, projectId: string, subject: string, asked: ListAsked): Promise<IdentityListRead> {
    const administers = sql`EXISTS (${administersLiveProject(db, sql`${projectId}`, sql`${subject}`)})`;
    const counts = countsOf(db, projectId, asked.limit);
    const page = sql`gone AS (SELECT pg_catalog.md5(c.project_id || '/' || c.cluster_id) AS space_key, c.cluster_id FROM core.clusters c
    WHERE c.project_id = ${projectId} AND c.deleted_at IS NOT NULL),
current AS (SELECT coalesce(pg_catalog.max(g.generation), 0) AS generation FROM core.identity_generations g WHERE g.project_id = ${projectId}),
page AS (
    SELECT e.entity_id, e.entity_type FROM core.entity_identity e
    WHERE e.project_id = ${projectId} AND e.entity_id > ${asked.after} AND ${administers}
    ORDER BY e.entity_id LIMIT ${asked.limit + 1}
),
listed AS (
    SELECT l.entity_id, l.entity_type, coalesce(r.root_id, l.entity_id) AS root, counted.*
    FROM (SELECT p.* FROM page p ORDER BY p.entity_id LIMIT ${asked.limit}) l
    LEFT JOIN core.identity_roots r ON r.project_id = ${projectId} AND r.generation = (SELECT generation FROM current) AND r.entity_id = l.entity_id
    CROSS JOIN LATERAL ${counts}
)`;
    // Each identity's namespaces: masked, the first `limit` of its writings, which no rendering reads; in clear, those kept within the bound.
    const rows = (namespaces: SQL) => sql`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('identity', l.entity_id, 'type', l.entity_type, 'root', l.root,
        'members', (SELECT pg_catalog.jsonb_agg(m.id ORDER BY m.id) FROM (SELECT l.root AS id UNION SELECT r.entity_id FROM core.identity_roots r
            WHERE r.project_id = ${projectId} AND r.generation = (SELECT generation FROM current) AND r.root_id = l.root) m),
        'documents', l.counted_documents, 'passages', l.counted_passages, 'writings', l.counted_writings, 'namespaces', ${namespaces})
        ORDER BY l.entity_id), '[]'::pg_catalog.jsonb) FROM listed l)`;
    const head = (namespaces: SQL) => sql`(SELECT generation FROM current)::pg_catalog.text AS generation, ${rows(namespaces)} AS page,
        (SELECT pg_catalog.count(*) FROM page) > ${asked.limit} AS more`;
    const read = asked.clear;
    const named = namedPassages(db, projectId);
    // Pairs asked: read in clear alone, the masked statement holding none of their material.
    const paired = asked.pairs > 0;
    // Each name identity's first writing, by namespace: read where pairs are asked in clear alone, by a grouping of its passages' tags.
    const firsts = !paired ? sql`firsts AS (SELECT NULL::pg_catalog.text AS id, NULL::pg_catalog.text AS ns WHERE false)`
        : sql`firsts AS (SELECT pg_catalog.substr(t.tag, pg_catalog.length(t.tag) - 16, 16) AS id, pg_catalog.min(${named.ns}) AS ns
            FROM ${named} CROSS JOIN LATERAL pg_catalog.unnest(${named.tags}) AS t (tag)
            WHERE t.tag ~ ${`^\\[(${PAIR_TYPES.join('|')})_`} GROUP BY 1)`;
    // The material within its bound, each as the call writes it: the wraps of the project's Spaces; the page's writings in the order they take
    // it, every identity's first by namespace, then every second, a writing counted once, within half of what is left where pairs are asked;
    // then what the page leaves to the state, its roots, the inputs, and the first writings by id, each an entry beside a writing not taken.
    const budgeted = sql`slots AS (SELECT p.entity_id, s.ns, s.k, p.place FROM (SELECT l.entity_id, l.counted_namespaces,
        pg_catalog.row_number() OVER (ORDER BY l.entity_id) AS place FROM listed l) p CROSS JOIN LATERAL pg_catalog.unnest(p.counted_namespaces) WITH ORDINALITY AS s (ns, k)),
sizes AS (SELECT x.ns, pg_catalog.sum(x.bytes)::pg_catalog.int8 AS bytes FROM (SELECT d.ns, ${WRITING_FRAME_BYTES} + pg_catalog.octet_length(d.ns)
        + pg_catalog.octet_length(d.memory_id) + pg_catalog.octet_length(d.cluster_id) + pg_catalog.sum(${base64urlOf(sql`pg_catalog.octet_length(d.ciphertext)`)} + 3) AS bytes
    FROM core.family_tier3_dictionaries d WHERE d.project_id = ${projectId} AND d.ns IN (SELECT s.ns FROM slots s UNION SELECT f.ns FROM firsts f)
    GROUP BY d.ns, d.memory_id, d.cluster_id) x GROUP BY x.ns),
wrapped AS (SELECT ${wrapsBytes(projectId, sql`e.purpose IN (2, 4) AND e.scope <> '' AND e.scope NOT IN (SELECT g.cluster_id FROM gone g)`)} AS bytes),
kept AS (SELECT y.entity_id, y.ns, y.adds FROM (SELECT x.entity_id, x.ns, x.adds, pg_catalog.sum(x.adds) OVER (ORDER BY x.k, x.place ROWS UNBOUNDED PRECEDING) AS spent
    FROM (SELECT s.entity_id, s.ns, s.k, s.place, CASE WHEN pg_catalog.row_number() OVER (PARTITION BY s.ns ORDER BY s.k, s.place) = 1
        THEN coalesce(z.bytes, 0) ELSE 0 END AS adds FROM slots s LEFT JOIN sizes z ON z.ns = s.ns) x) y
    WHERE y.spent <= (SELECT (${asked.materialBytes} - w.bytes) / ${paired ? 2 : 1} FROM wrapped w))`;
    const pairing = sql`newest AS (SELECT g.state, pg_catalog.octet_length(g.state) AS bytes FROM core.identity_generations g WHERE g.project_id = ${projectId}
    ORDER BY g.generation DESC LIMIT 1),
inputs AS (SELECT v.entity_id, v.other_id FROM core.identity_vetoes v WHERE v.project_id = ${projectId}
    UNION SELECT k.entity_id, k.other_id FROM core.identity_links k WHERE k.project_id = ${projectId}),
room AS (SELECT ${asked.materialBytes} - (SELECT w.bytes FROM wrapped w) - coalesce((SELECT pg_catalog.sum(k.adds) FROM kept k), 0)
    - coalesce((SELECT ${base64urlOf(sql`n.bytes`)} FROM newest n), 0) - ${wrapsBytes(projectId, sql`e.scope = '' AND e.purpose = 1`)}
    - ${ENTRY_BYTES} * (SELECT pg_catalog.count(*) FROM inputs) AS bytes),
firsts_kept AS (SELECT y.id, y.ns FROM (SELECT x.id, x.ns, pg_catalog.sum(x.adds) OVER (ORDER BY x.id ROWS UNBOUNDED PRECEDING) AS spent
    FROM (SELECT f.id, f.ns, ${ENTRY_BYTES} + CASE WHEN f.ns IN (SELECT k.ns FROM kept k) OR pg_catalog.row_number() OVER (PARTITION BY f.ns ORDER BY f.id) > 1
        THEN 0 ELSE coalesce(z.bytes, 0) END AS adds FROM firsts f LEFT JOIN sizes z ON z.ns = f.ns) x) y
    WHERE y.spent <= (SELECT r.bytes FROM room r))`;
    // The pairs' material where the state and the inputs fit what the page leaves: none past it, the page then saying 0.
    const pairs = !paired ? sql`NULL::pg_catalog.jsonb` : sql`(SELECT CASE WHEN n.state IS NULL OR (SELECT r.bytes FROM room r) < 0 THEN NULL ELSE pg_catalog.jsonb_build_object(
        'state', pg_catalog.encode(n.state, 'hex'), 'roots', ${carriedParts(projectId, null, null, sql`SELECT NULL WHERE false`).roots},
        'inputs', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(i.entity_id, i.other_id) ORDER BY i.entity_id, i.other_id), '[]'::pg_catalog.jsonb)
            FROM inputs i),
        'firsts', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(f.id, f.ns) ORDER BY f.id), '[]'::pg_catalog.jsonb) FROM firsts_kept f)) END
        FROM newest n)`;
    const statement = read === null ? sql`WITH ${page} SELECT ${head(sql`pg_catalog.to_jsonb(l.counted_namespaces)`)}` : sql`WITH ${page},
${firsts},
${budgeted},${paired ? sql`
${pairing},` : sql``}
named AS (SELECT k.ns FROM kept k${paired ? sql` UNION SELECT f.ns FROM firsts_kept f` : sql``}),
writings AS (SELECT d.ns, d.memory_id, d.cluster_id, pg_catalog.array_agg(pg_catalog.encode(d.ciphertext, 'hex') ORDER BY d.piece) AS pieces
    FROM core.family_tier3_dictionaries d WHERE d.project_id = ${projectId} AND d.ns IN (SELECT n.ns FROM named n) GROUP BY d.ns, d.memory_id, d.cluster_id),
levels AS (SELECT l.switches, l.host, l.key, l.live, ${administers} AS reads FROM (${levelsRead(db, projectId, read, [])}) l),
served_audit AS (${servedInClear(projectId, read, sql`levels`, servedCounts(sql`(SELECT pg_catalog.count(*) FROM listed)`, sql`(SELECT pg_catalog.count(*) FROM writings)`, sql`0`))})
SELECT ${head(sql`(SELECT coalesce(pg_catalog.jsonb_agg(k.ns ORDER BY k.ns), '[]'::pg_catalog.jsonb) FROM kept k WHERE k.entity_id = l.entity_id)`)},
    ${renderingColumn(projectId, sql`writings`, sql`served_audit`)} AS rendering, ${pairs} AS pairs FROM levels l`;
    let row: { generation: string; page: ListedRow[]; more: boolean; rendering?: unknown; pairs?: { state: string; roots: WrapRow[]; inputs: Array<[string, string]>; firsts: Array<[string, string]> } | null } | undefined;
    try {
        [row] = await db.execute(statement) as unknown as Array<typeof row & object>;
    } catch (error) {
        throw listFailure(error);
    }
    return {
        generation: Number(row?.generation ?? 0), page: row?.page ?? [], more: row?.more === true,
        material: read === null ? null : clearMaterialOf(row?.rendering, read),
        pairs: row?.pairs === undefined || row.pairs === null ? null
            : { state: blob(row.pairs.state), roots: wires(row.pairs.roots), inputs: row.pairs.inputs, firsts: row.pairs.firsts },
    };
}
