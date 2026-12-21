// What an erasure needs of a person's sealed material, in Postgres: what the masker reads at her erasure (personErasureRecord.ts takes the
// steps that call it) -- her identities' values with the wraps that open them, or a name's canonical kept past its Spaces, from which the
// masker confirms her handles; and a write's dictionary held while the masker seals it again without her, then replaced --; and what a
// Space's purge keeps for it (deletions.ts): the canonical of each name whose last value it is about to delete, which the masker seals past
// the Space while a key of it stands among the keys of the project's texts or it stands in clear in an administrator's text, which carries no
// key, and the deletions' runner lets go once neither holds it (checkKept); and the other names an erasure rewrites an administrator's text beside
// (othersAmong). The core opens none of it: it carries the blobs, the wraps, the texts' keys and the administrators' texts, read in lots and handed
// in parts of an operation so that a project of any size ends, and is told once which names are kept, never whose a key is nor which part held one.

import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import {
    MASKER_CALL_MAX_BYTES, MAX_ERASURE_IDENTITIES, STEP_PART_BYTES, type ErasureIdentity, type ErasureKeepAnswer, type ErasureKeepPartRequest, type ErasureKeepRequest,
    type ErasurePartAnswer, type ErasureValue, type WireWrap,
} from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import { partsOf } from '../masker/parts.ts';
import { blob, wires } from './identityInputs.ts';
import { erasureRows as rowsOf } from './personErasures.ts';
import { ATTEMPTS, inTransaction } from './postgresError.ts';
import { textList } from './registryWrite.ts';
import { ARCHIVE_PAGE_ROWS } from './identityClasses.ts';
import { ADMINISTERED, KEY_SOURCES, administeredPage, type PersonErasure } from './storeErasure.ts';
import { ErasureMarkMissing, carried, erasureMarkHeld, erasureMarkOf, type CarriedWrap, type WrapRow } from './sealedIngestFacts.ts';
import { batchAdded } from './stepAsks.ts';
import { upkeepAsk } from './upkeep.ts';

/** An identity as a statement reads it for the masker to confirm: what the registry holds of it, and its value with the wraps of that value's epoch, none where no Space holds one. */
type IdentityRow = {
    readonly id: string; readonly type: ErasureIdentity['type']; readonly commitment: string;
    readonly space: string | null; readonly blob: string | null; readonly wraps: readonly WrapRow[];
};

/** A blob's epoch, read off its header, an expression on its column. */
const epochOf = (ciphertext: SQL): SQL => sql`((pg_catalog.get_byte(${ciphertext}, 1)::pg_catalog.int8 << 24) | (pg_catalog.get_byte(${ciphertext}, 2) << 16)
            | (pg_catalog.get_byte(${ciphertext}, 3) << 8) | pg_catalog.get_byte(${ciphertext}, 4))::pg_catalog.int4`;

/** The workspace's roots in service, the column `roots` of a statement. */
const rootsOf = (projectId: string): SQL => sql`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.purpose, w.cluster_id, w.counter, w.key_id,
            pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.counter DESC, w.key_id), '[]'::pg_catalog.jsonb)
        FROM core.enclave_wraps w WHERE w.project_id = ${projectId} AND w.scope = '' AND w.purpose = 1) AS roots`;

/**
 * What the masker confirms identities from, the columns `roots` and `identities` of a statement: the workspace's roots in service; and of each identity
 * `e` of `from`, in the order of the ids, what the registry holds of it and its value `v` with the wraps of that value's epoch, `more` beside them.
 */
const materialOf = (projectId: string, from: SQL, more: SQL = sql``): SQL => sql`${rootsOf(projectId)},
    (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', e.entity_id, 'type', e.entity_type, 'commitment', e.commitment, 'space', v.cluster_id,
        'blob', pg_catalog.encode(v.ciphertext, 'hex'), 'wraps', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.purpose, w.cluster_id, w.counter, w.key_id,
            pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.key_id), '[]'::pg_catalog.jsonb) FROM core.enclave_wraps w
            WHERE w.project_id = ${projectId} AND w.scope = v.cluster_id AND w.counter = v.epoch AND w.purpose IN (2, 4))${more}) ORDER BY e.entity_id), '[]'::pg_catalog.jsonb)
        FROM ${from}) AS identities`;

