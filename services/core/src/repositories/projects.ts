// A project's settings, written in Postgres: its records' switch (core.projects.record_extraction), which a version's third stage reads
// with its source (documentStages.ts, readStageLaterSource), and its masking profile (masking_off, masking_version), which each masking
// request reads in its first statement (sealedIngestFacts.ts, profileColumn). One statement, its caller's read carried beside its write
// (administration.ts, administrationCallerCte), conditioned on the administrator's session off its caller's row (ADMINISTERING_CALLER):
// with another key's proof, a data session, a session revoked or a role lost, it writes nothing. A profile asked of it is written in a
// transaction of its own, its row locked first for an administrator alone, its profile read there: its audit line, and where it masks a
// category again, its withholding of each weaker version, on the partitions of those versions' Spaces alone; nothing of another project's.

import { sql, type SQL } from 'drizzle-orm';
import { inCategoryOrder, SWITCHABLE_CATEGORIES, type MaskingProfile } from '../../../../packages/masker-wire/src/index.ts';
import type { Database, Executor } from '../../../../packages/db/src/index.ts';
import type { SessionProof } from '../session/ports.ts';
import { ADMINISTERING_CALLER, administrationCallerCte, administrationCallerOf, CALLER_COLUMNS, type AdministrationCaller, type AdministrationCallerRow } from './administration.ts';
import { NOTHING_TAKEN, retireDerived } from './derivedAnswers.ts';
import { withheldWords, withholdingParts, type WithheldVersion } from './documentStages.ts';
import { profileOf } from './maskingProfile.ts';
import { errorChain, inTransaction } from './postgresError.ts';

/** A project's settings' statement failed, reduced to a code: the first a cause under the failure carries, else none. */
export class ProjectSettingsFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a project's settings' statement failed${code === null ? '' : `: ${code}`}`);
        this.name = 'ProjectSettingsFailure';
        this.code = code;
    }
}

/**
 * A project's settings, as an update left them, and the documents the update withheld: each version masked under a profile that left in
 * clear a category the update masks again, read by no reader and sent to no model until its document is sent again (core.documents.withheld_at).
 */
export type ProjectSettings = { readonly projectId: string; readonly recordExtraction: boolean; readonly masking: MaskingProfile; readonly withheld: number };

/** What an update's statement came to: its caller, and the settings it left, none where it wrote nothing. */
export type ProjectSettingsUpdate = { readonly caller: AdministrationCaller; readonly settings: ProjectSettings | null };

/** What an update asks: the records' switch, the categories the masking profile leaves in clear, each where it names one. */
export type ProjectSettingsAsked = { readonly recordExtraction?: boolean; readonly maskingOff?: readonly string[] };

/** A profile as its audit line keeps it: its version, then each category it leaves in clear, a space before each, in their order (PROFILE_STATE). */
const stateOf = (version: SQL, off: SQL): SQL => sql`(${version})::pg_catalog.text || coalesce((SELECT pg_catalog.string_agg(' ' || c, ''
    ORDER BY pg_catalog.array_position(${sql.param(SWITCHABLE_CATEGORIES)}::pg_catalog.text[], c)) FROM pg_catalog.unnest(${off}) AS x (c)), '')`;

/**
 * Sets what `asked` names for the live project `projectId`, for the administrator the session `proof` names, with its audit line; for any other caller nothing.
 * A new set of categories is a transaction tried again on a deadlock (inTransaction), the row locked first by the statement that reads the caller, an
 * administrator's alone, so that the withholding reads every version a stage committed; the answers on those, on the versions before them or on their
 * writes retired, counted if keyed.
 */
export async function updateProjectSettings(db: Executor, proof: SessionProof, projectId: string, asked: ProjectSettingsAsked): Promise<ProjectSettingsUpdate> {
    const off = asked.maskingOff === undefined ? null : inCategoryOrder(asked.maskingOff);
    if (off !== null && (off.length !== asked.maskingOff!.length || off.some((c) => !SWITCHABLE_CATEGORIES.includes(c)))) {
        throw new RangeError('a masking profile leaves in clear each category once, none of the floor');
    }
    if (off === null) return (await settingsWritten(db, proof, projectId, asked, off, false).catch(failed)).outcome;
    return inTransaction(db as Database, async (tx) => {
        const [held] = await tx.execute<AdministrationCallerRow & { readonly held: boolean; readonly off: string[] | null }>(sql`WITH ${administrationCallerCte(tx, proof, projectId)},
admin AS (${ADMINISTERING_CALLER}),
held AS (SELECT p.project_id, p.masking_off FROM core.projects AS p, admin WHERE p.project_id = ${projectId} AND p.deleted_at IS NULL FOR NO KEY UPDATE OF p)
SELECT ${CALLER_COLUMNS}, EXISTS (SELECT 1 FROM held) AS "held", (SELECT h.masking_off FROM held h) AS "off" FROM caller`);
        if (held?.held !== true) return { caller: administrationCallerOf(held), settings: null };
        // A category the profile held leaves in clear and the new one masks: the change withholds; one that masks none again builds no withholding.
        const asks = new Set<string>(off);
        const raises = (held.off ?? []).some((category) => !asks.has(category));
        const written = await settingsWritten(tx, proof, projectId, asked, off, raises);
        if (written.withheldAt !== null) await withheldWords(tx, projectId, written.withheld, written.withheldAt);
        if (written.versions.length > 0) await retireDerived(tx, projectId, { ...NOTHING_TAKEN, versions: written.versions, writes: written.writes }, 'withheld', undefined, 'keyed');
        return written.outcome;
    }).catch(failed);
}

/** A settings' statement's failure as its first code, none where no cause carries one. */
function failed(error: unknown): never {
    for (const e of errorChain(error)) {
        if (typeof e.code === 'string') throw new ProjectSettingsFailure(e.code);
    }
    throw new ProjectSettingsFailure(null);
}

/** What the settings' statement wrote: its outcome, and what it withheld -- each version as its words' rows are keyed, and its instant --, none where it built none. */
type SettingsWritten = {
    readonly outcome: ProjectSettingsUpdate; readonly versions: readonly string[]; readonly writes: readonly string[];
    readonly withheld: readonly WithheldVersion[]; readonly withheldAt: string | null;
};

/**
 * The settings' one statement: its update, and where `withholding`, the versions it withheld and those before each, whose masking nothing kept says, each as
 * an answer's source names it (DOCUMENT_VERSION), and their pages' writes, each a namespace a version's passages were masked in, from which the retirement
 * walks to the records' and the brief's (derivedOf).
 */
async function settingsWritten(db: Executor, proof: SessionProof, projectId: string, asked: ProjectSettingsAsked, off: readonly string[] | null,
    withholding: boolean): Promise<SettingsWritten> {
    const rows = await db.execute(sql`WITH ${administrationCallerCte(db, proof, projectId)},
