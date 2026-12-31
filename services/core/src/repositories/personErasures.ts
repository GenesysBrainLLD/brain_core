// A person's erasure, proposed and confirmed, in Postgres: given one of her identities, what is hers is proposed at the project's current
// generation -- the identities of her class, those an administrator's links reach and those the identity step linked; a writing inside a
// page's URL that stands for one of them (core.url_writings); the identifiers, domains, e-mails and phones a write holds beside one of
// them (core.seen_together), or a passage that names one of them under another type than a person's; and the identities the step read
// beside her class and did not link, which the masker alone finds (identity.unlinked): candidates never erased unconfirmed --, each with
// the masked passage it stands in (storeErasure.ts, candidatePassages). An administrator confirms the exact ids and the generation that showed them, each one the proposal holds at that
// generation and at the current one, her account where what she wrote goes too, or both, and the erasure's record is written with its
// audit line, the erasure acting on those alone whatever generation is published since (the worker's erasureRunner.ts runs its steps).
// The record names her until its last step; the audit line never does.

import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { AdministrationCaller, SessionProof } from '../session/ports.ts';
import {
    AGAIN_COLUMNS, CALLER_COLUMNS, administrationCallerCte, administrationCallerOf, administratorOf, callerAgain, instant, writeCallerOf,
    type AdministrationCallerRow, type WriteCallerRow,
} from './administration.ts';
import type { ErasureRecipient } from './identityClasses.ts';
import { tagsOfRow } from './nameTags.ts';
import { errorChain } from './postgresError.ts';
import { SEEN_TYPES, textList } from './registryWrite.ts';
import { carried, carriedParts, type WrapRow } from './sealedIngestFacts.ts';
import { PERSON_ERASURE_IDENTITIES_MOST, PERSON_ERASURE_IDENTITY_STEPS } from '../schema/person-erasures.ts';
import type { ChangeOwners } from './changeOwners.ts';
import { passagesNaming } from './storeErasure.ts';
import { writerLeft, writerOf } from './writerRows.ts';
import type { WireWrap } from '../../../../packages/masker-wire/src/index.ts';

/** A statement of an erasure's proposal, confirmation or record failed, reduced to a code: the first a cause under the failure carries. */
export class PersonErasureFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a statement of a person's erasure failed${code === null ? '' : `: ${code}`}`);
        this.name = 'PersonErasureFailure';
        this.code = code;
    }
}

/** A statement of the erasure's repositories run, its failure reduced to its code (PersonErasureFailure): the one copy. */
export async function erasureRows<T>(db: Executor, statement: SQL): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new PersonErasureFailure(e.code);
        }
        throw new PersonErasureFailure(null);
    }
}

/**
 * What stands a candidate of her erasure: her class at the generation, reached from her by an administrator's links (`class`) or linked by
 * the identity step alone (`step`), a writing inside a URL standing for one of them, a value seen beside one, or an identity the step read
 * beside one and did not link (`unlinked`).
 */
export type CandidateRelation = 'class' | 'step' | 'url' | 'seen' | 'unlinked';

/** A candidate: an identity, its saved type, its relation, and the write a relation of a write was recorded at. */
export type ErasureCandidate = { readonly id: string; readonly type: string; readonly relation: CandidateRelation; readonly ns: string | null };

/** The types a value seen beside her is proposed of: every type seen together but a person's. */
const VALUE_TYPES = SEEN_TYPES.filter((type) => type !== 'PERSON');

/**
 * The candidates of an erasure of `identityId`, CTEs of a `WITH RECURSIVE` ending in `candidates (relation, id, type, ns, rank)`: her class at
 * `shown` and at `current`, by an administrator's links within it or the step's; each writing standing for one of them, each value seen
 * beside one in a write whose page said together who stands in it, as persons, and each of `unlinked` outside her class; none where the project
 * holds no such identity, nor another's. Then, of a person whom a passage names under another type, as a card's line does before a sentence says who
 * she is, the values of that very passage, by its own tags: past every other in `rank`, so that they take the place of none where the list is cut.
 */