/** The deletions of the project's texts counted so far (core.identity_steps.deletions), the column `deletions` of a statement, as text. */
const deletionsOf = (projectId: string): SQL => sql`coalesce((SELECT s.deletions FROM core.identity_steps s WHERE s.project_id = ${projectId}), 0)::pg_catalog.text AS deletions`;

/** Whether the masker answered names asked alone, each at most once and in their order: what a keeping hands back. */
function answeredOf(asked: ReadonlyArray<{ readonly id: string }>, answered: ReadonlyArray<{ readonly id: string }>): boolean {
    let next = 0;
    return answered.every(({ id }) => (next = asked.findIndex((name, i) => i >= next && name.id === id) + 1) > 0);
}

/** An identity as the wire carries it with its value; null where the statement read none. */
const valueOf = ({ id, type, commitment, space, blob: sealed, wraps }: IdentityRow): ErasureValue | null =>
    (space === null || sealed === null ? null : { id, type, commitment, space, value: blob(sealed), wraps: wires(wraps) });

/** What the masker confirms a person's handles from: the workspace's roots, and each identity of hers the registry holds. */
export type HandleMaterial = {
    readonly roots: readonly CarriedWrap[];
    /**
     * Each identity by its saved type, whether it is a name, what the masker confirms it from, its value or its kept canonical, none where neither is
     * left; and, of a name with neither, whether it went because no text of the project held a key of it, so that no key of it is looked for.
     */
    readonly identities: ReadonlyArray<{ readonly id: string; readonly type: string; readonly name: boolean; readonly sealed: ErasureIdentity | null; readonly keyless: boolean }>;
};

/**
 * What the masker confirms her handles from, in one statement: the workspace's roots in service; and each of `ids` the registry holds, with the
 * value of its lowest Space, else the one a page held for its version carries, and the wraps of its epoch; else its canonical as a purge kept it,
 * or that it is kept keyless.
 */
export async function readHandleMaterial(db: Executor, projectId: string, ids: readonly string[]): Promise<HandleMaterial> {
    const hers = textList(ids);
    // A value's width is a multiple of three (GBC_VALUE_BYTES): its base64url, as a page carries it, has no padding for the decoder to miss.
    const [row] = await rowsOf<{ roots: WrapRow[]; identities: Array<IdentityRow & { name: boolean; kept: string | null; keyless: boolean }> }>(db, sql`
WITH value AS (
    SELECT DISTINCT ON (v.entity_id) v.entity_id, v.cluster_id, v.ciphertext, ${epochOf(sql`v.ciphertext`)} AS epoch
    FROM (SELECT o.entity_id, o.cluster_id, o.ciphertext, false AS held FROM core.entity_values o WHERE o.project_id = ${projectId} AND o.entity_id = ANY(${hers})
        UNION ALL SELECT x.id, j.cluster_id, pg_catalog.decode(pg_catalog.translate(x.blob, '-_', '+/'), 'base64'), true
        FROM core.ingest_jobs j, pg_catalog.jsonb_to_recordset(j.sealed -> 'values') AS x(id pg_catalog.text, blob pg_catalog.text)
        WHERE j.project_id = ${projectId} AND j.state = 'held' AND j.type_map ?| ${hers} AND x.id = ANY(${hers})) AS v
    ORDER BY v.entity_id, v.held, v.cluster_id
)
SELECT ${materialOf(projectId, sql`core.entity_identity e LEFT JOIN value v ON v.entity_id = e.entity_id
            LEFT JOIN core.entity_canonicals k ON k.project_id = e.project_id AND k.entity_id = e.entity_id
            WHERE e.project_id = ${projectId} AND e.entity_id = ANY(${hers})`,
    sql`, 'name', e.entity_class = 'name', 'kept', pg_catalog.encode(k.sealed, 'hex'), 'keyless', k.entity_id IS NOT NULL AND k.sealed IS NULL`)}`);
    return {
        roots: carried(row?.roots ?? []),
        identities: (row?.identities ?? []).map((i) => ({
            id: i.id, type: i.type, name: i.name, keyless: i.keyless,
            sealed: valueOf(i) ?? (i.kept === null ? null : { id: i.id, type: i.type, commitment: i.commitment, kept: blob(i.kept) }),
        })),
    };
}