admin AS (${ADMINISTERING_CALLER}),
upd AS (
    UPDATE core.projects AS p SET record_extraction = coalesce(${asked.recordExtraction ?? null}::pg_catalog.bool, o.record_extraction),
        masking_off = CASE WHEN o.changes THEN ${sql.param(off)}::pg_catalog.text[] ELSE o.masking_off END,
        masking_version = o.masking_version + CASE WHEN o.changes THEN 1 ELSE 0 END
    FROM admin, (SELECT q.project_id, q.record_extraction, q.masking_off, q.masking_version,
            coalesce(NOT (q.masking_off @> ${sql.param(off)}::pg_catalog.text[] AND q.masking_off <@ ${sql.param(off)}::pg_catalog.text[]), false) AS changes
        FROM core.projects AS q WHERE q.project_id = ${projectId} AND q.deleted_at IS NULL FOR NO KEY UPDATE) AS o
    WHERE p.project_id = o.project_id
    RETURNING p.project_id, p.record_extraction, p.masking_off, p.masking_version, o.masking_off AS off_was, o.masking_version AS version_was, o.changes,
        admin.subject AS updated_by
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT u.project_id, 'subject', u.updated_by, 'project_updated', 'projects', 'projects:' || u.project_id FROM upd u
    RETURNING id
),
profile_audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, before_state, after_state, occurred_at, expires_at)
    SELECT u.project_id, 'subject', u.updated_by, 'masking_profile_changed', 'projects', 'projects:' || u.project_id,
        ${stateOf(sql.raw('u.version_was'), sql.raw('u.off_was'))}, ${stateOf(sql.raw('u.masking_version'), sql.raw('u.masking_off'))},
        pg_catalog.clock_timestamp(), 'infinity'::pg_catalog.timestamptz
    FROM upd u WHERE u.changes
    RETURNING id
)${withholding ? sql`,
-- The categories the change masks that the profile before left in clear, whose versions the stages' withholding takes (withholdingParts).
raised AS (
    SELECT u.project_id, ARRAY(SELECT x.c FROM pg_catalog.unnest(u.off_was) AS x (c) WHERE NOT x.c = ANY (u.masking_off)) AS masked FROM upd u WHERE u.changes
)${withholdingParts(db)}` : sql``}
SELECT ${CALLER_COLUMNS}, (SELECT pg_catalog.jsonb_build_array(u.record_extraction, u.masking_version, pg_catalog.to_jsonb(u.masking_off),
        ${withholding ? sql`(SELECT pg_catalog.count(*) FROM withheld)` : sql`0`}) FROM upd u) AS "settings",
    ${withholding ? sql`ARRAY(SELECT w.document_id || ':' || v.n FROM withheld w CROSS JOIN LATERAL pg_catalog.generate_series(1, w.version) AS v (n) ORDER BY w.document_id, v.n) AS "versions",
    ARRAY(SELECT x.tier3_ns FROM withheld_writes x ORDER BY x.tier3_ns) AS "writes",
    pg_catalog.jsonb_build_object('spaces', ARRAY(SELECT w.space_key FROM withheld w ORDER BY w.document_id),
        'documents', ARRAY(SELECT w.document_id FROM withheld w ORDER BY w.document_id), 'at', (SELECT w.withheld_at::pg_catalog.text FROM withheld w LIMIT 1)) AS "withheld"`
        : sql`ARRAY[]::pg_catalog.text[] AS "versions", ARRAY[]::pg_catalog.text[] AS "writes", NULL::pg_catalog.jsonb AS "withheld"`}
FROM caller`) as unknown as Array<AdministrationCallerRow & {
        readonly settings: readonly [boolean, number, string[], number] | null; readonly versions: string[]; readonly writes: string[];
        readonly withheld: { readonly spaces: string[]; readonly documents: string[]; readonly at: string | null } | null;
    }>;
    const [row] = rows;
    const settings = row?.settings ?? null;
    if (settings === null) return { outcome: { caller: administrationCallerOf(row), settings: null }, versions: [], writes: [], withheld: [], withheldAt: null };
    const withheld = row?.withheld ?? null;
    return {
        outcome: { caller: administrationCallerOf(row), settings: { projectId, recordExtraction: settings[0], masking: profileOf([settings[1], settings[2]]), withheld: Number(settings[3]) } },
        versions: row?.versions ?? [], writes: row?.writes ?? [],
        withheld: (withheld?.spaces ?? []).map((spaceKey, i) => ({ spaceKey, documentId: withheld!.documents[i]! })), withheldAt: withheld?.at ?? null,
    };
}