function candidatesCtes(db: Pick<Executor, 'select'>, projectId: string, identityId: string, shown: SQL, current: SQL, unlinked: readonly string[] = []): SQL {
    return sql`asked AS (
    SELECT e.entity_id FROM core.entity_identity e WHERE e.project_id = ${projectId} AND e.entity_id = ${identityId}
),
shown_root AS (
    SELECT COALESCE((SELECT r.root_id FROM core.identity_roots r WHERE r.project_id = ${projectId} AND r.generation = ${shown} AND r.entity_id = a.entity_id),
        a.entity_id) AS id FROM asked a
),
current_root AS (
    SELECT COALESCE((SELECT r.root_id FROM core.identity_roots r WHERE r.project_id = ${projectId} AND r.generation = ${current} AND r.entity_id = a.entity_id),
        a.entity_id) AS id FROM asked a
),
class AS (
    (SELECT root.id FROM shown_root root
        UNION SELECT r.entity_id FROM core.identity_roots r, shown_root root WHERE r.project_id = ${projectId} AND r.generation = ${shown} AND r.root_id = root.id)
    INTERSECT
    (SELECT root.id FROM current_root root
        UNION SELECT r.entity_id FROM core.identity_roots r, current_root root WHERE r.project_id = ${projectId} AND r.generation = ${current} AND r.root_id = root.id)
),
manual (id) AS (
    SELECT a.entity_id FROM asked a
    UNION SELECT CASE WHEN l.entity_id = m.id THEN l.other_id ELSE l.entity_id END FROM manual m
    JOIN core.identity_links l ON l.project_id = ${projectId} AND (l.entity_id = m.id OR l.other_id = m.id)
    WHERE l.entity_id IN (SELECT id FROM class) AND l.other_id IN (SELECT id FROM class)
),
writings AS (
    SELECT DISTINCT u.writing_id AS id, u.ns FROM core.url_writings u
    WHERE u.project_id = ${projectId} AND u.stands_for IN (SELECT id FROM class) AND u.writing_id NOT IN (SELECT id FROM class)
),
beside AS (
    SELECT DISTINCT v.entity_id AS id, v.ns FROM core.seen_together p
    JOIN core.seen_together v ON v.project_id = p.project_id AND v.ns = p.ns
    JOIN core.entity_identity e ON e.project_id = v.project_id AND e.entity_id = v.entity_id
    WHERE p.project_id = ${projectId} AND p.entity_id IN (SELECT id FROM class) AND e.entity_type = ANY(${textList(VALUE_TYPES)})
        AND v.entity_id NOT IN (SELECT id FROM class)
),
in_passage AS (
    SELECT pg_catalog.substr(pg_catalog.right(t.tag, 17), 1, 16) AS id, pg_catalog.min(g.tier3_ns) AS ns
    FROM core.entity_identity e CROSS JOIN LATERAL ${passagesNaming(db, projectId, sql`pg_catalog.array_remove(${tagsOfRow(sql`e.entity_type`, sql`e.entity_id`)}, '[PERSON_' || e.entity_id || ']')`)} AS g
    CROSS JOIN LATERAL pg_catalog.unnest(g.tags) AS t(tag)
    WHERE e.project_id = ${projectId} AND e.entity_id IN (SELECT id FROM class) AND e.entity_type = 'PERSON'
        AND pg_catalog.substr(t.tag, 2, pg_catalog.length(t.tag) - 19) = ANY(${textList(VALUE_TYPES)})
    GROUP BY 1
),
related AS (
    SELECT 'class'::pg_catalog.text AS relation, c.id, NULL::pg_catalog.text AS ns, 0 AS rank FROM manual c
    UNION ALL SELECT 'step', c.id, NULL, 1 FROM class c WHERE c.id NOT IN (SELECT id FROM manual)
    UNION ALL SELECT 'url', w.id, w.ns, 2 FROM writings w
    UNION ALL SELECT 'seen', b.id, b.ns, 3 FROM beside b
    UNION ALL SELECT 'unlinked', u.id, NULL, 3 FROM pg_catalog.unnest(${textList(unlinked)}) AS u(id) WHERE u.id NOT IN (SELECT id FROM class)
    UNION ALL SELECT 'seen', i.id, i.ns, 4 FROM in_passage i
),
candidates AS (
    SELECT r.relation, r.id, e.entity_type AS type, r.ns, r.rank FROM related r JOIN core.entity_identity e ON e.project_id = ${projectId} AND e.entity_id = r.id
)`;
}