/**
 * The masker's keeping of names past the Space they are purged with, as the deletions' runner hands it: a part of a keeping's operation (erasure.keep's parts), and its
 * last call, which answers once which names its parts held (erasure.keep).
 */
export type KeepNames = {
    readonly part: (request: ErasureKeepPartRequest) => Promise<ErasurePartAnswer>;
    readonly kept: (request: ErasureKeepRequest) => Promise<ErasureKeepAnswer>;
};

/**
 * How many times an operation of the masker's begins again under another id where its last call finds its book lost, step_parts_missing -- the masker started
 * again, the book past its time, a person's erasure of its project --: a transaction's tries (postgresError.ts, ATTEMPTS), past which the masker is unavailable.
 */
export const BOOK_ATTEMPTS = ATTEMPTS;

/** `operate` under an operation's id of its own, begun again under another where the masker lost its book, BOOK_ATTEMPTS times at the most: what it came to. */
export async function underOperation<T>(operate: (operation: string) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await operate(randomUUID());
        } catch (error) {
            if (!(error instanceof MaskerRefused && error.refusal === 'step_parts_missing')) throw error;
            if (attempt >= BOOK_ATTEMPTS) throw new MaskerUnavailable();
        }
    }
}

/** A part's bytes beside its lists, its number as long as any (STEP_PARTS_MOST's): what partsOf counts each part of an operation's parts against. */
export const besidePart = (part: object): number => Buffer.byteLength(JSON.stringify({ ...part, part: Number.MAX_SAFE_INTEGER }), 'utf8');

/** The rows of a table of the project's texts one statement reads for their keys or its texts, as an erasure reads an archive's (ARCHIVE_PAGE_ROWS): its memory bounded. */
export const KEY_LOT_ROWS = ARCHIVE_PAGE_ROWS;

/** A table a keeping reads in lots by its key: what its rows hold, an administrator's texts or the keys of the project's texts, and each lot of them. */
type KeptSource = {
    readonly holds: 'texts' | 'keys'; readonly least: readonly unknown[];
    readonly lot: (tx: Executor, projectId: string, after: readonly unknown[], rows: number) => Promise<Array<{ readonly held: readonly string[]; readonly last: unknown[] }>>;
};

/** What a keeping reads, in its order: the texts an administrator wrote (ADMINISTERED), which carry no key; then the keys of the project's texts, a name's and a piece's. */
const KEPT_SOURCES: readonly KeptSource[] = [
    ...ADMINISTERED.map((of): KeptSource => ({
        holds: 'texts', least: [''],
        lot: async (tx, projectId, [after], rows) => (await administeredPage(tx, of, projectId, String(after), rows))
            .map((row) => ({ held: row.texts.flatMap((text) => text ?? []), last: [row.key] })),
    })),
    ...KEY_SOURCES.map((source): KeptSource => ({
        holds: 'keys', least: source.least,
        lot: async (tx, projectId, after, rows) => (await source.lot(tx, projectId, after, rows, ['erasureKeys', 'pieceKeys'])).map((row) => ({ held: row.keys ?? [], last: row.last })),
    })),
];

/**
 * The names of `request` the masker keeps, under an operation of its own (underOperation): its names registered (part 0), each table read in lots of KEY_LOT_ROWS
 * (KEPT_SOURCES) and handed in parts filled across lots, each STEP_PART_BYTES beside the rest of its call (partsOf), every lot and part whatever an earlier one held,
 * then the names kept asked once (erasure.keep): the core learns no part, lot or text that held one, each part paid even for a name the first holds.
 */
function keptOf(tx: Executor, keep: KeepNames, projectId: string, request: { readonly workspace: string; readonly roots: readonly WireWrap[]; readonly identities: readonly ErasureIdentity[] }) {
    return underOperation(async (operation): Promise<ErasureKeepAnswer['identities']> => {
        const { workspace } = request;
        await keep.part({ workspace, operation, part: 0, roots: request.roots, identities: request.identities, keys: [], texts: [] });
        const beside = besidePart({ workspace, operation, roots: [], identities: [], keys: [], texts: [] });
        let [held, parts] = [{ texts: [] as string[], keys: [] as string[] }, 0];
        // What is held and `more`, each once, in parts: each full part handed, the last held for the next lot, or handed at the end.
        const handed = async (more: { readonly texts?: readonly string[]; readonly keys?: readonly string[] }, end: boolean): Promise<void> => {
            const cut = partsOf({ texts: [...new Set([...held.texts, ...more.texts ?? []])], keys: [...new Set([...held.keys, ...more.keys ?? []])] },
                Math.min(STEP_PART_BYTES + beside, MASKER_CALL_MAX_BYTES), beside, MASKER_CALL_MAX_BYTES);
            if (cut === null) throw new TypeError('a text or a key of the project passes what a call to the masker carries');
            held = end ? { texts: [], keys: [] } : cut.pop()!;
            for (const part of cut.filter((one) => one.texts.length + one.keys.length > 0)) {
                parts += 1;
                await keep.part({ workspace, operation, part: parts, roots: [], identities: [], ...part });
            }
        };
        for (const source of KEPT_SOURCES) {
            for (let after = source.least; ;) {
                const lot = await source.lot(tx, projectId, after, KEY_LOT_ROWS);
                const read = lot.flatMap((row) => row.held);
                await handed(source.holds === 'texts' ? { texts: read } : { keys: read }, false);
                if (lot.length < KEY_LOT_ROWS) break;
                after = lot.at(-1)!.last;
            }
        }
        await handed({}, true);
        const { identities } = await keep.kept({ workspace, operation, parts });
        if (!answeredOf(request.identities, identities)) throw new MaskerUnavailable();
        return identities;
    });
}

/**
 * The erasure keys of the names whole in clear among the project's texts, none of hers, read in lots of KEY_LOT_ROWS by each table's key (KEY_SOURCES), every lot read,
 * each lot's handed `send`, each key once: what the masker reads an administrator's text beside (storeErasure.ts, RewriteBeside). The worker's reads alone.
 */
export async function othersAmong(db: Executor, erasure: PersonErasure, send: (keys: readonly string[]) => Promise<void>): Promise<void> {
    const hers = new Set(erasure.erasureKeys);
    for (const source of KEY_SOURCES) {
        for (let after = source.least; ;) {
            const lot = await source.lot(db, erasure.projectId, after, KEY_LOT_ROWS, ['erasureKeys']);
            const keys = [...new Set(lot.flatMap((row) => row.keys ?? []))].filter((key) => !hers.has(key));
            if (keys.length > 0) await send(keys);
            if (lot.length < KEY_LOT_ROWS) break;
            after = lot.at(-1)!.last;
        }
    }
}

/**
 * The next values of a Space marked deleted taken in `tx`, `rows` of them or one call's identities at the most, in the order of their ids: how many. Where none
 * is the last of a name -- one no live Space holds, its canonical not kept --, in one statement; else, the project's mark held (keptHeld), `keep` seals those an
 * administrator's text or a key of the project's texts holds (keptOf), and the last statement deletes the values read, keeping those, the others keyless.
 */