/**
 * What the masker reads the identities unlinked beside her class from (identity.unlinked): her class's ids, the sealed state of each
 * generation it is read at, and the workspace's roots; none where a generation keeps no state, since no step read anything there.
 */
export type UnlinkedInputs = { readonly identities: readonly string[]; readonly states: readonly string[]; readonly roots: readonly WireWrap[] };

type UnlinkedRow = { identities: string[]; states: Array<string | null>; roots: WrapRow[] } | null;

/** The inputs of identity.unlinked, as a jsonb column: her class, and the state of each of `generations`; the class CTE named `class`. */
const unlinkedColumn = (projectId: string, generations: readonly SQL[]): SQL => sql`pg_catalog.jsonb_build_object(
    'identities', (SELECT COALESCE(pg_catalog.jsonb_agg(c.id ORDER BY c.id), '[]'::pg_catalog.jsonb) FROM class c),
    'states', pg_catalog.jsonb_build_array(${sql.join(generations.map((g) => sql`(SELECT pg_catalog.encode(s.state, 'hex') FROM core.identity_generations s
        WHERE s.project_id = ${projectId} AND s.generation = ${g})`), sql`, `)}),
    'roots', ${carriedParts(projectId, null, null, sql`SELECT NULL WHERE false`).roots})`;

function unlinkedOf(row: UnlinkedRow | undefined): UnlinkedInputs | null {
    if (row === null || row === undefined || row.identities.length === 0 || row.states.some((s) => s === null)) return null;
    return {
        identities: row.identities, states: row.states.map((s) => Buffer.from(s!, 'hex').toString('base64url')),
        roots: carried(row.roots).map((w) => ({ purpose: w.purpose as WireWrap['purpose'], space: w.space, counter: w.counter, kid: w.kid, blob: w.blob })),
    };
}

/** The type the registry saved of each of `ids` the project holds, in one statement: the identities the masker found unlinked beside her class. */
export async function unlinkedTypes(db: Executor, projectId: string, ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const rows = await erasureRows<{ entity_id: string; entity_type: string }>(db, sql`SELECT e.entity_id, e.entity_type FROM core.entity_identity e
        WHERE e.project_id = ${projectId} AND e.entity_id = ANY(${textList(ids)})`);
    return new Map(rows.map((r) => [r.entity_id, r.entity_type]));
}

/** What a proposal read: its caller, the project's current generation, and the candidates of the identity asked at it. */
export type ErasureProposalRead = {
    readonly caller: AdministrationCaller;
    readonly generation: number;
    /** One for each id, by its strongest relation, at most as many as a confirmation takes: the cut keeps her class, then the writings, then the values, those of a write first. */
    readonly candidates: readonly ErasureCandidate[];
    /** Whether more ids stand than a confirmation takes, the candidates cut at PERSON_ERASURE_IDENTITIES_MOST. */
    readonly truncated: boolean;
    /** Whether the project holds the identity asked. */
    readonly found: boolean;
    /** For an administrator, what the masker reads the identities unlinked beside her class from; none where no step's state is kept. */
    readonly unlinked: UnlinkedInputs | null;
};

export const byCandidate = (a: ErasureCandidate, b: ErasureCandidate) => (a.relation < b.relation ? -1 : a.relation > b.relation ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1
    : (a.ns ?? '') < (b.ns ?? '') ? -1 : 1);

/** The project's current generation of the classes, 0 where none was published: a CTE, `current (generation)`. */
const currentGeneration = (projectId: string): SQL => sql`current AS (
    SELECT COALESCE(pg_catalog.max(g.generation), 0) AS generation FROM core.identity_generations g WHERE g.project_id = ${projectId}
)`;