export async function takeSpaceValues(tx: Transaction, keep: KeepNames, projectId: string, spaceId: string, rows: number): Promise<number> {
    // No statistic is kept of an id: the values are read by their key first, then what each needs by its id, and deleted by their row ids. A Space
    // marked deleted holds a name for no one, so that of two purges at once each keeps it, the second writing nothing.
    const [read] = await rowsOf<{ taken: number; ids: string[]; roots: WrapRow[]; identities: IdentityRow[]; deletions: string }>(tx, sql`WITH next AS MATERIALIZED (
    SELECT v.*, (SELECT e.entity_class FROM core.entity_identity e WHERE e.project_id = ${projectId} AND e.entity_id = v.entity_id) = 'name'
        AND (SELECT k.sealed IS NOT NULL FROM core.entity_canonicals k WHERE k.project_id = ${projectId} AND k.entity_id = v.entity_id) IS NOT TRUE
        AND NOT EXISTS (SELECT 1 FROM core.entity_values o WHERE o.project_id = ${projectId} AND o.entity_id = v.entity_id
            AND (SELECT c.deleted_at IS NULL FROM core.clusters c WHERE c.project_id = o.project_id AND c.cluster_id = o.cluster_id)) AS last
    FROM (SELECT x.ctid AS at, x.entity_id, x.cluster_id, x.ciphertext, ${epochOf(sql`x.ciphertext`)} AS epoch FROM core.entity_values x
        WHERE x.project_id = ${projectId} AND x.cluster_id = ${spaceId} ORDER BY x.entity_id LIMIT ${Math.min(rows, MAX_ERASURE_IDENTITIES)}) AS v
),
gone AS (
    DELETE FROM core.entity_values x WHERE x.ctid = ANY (ARRAY(SELECT n.at FROM next n WHERE NOT EXISTS (SELECT 1 FROM next l WHERE l.last)))
    RETURNING 1
)
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS taken, ARRAY(SELECT n.entity_id FROM next n) AS ids,
    ${materialOf(projectId, sql`next v JOIN core.entity_identity e ON e.project_id = ${projectId} AND e.entity_id = v.entity_id WHERE v.last`)}, ${deletionsOf(projectId)}`);
    const names = (read?.identities ?? []).flatMap((i) => valueOf(i) ?? []);
    if (read === undefined || names.length === 0) return read?.taken ?? 0;
    await keptHeld(tx, projectId);
    const identities = await keptOf(tx, keep, projectId, { workspace: projectId, roots: wires(read.roots), identities: names });
    // Kept of the values it deletes itself alone: a name an erasure took before the mark was held is not. A name kept takes the place of its keyless row and
    // none takes a kept one's, so that of two purges one never undoes the other's; its project's row then owes a check from the deletions it was kept at,
    // where it owed none from fewer.
    const [kept] = await rowsOf<{ taken: number }>(tx, sql`WITH gone AS (
    DELETE FROM core.entity_values x WHERE x.ctid = ANY (ARRAY(SELECT v.at FROM pg_catalog.unnest(${textList(read.ids)}) AS i(id),
        LATERAL (SELECT o.ctid AS at FROM core.entity_values o WHERE o.project_id = ${projectId} AND o.cluster_id = ${spaceId} AND o.entity_id = i.id LIMIT 1) AS v))
    RETURNING x.entity_id
),
written AS (
    INSERT INTO core.entity_canonicals AS c (project_id, entity_id, sealed, checked)
    SELECT ${projectId}, g.entity_id, pg_catalog.decode(k.sealed, 'hex'), ${read.deletions}::pg_catalog.int8
    FROM gone g JOIN pg_catalog.unnest(${textList(names.map(({ id }) => id))}) AS n(id) ON n.id = g.entity_id
        LEFT JOIN ROWS FROM (pg_catalog.unnest(${textList(identities.map(({ id }) => id))}),
            pg_catalog.unnest(${textList(identities.map(({ sealed }) => Buffer.from(sealed, 'base64url').toString('hex')))})) AS k(id, sealed) ON k.id = g.entity_id
    ORDER BY g.entity_id
    ON CONFLICT (project_id, entity_id) DO UPDATE SET sealed = excluded.sealed, checked = excluded.checked WHERE c.sealed IS NULL
    RETURNING c.sealed IS NOT NULL AS sealed
),
owes AS (
    UPDATE core.identity_steps s SET kept_checked = LEAST(coalesce(s.kept_checked, ${read.deletions}::pg_catalog.int8), ${read.deletions}::pg_catalog.int8)
    WHERE s.project_id = ${projectId} AND EXISTS (SELECT 1 FROM written w WHERE w.sealed)
    RETURNING 1
)
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS taken`);
    return kept!.taken;
}

/**
 * A keeping's hold of its project before it reads the keys and canonicals it may let a name go by, the mark alone in the line whole to its commit, unmoved
 * (sealedIngestFacts.ts): each writer of a key committed before its next snapshot or waits for its commit, an erasure waits or is waited for whole; ErasureMarkMissing where none is.
 */
async function keptHeld(tx: Executor, projectId: string): Promise<void> {
    const [held] = await rowsOf<{ mark: string | null }>(tx, sql`SELECT ${erasureMarkHeld(projectId, 'line', 'alone')} AS mark`);
    if (erasureMarkOf(held?.mark ?? null) === null) throw new ErasureMarkMissing();
}

/** A project's check of the canonicals it keeps, in hand: its project, the deletions counted when it was taken, as of which it checks them, and its failures in a row. */
export type KeptCheck = { readonly projectId: string; readonly deletions: string; readonly attempts: number };

/**
 * The first project past `after` in their order that owes a check of the canonicals it keeps (core.identity_steps, kept_owed: kept_checked short of its deletions),
 * its pause past at `at`: its check, as of the deletions counted as it is read; none where none is. Read by the projects owed alone (identity_steps_kept_owed_idx).
 */
export async function owedKeptCheck(db: Executor, after: string, at: number): Promise<KeptCheck | null> {
    const [owed] = await rowsOf<KeptCheck>(db, sql`SELECT s.project_id AS "projectId", s.deletions::pg_catalog.text AS deletions, s.kept_attempts AS attempts
    FROM core.identity_steps s WHERE s.kept_owed AND s.project_id > ${after}
        AND (s.kept_available_at IS NULL OR s.kept_available_at <= ${new Date(at).toISOString()}::pg_catalog.timestamptz)
    ORDER BY s.project_id LIMIT 1`);
    return owed ?? null;
}

/** A call of a check: how many canonicals it checked and how many of them went, none held by a key or a text any more; none checked where the check is done. */
export type KeptChecked = { readonly checked: number; readonly gone: number };

/** A canonical a check owes, as its keeping asks it: its identity, its sealed row, and its project's roots. */
type Owed = { readonly id: string; readonly type: ErasureIdentity['type']; readonly commitment: string; readonly sealed: string; readonly roots: WrapRow[] };

/** The canonicals `check` owes, one call's at the most in their order; of `among` alone, each locked FOR UPDATE SKIP LOCKED, where given: under the mark, held first. */
const owedOf = (db: Executor, check: KeptCheck, among: readonly string[] | null): Promise<Owed[]> => rowsOf<Owed>(db, sql`WITH owed AS MATERIALIZED (
    SELECT k.entity_id, k.sealed FROM core.entity_canonicals k
    WHERE k.project_id = ${check.projectId} AND k.sealed IS NOT NULL AND k.checked < ${check.deletions}::pg_catalog.int8${among === null ? sql`` : sql` AND k.entity_id = ANY(${textList(among)})`}
    ORDER BY k.entity_id LIMIT ${MAX_ERASURE_IDENTITIES}${among === null ? sql`` : sql` FOR UPDATE OF k SKIP LOCKED`}
)
SELECT e.entity_id AS id, e.entity_type AS type, e.commitment, pg_catalog.encode(o.sealed, 'hex') AS sealed, ${rootsOf(check.projectId)}
FROM owed o JOIN core.entity_identity e ON e.project_id = ${check.projectId} AND e.entity_id = o.entity_id ORDER BY e.entity_id`);

/** Those of `owed` a key or a text of the project holds, as `keep` answers once handed them all (keptOf). */
const heldOf = async (db: Executor, keep: KeepNames, check: KeptCheck, owed: readonly Owed[]): Promise<Set<string>> => new Set((await keptOf(db, keep, check.projectId, {
    workspace: check.projectId, roots: wires(owed[0]!.roots), identities: owed.map(({ id, type, commitment, sealed }) => ({ id, type, commitment, kept: blob(sealed) })),
})).map(({ id }) => id));