/**
 * The proposal of an erasure of `identityId` for the caller the session `proof` names, in one statement: the caller, the project's
 * current generation, read once, and the candidates at it, read only for an administrator, one for each id -- the first write its relation
 * was recorded at -- and no more than a confirmation takes. No lock, no write.
 */
export async function readErasureProposal(db: Executor, proof: SessionProof, projectId: string, identityId: string): Promise<ErasureProposalRead> {
    const [row] = await erasureRows<AdministrationCallerRow & { generation: string; found: boolean; candidates: ErasureCandidate[]; truncated: boolean; unlinked: UnlinkedRow }>(db, sql`WITH RECURSIVE ${administrationCallerCte(db, proof, projectId)},
${currentGeneration(projectId)},
${candidatesCtes(db, projectId, identityId, sql`(SELECT generation FROM current)`, sql`(SELECT generation FROM current)`)},
each_id AS (
    SELECT DISTINCT ON (c.id) c.* FROM candidates c WHERE (SELECT administers FROM caller) ORDER BY c.id, c.rank, c.ns
),
ranked AS (
    SELECT e.*, pg_catalog.row_number() OVER (ORDER BY e.rank, e.id) AS n FROM each_id e
)
SELECT ${CALLER_COLUMNS}, (SELECT generation FROM current)::pg_catalog.text AS generation, EXISTS (SELECT 1 FROM asked) AS found,
    (SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('relation', r.relation, 'id', r.id, 'type', r.type, 'ns', r.ns)), '[]'::pg_catalog.jsonb)
        FROM ranked r WHERE r.n <= ${PERSON_ERASURE_IDENTITIES_MOST}) AS candidates,
    EXISTS (SELECT 1 FROM ranked r WHERE r.n > ${PERSON_ERASURE_IDENTITIES_MOST}) AS truncated,
    CASE WHEN (SELECT administers FROM caller) AND EXISTS (SELECT 1 FROM asked) THEN ${unlinkedColumn(projectId, [sql`(SELECT generation FROM current)`])} END AS unlinked
FROM caller`);
    return {
        caller: administrationCallerOf(row), generation: Number(row?.generation ?? 0), found: row?.found === true,
        candidates: [...(row?.candidates ?? [])].sort(byCandidate), truncated: row?.truncated === true, unlinked: unlinkedOf(row?.unlinked),
    };
}

/** The channel an erasure confirmed notifies at its commit, which the erasure's runner listens on (services/core/src/worker/erasureRunner.ts). */
export const ERASURES_CHANNEL = 'core_erasures';

/** Why a confirmation wrote nothing, its caller apart: no identity asked, a generation the project keeps no more, an id no proposal there holds, an account the project does not know. */
export type ConfirmationRefusal = 'identity_not_found' | 'generation_not_kept' | 'not_proposed' | 'account_not_found';

/** An erasure as its confirmation asks it: its id, minted by the route; her identities -- the one proposed of, the generation and the ids confirmed --, her account, or both. */
export type ErasureConfirmation = {
    readonly projectId: string;
    readonly erasureId: string;
    /** Her account, a subject, whose writings the erasure takes; none for her identities alone. */
    readonly account?: string;
    /** The confirmation's instant, epoch milliseconds. */
    readonly at: number;
    /** The operation it names: the digest of its Idempotency-Key and its request's fingerprint. */
    readonly operation: { readonly keyDigest: string; readonly fingerprint: string };
    /** The identities the masker found unlinked beside her class at the generation and at the current one, candidates too; none at first. */
    readonly unlinked?: readonly string[];
} & ({ readonly identity: string; readonly generation: number; readonly identities: readonly string[] } | { readonly identity: null; readonly account: string });

/** What a confirmation's statement came to: its caller, read again behind their lock; the erasure it wrote, or the one its operation named. */
export type ConfirmationWritten = {
    readonly caller: AdministrationCaller;
    readonly refused: ConfirmationRefusal | null;
    readonly created: string | null;
    /** The erasure its operation names, and its request's fingerprint, none once the erasure ended. */
    readonly named: { readonly erasureId: string; readonly fingerprint: string | null } | null;
    /** Where an id was not proposed and no unlinked ids were given, what the masker reads them from; none where no step's state is kept. */
    readonly unlinked: UnlinkedInputs | null;
};