/**
 * The next canonicals of `check`'s project not checked as of its deletions, one call's at the most, read and handed `keep` under no hold: those a text holds stamped
 * checked, a row another holds left to the next -- a write adds holders, a deletion counted owes the check again --; those held by nothing read again under the mark
 * (keptHeld), FOR UPDATE SKIP LOCKED, and handed again, each still held by nothing gone, its name added to the day's batch, the upkeep asked of their rows. None
 * left, its project's row says the check done as of those deletions, none kept where no canonical is sealed, its failures cleared. */
export async function checkKept(db: Database, keep: KeepNames, check: KeptCheck): Promise<KeptChecked> {
    const owed = await owedOf(db, check, null);
    if (owed.length === 0) {
        // Its project's row held first, its canonicals read after: a purge's keep, which owes the check from the deletions it read on that row, commits before or after it.
        await inTransaction(db, async (tx) => {
            await rowsOf(tx, sql`SELECT 1 FROM core.identity_steps s WHERE s.project_id = ${check.projectId} FOR NO KEY UPDATE`);
            await rowsOf(tx, sql`UPDATE core.identity_steps s SET kept_attempts = 0, kept_available_at = NULL, kept_checked = CASE WHEN EXISTS (SELECT 1 FROM core.entity_canonicals k
    WHERE k.project_id = ${check.projectId} AND k.sealed IS NOT NULL) THEN ${check.deletions}::pg_catalog.int8 END
    WHERE s.project_id = ${check.projectId} AND NOT EXISTS (SELECT 1 FROM core.entity_canonicals k
        WHERE k.project_id = ${check.projectId} AND k.sealed IS NOT NULL AND k.checked < ${check.deletions}::pg_catalog.int8) RETURNING 1`);
        });
        return { checked: 0, gone: 0 };
    }
    const held = await heldOf(db, keep, check, owed);
    const [stamped] = held.size === 0 ? [] : await rowsOf<{ checked: number }>(db, sql`WITH stamped AS (
    UPDATE core.entity_canonicals k SET checked = ${check.deletions}::pg_catalog.int8
    WHERE k.project_id = ${check.projectId} AND k.entity_id IN (SELECT o.entity_id FROM core.entity_canonicals o WHERE o.project_id = ${check.projectId}
        AND o.entity_id = ANY(${textList([...held])}) AND o.sealed IS NOT NULL AND o.checked < ${check.deletions}::pg_catalog.int8 ORDER BY o.entity_id FOR UPDATE SKIP LOCKED)
    RETURNING 1
)
SELECT pg_catalog.count(*)::pg_catalog.int4 AS checked FROM stamped`);
    const unheld = owed.flatMap(({ id }) => (held.has(id) ? [] : [id]));
    const went = unheld.length === 0 ? { checked: 0, gone: 0 } : await inTransaction(db, async (tx) => {
        await keptHeld(tx, check.projectId);
        const again = await owedOf(tx, check, unheld);
        if (again.length === 0) return { checked: 0, gone: 0 };
        const kept = await heldOf(tx, keep, check, again);
        const batch = batchAdded(check.projectId, sql`pg_catalog.statement_timestamp()`, sql`SELECT c.id FROM checked c WHERE c.gone`, { deletion: false, counted: sql`false`, after: ['checked'] });
        const upkeep = upkeepAsk({ roots: ['entity_canonicals', 'identity_steps'], spaces: [] }, sql`batch_added`);
        const [checked] = await rowsOf<{ checked: number; gone: number }>(tx, sql`WITH checked AS (
    UPDATE core.entity_canonicals k SET sealed = CASE WHEN k.entity_id = ANY(${textList([...kept])}) THEN k.sealed END, checked = ${check.deletions}::pg_catalog.int8
    WHERE k.project_id = ${check.projectId} AND k.entity_id = ANY(${textList(again.map(({ id }) => id))})
    RETURNING k.entity_id AS id, k.sealed IS NULL AS gone
),
${batch.cte},
${upkeep.cte}
SELECT pg_catalog.count(*)::pg_catalog.int4 AS checked, (pg_catalog.count(*) FILTER (WHERE c.gone))::pg_catalog.int4 AS gone, ${batch.told} AS "batchTold", ${upkeep.told} AS told FROM checked c`);
        return { checked: checked?.checked ?? 0, gone: checked?.gone ?? 0 };
    });
    return { checked: (stamped?.checked ?? 0) + went.checked, gone: went.gone };
}

/** The check of a project that failed put off on its row, after its rollback, until `availableAt`: its failures in a row counted. */
export async function putOffKeptCheck(db: Executor, projectId: string, availableAt: number): Promise<void> {
    await rowsOf(db, sql`UPDATE core.identity_steps s SET kept_attempts = s.kept_attempts + 1, kept_available_at = ${new Date(availableAt).toISOString()}::pg_catalog.timestamptz
    WHERE s.project_id = ${projectId} RETURNING 1`);
}

/** A write's dictionary as a step holds it to seal it again: its Space and family, its pieces in order, the Space's current epoch and the wraps of both epochs. */
export type HeldDictionary = {
    readonly clusterId: string; readonly memoryId: string; readonly pieces: readonly string[]; readonly currentEpoch: number;
    readonly from: readonly CarriedWrap[]; readonly to: readonly CarriedWrap[];
};

/**
 * The dictionary of the write `ns`, its pieces locked in their order FOR UPDATE in `tx` until its commit, so that two erasures resealing
 * one dictionary wait for each other; with the wraps of its pieces' epoch and of its Space's current one. Null where the write has none.
 */
export async function holdDictionary(tx: Transaction, projectId: string, ns: string): Promise<HeldDictionary | null> {
    const pieces = await rowsOf<{ cluster_id: string; memory_id: string; blob: string; epoch: number }>(tx, sql`SELECT d.cluster_id, d.memory_id,
        pg_catalog.encode(d.ciphertext, 'hex') AS blob, ${epochOf(sql`d.ciphertext`)} AS epoch
        FROM core.family_tier3_dictionaries d WHERE d.project_id = ${projectId} AND d.ns = ${ns} ORDER BY d.piece FOR UPDATE`);
    const first = pieces[0];
    if (first === undefined) return null;
    const [wraps] = await rowsOf<{ current: number; from: WrapRow[]; to: WrapRow[] }>(tx, sql`SELECT c.current_epoch AS current,
        (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.purpose, w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.key_id), '[]'::pg_catalog.jsonb)
            FROM core.enclave_wraps w WHERE w.project_id = ${projectId} AND w.scope = c.cluster_id AND w.counter = ${first.epoch}::pg_catalog.int4 AND w.purpose IN (2, 4)) AS from,
        (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.purpose, w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.key_id), '[]'::pg_catalog.jsonb)
            FROM core.enclave_wraps w WHERE w.project_id = ${projectId} AND w.scope = c.cluster_id AND w.counter = c.current_epoch AND w.purpose = 2) AS to
        FROM core.clusters c WHERE c.project_id = ${projectId} AND c.cluster_id = ${first.cluster_id}`);
    return {
        clusterId: first.cluster_id, memoryId: first.memory_id, pieces: pieces.map((p) => Buffer.from(p.blob, 'hex').toString('base64url')),
        currentEpoch: wraps?.current ?? 0, from: carried(wraps?.from ?? []), to: carried(wraps?.to ?? []),
    };
}

/** The dictionary of the write `ns` replaced by `pieces` in `tx`, which holds it: its rows deleted, then the new ones inserted, their count theirs. */
export async function replaceDictionary(tx: Transaction, projectId: string, ns: string, held: HeldDictionary, pieces: readonly string[]): Promise<void> {
    await rowsOf(tx, sql`DELETE FROM core.family_tier3_dictionaries WHERE project_id = ${projectId} AND ns = ${ns} RETURNING piece`);
    await rowsOf(tx, sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
        SELECT ${projectId}, ${ns}, p.ord::pg_catalog.int2, ${pieces.length}::pg_catalog.int2, ${held.clusterId}, ${held.memoryId}, pg_catalog.decode(p.blob, 'hex')
        FROM pg_catalog.unnest(${textList(pieces.map((piece) => Buffer.from(piece, 'base64url').toString('hex')))}) WITH ORDINALITY AS p(blob, ord) RETURNING piece`);
}