/**
 * Whether the project knows `account` as a person's: its owner, a holder of its grants or a member of its Spaces, in force or ended; or,
 * where a Space deleted took the only membership, the writer of a row left under her namespace (writerRows.ts).
 */
const accountKnown = (db: Executor, projectId: string, account: string, owners: ChangeOwners): SQL => sql`CASE WHEN EXISTS (SELECT 1 FROM core.projects p WHERE p.project_id = ${projectId} AND p.owner_id = ${account})
        OR EXISTS (SELECT 1 FROM core.project_admins g WHERE g.project_id = ${projectId} AND g.subject = ${account})
        OR EXISTS (SELECT 1 FROM core.cluster_members m WHERE m.project_id = ${projectId} AND m.subject = ${account}) THEN true
    ELSE ${writerLeft(db, writerOf(projectId, { kind: 'subject', id: account }, owners))} IS NOT NULL END`;

/**
 * Confirms `confirmation` for the administrator `proof` names, in one statement: the caller read again behind their lock, each id one its proposal
 * holds at a generation kept and now, the account one the project knows; then the record, by her account alone past her identities' steps, its
 * audit line and its runner's notification; nothing on an operation named already. Not proposed, no unlinked ids given: the masker's inputs.
 */
export async function confirmErasure(db: Executor, proof: SessionProof, confirmation: ErasureConfirmation, owners: ChangeOwners): Promise<ConfirmationWritten> {
    const { projectId, operation, account } = confirmation;
    const current = sql`(SELECT generation FROM current)`;
    const by = confirmation.identity === null ? null
        : { identity: confirmation.identity, generation: sql`${confirmation.generation}::pg_catalog.int8`, ids: [...new Set(confirmation.identities)].sort() };
    const [row] = await erasureRows<WriteCallerRow & { refused: ConfirmationRefusal | null; created: string | null; named: ConfirmationWritten['named']; unlinked: UnlinkedRow }>(db, sql`WITH RECURSIVE
${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
${currentGeneration(projectId)},
${by === null ? sql`` : sql`${candidatesCtes(db, projectId, by.identity, by.generation, current, confirmation.unlinked ?? [])},
kept AS (
    SELECT 1 FROM core.identity_generations g WHERE g.project_id = ${projectId} AND g.generation = ${by.generation}
),`}
refused AS (
    SELECT CASE ${by === null ? sql`` : sql`WHEN NOT EXISTS (SELECT 1 FROM asked) THEN 'identity_not_found'
        WHEN (${by.generation} > 0 AND NOT EXISTS (SELECT 1 FROM kept)) OR (${by.generation} = 0 AND ${current} > 0) THEN 'generation_not_kept'
        WHEN EXISTS (SELECT c.id FROM pg_catalog.unnest(${textList(by.ids)}) AS c(id) EXCEPT SELECT id FROM candidates) THEN 'not_proposed'`}
        ${account === undefined ? sql`` : sql`WHEN NOT ${accountKnown(db, projectId, account, owners)} THEN 'account_not_found'`} END AS code
    FROM admin
),
written AS (
    INSERT INTO core.person_erasures AS e (project_id, erasure_id, generation, identity, identities, account, step, confirmed_by, confirmed_at, idempotency_key_digest,
        request_fingerprint, available_at)
    SELECT ${projectId}, ${confirmation.erasureId}, ${by === null ? current : by.generation}, ${by?.identity ?? null}, ${by === null ? null : JSON.stringify(by.ids)}::pg_catalog.jsonb,
        ${account ?? null}, ${by === null ? PERSON_ERASURE_IDENTITY_STEPS : 0}::pg_catalog.int2, admin.subject, ${instant(confirmation.at)}, ${operation.keyDigest}, ${operation.fingerprint},
        ${instant(confirmation.at)}
    FROM admin, refused WHERE refused.code IS NULL
    ON CONFLICT (project_id, confirmed_by, idempotency_key_digest) DO NOTHING
    RETURNING e.erasure_id, e.confirmed_by
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT ${projectId}, 'subject', w.confirmed_by, 'person_erasure_confirmed', 'person_erasures', 'person_erasures:' || w.erasure_id FROM written w
    RETURNING id
)
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, (SELECT code FROM refused) AS refused, (SELECT erasure_id FROM written) AS created,
    (SELECT pg_catalog.json_build_object('erasureId', e.erasure_id, 'fingerprint', e.request_fingerprint) FROM core.person_erasures e, admin
        WHERE e.project_id = ${projectId} AND e.confirmed_by = admin.subject AND e.idempotency_key_digest = ${operation.keyDigest}) AS named,
    (SELECT pg_catalog.pg_notify(${ERASURES_CHANNEL}, '') IS NULL FROM written) AS notified, (SELECT pg_catalog.count(*) FROM audit) AS audited,
    ${by !== null && confirmation.unlinked === undefined ? sql`CASE WHEN (SELECT code FROM refused) = 'not_proposed' THEN ${unlinkedColumn(projectId, [by.generation, current])} END`
        : sql`NULL::pg_catalog.jsonb`} AS unlinked
FROM caller`);
    return { caller: writeCallerOf(row), refused: row?.refused ?? null, created: row?.created ?? null, named: row?.named ?? null, unlinked: unlinkedOf(row?.unlinked) };
}

/** A state an erasure is in. */
export type ErasureStateName = 'confirmed' | 'erasing' | 'erased';

/** The state the record `e` of an erasure is in, which no column holds: erased once ended, confirmed while no runner took it, erasing between. */
const STATE = sql`CASE WHEN e.finished_at IS NOT NULL THEN 'erased' WHEN e.attempts = 0 THEN 'confirmed' ELSE 'erasing' END`;

/** An erasure's state, as its record says it: the steps it has done, its attempts and last failure, and once ended what it came to. */
export type PersonErasureState = {
    readonly erasureId: string;
    readonly state: ErasureStateName;
    readonly generation: number;
    readonly step: number;
    readonly attempts: number;
    readonly lastFailure: string | null;
    readonly confirmedAt: Date;
    readonly finishedAt: Date | null;
    readonly outcome: Readonly<Record<string, unknown>> | null;
    /** The destinations a release showed her names to, by day, read by her identities' step before it wrote her tags [REDACTED]; none before it. */
    readonly recipients: readonly ErasureRecipient[] | null;
};

/** What a state's read came to: its caller, and the erasure of the project it names, none where it names none. */
export type PersonErasureRead = { readonly caller: AdministrationCaller; readonly erasure: PersonErasureState | null };

type StateJson = Omit<PersonErasureState, 'confirmedAt' | 'finishedAt'> & { readonly confirmedAt: string; readonly finishedAt: string | null };

/** The state of `erasureId` of `projectId` for the caller the session `proof` names, in one statement, read only for an administrator. */
export async function readPersonErasure(db: Executor, proof: SessionProof, projectId: string, erasureId: string): Promise<PersonErasureRead> {
    const [row] = await erasureRows<AdministrationCallerRow & { erasure: StateJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT pg_catalog.json_build_object('erasureId', e.erasure_id, 'state', ${STATE}, 'generation', e.generation, 'step', e.step, 'attempts', e.attempts,
        'lastFailure', e.last_failure, 'confirmedAt', e.confirmed_at, 'finishedAt', e.finished_at, 'outcome', e.outcome, 'recipients', e.recipients)
        FROM core.person_erasures e WHERE e.project_id = ${projectId} AND e.erasure_id = ${erasureId} AND (SELECT administers FROM caller)) AS erasure
FROM caller`);
    const json = row?.erasure ?? null;
    return {
        caller: administrationCallerOf(row),
        erasure: json === null ? null : { ...json, confirmedAt: new Date(json.confirmedAt), finishedAt: json.finishedAt === null ? null : new Date(json.finishedAt) },
    };
}

/** An erasure as the project's administrators list it: nothing of whom it is of. */
export type ListedErasure = Pick<PersonErasureState, 'erasureId' | 'state' | 'confirmedAt' | 'finishedAt'>;

/** A page of the project's erasures: its caller, whether the erasure it starts after is one of the project's, its entries, whether more follow. */
export type ErasuresPage = { readonly caller: AdministrationCaller; readonly known: boolean; readonly entries: readonly ListedErasure[]; readonly more: boolean };

/**
 * The erasures of `projectId` in one of `states`, or in any where it is null, the first confirmed first, `limit` at most after the erasure
 * `after`, for whoever administers it: one statement, its caller read beside, nothing for one who does not. `after` is taken whatever its
 * state, so that a walk of those not finished goes on where one of them has ended since. Asked none that ended, the statement says it of the
 * column, and is read off the index of the unfinished in its order.
 */
export async function listPersonErasures(
    db: Executor, proof: SessionProof, projectId: string, states: readonly ErasureStateName[] | null, after: string | null, limit: number,
): Promise<ErasuresPage> {
    const asked = states === null ? sql`` : sql`AND ${STATE} = ANY(${textList(states)}) ${states.includes('erased') ? sql`` : sql`AND e.finished_at IS NULL`}`;
    const [row] = await erasureRows<AdministrationCallerRow & { known: boolean; page: Array<Pick<StateJson, 'erasureId' | 'state' | 'confirmedAt' | 'finishedAt'>> | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
start AS (SELECT s.confirmed_at, s.erasure_id FROM core.person_erasures s WHERE s.project_id = ${projectId} AND s.erasure_id = ${after}::pg_catalog.text)
SELECT ${CALLER_COLUMNS}, (${after}::pg_catalog.text IS NULL OR EXISTS (SELECT 1 FROM start)) AS "known",
    (SELECT pg_catalog.json_agg(pg_catalog.json_build_object('erasureId', p.erasure_id, 'state', p.state, 'confirmedAt', p.confirmed_at, 'finishedAt', p.finished_at)
        ORDER BY p.confirmed_at, p.erasure_id) FROM (
        SELECT e.erasure_id, ${STATE} AS state, e.confirmed_at, e.finished_at FROM core.person_erasures e, caller c WHERE e.project_id = ${projectId} AND c.administers
            AND (${after}::pg_catalog.text IS NULL OR (e.confirmed_at, e.erasure_id) > (SELECT s.confirmed_at, s.erasure_id FROM start s)) ${asked}
        ORDER BY e.confirmed_at, e.erasure_id LIMIT ${limit + 1}
    ) p) AS "page"
FROM caller`);
    const read = (row?.page ?? []).map(({ erasureId, state, confirmedAt, finishedAt }): ListedErasure => ({
        erasureId, state, confirmedAt: new Date(confirmedAt), finishedAt: finishedAt === null ? null : new Date(finishedAt),
    }));
    return { caller: administrationCallerOf(row), known: row?.known === true, entries: read.slice(0, limit), more: read.length > limit };
}

/** What a confirmation that met another of its operation in flight reads again: its caller, and the erasure the operation names. */
export type ConfirmationRead = { readonly caller: AdministrationCaller; readonly named: ConfirmationWritten['named'] };

/** The erasure the operation of `subject` and `keyDigest` names, with its caller, in one statement: what a confirmation that wrote nothing reads again. */
export async function readErasureOperation(db: Executor, proof: SessionProof, projectId: string, subject: string, keyDigest: string): Promise<ConfirmationRead> {
    const [row] = await erasureRows<AdministrationCallerRow & { named: ConfirmationWritten['named'] }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT pg_catalog.json_build_object('erasureId', e.erasure_id, 'fingerprint', e.request_fingerprint) FROM core.person_erasures e
        WHERE e.project_id = ${projectId} AND e.confirmed_by = ${subject} AND e.idempotency_key_digest = ${keyDigest}) AS named
FROM caller`);
    return { caller: administrationCallerOf(row), named: row?.named ?? null };
}
