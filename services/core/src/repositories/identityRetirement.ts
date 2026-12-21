// The day's batch of the identities a deletion left with none of the rows it took (stepAsks.ts, batchAdded), its candidates a row each
// (core.retiring_identities), its day on its project's row of the queue, served by the deletions' runner once it
// falls due, a page of MAX_ERASURE_IDENTITIES candidates at a time in their ids' order, the masker's bound on a call: each candidate tested as a
// person's erasure tests her, its handles first, then whether a row of the project still holds it (storeErasure.ts, holdsPerson), a canonical kept
// or a URL's writing; those held let go at the addition the page read alone, one added again meanwhile kept for the next day; those nothing holds
// retired in one erasure of identities a part (identityClasses.ts, eraseIdentities), which moves the mark, decides again under it and takes them out.
// Every statement that writes a candidate takes the project's row first, and the day is decided after a statement of its transaction took that
// row, so that a candidate added meanwhile is never left with no day. No lock is held across the tests.

import { sql, type SQL } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { tier12Tag } from '../../../../packages/gbtag/src/index.ts';
import { MAX_ERASURE_IDENTITIES, type WireWrap } from '../../../../packages/masker-wire/src/index.ts';
import type { MaskerChannel } from '../masker/channel.ts';
import { instant } from './administration.ts';
import { readHandleMaterial } from './erasureMaterial.ts';
import { eraseIdentities } from './identityClasses.ts';
import type { CarriedWrap } from './sealedIngestFacts.ts';
import { RETIREMENT_PERIOD_MS } from './stepAsks.ts';
import { holdsPerson, type PersonErasure } from './storeErasure.ts';
import { textList } from './registryWrite.ts';
import { upkeepAsk } from './upkeep.ts';

/** A project's batch as the runner takes it: the project, and its failures in a row. */
export type RetirementOwed = { readonly projectId: string; readonly attempts: number };

/** What a batch did: the identities it retired, and those a row of the project still holds, kept. */
export type RetirementServed = { readonly retired: number; readonly held: number };

/** The masker's calls a batch makes: the candidates' handles, and the erasure of those nothing holds. */
export type RetirementMasker = Pick<MaskerChannel, 'erasureHandles' | 'identityClasses' | 'identityStage' | 'identityArchives'>;

/** A candidate as a page reads it: its id, and the addition that added it last, as text. */
type Candidate = { readonly id: string; readonly addition: string };

/** The next project of id past `after` whose batch is due at `at` and not put off, one statement by its index: none where none is. */
export async function owedRetirement(db: Executor, after: string, at: Date): Promise<RetirementOwed | null> {
    const [row] = await db.execute<RetirementOwed>(sql`SELECT s.project_id AS "projectId", s.retire_attempts AS attempts
FROM core.identity_steps s
WHERE s.retire_due_at IS NOT NULL AND s.retire_due_at <= ${instant(at.getTime())} AND (s.retire_available_at IS NULL OR s.retire_available_at <= ${instant(at.getTime())})
    AND s.project_id > ${after} ORDER BY s.project_id LIMIT 1`);
    return row ?? null;
}

/** The project's candidates past `after` in their ids' order, a part's and one more, which says whether the part is the batch's last: one statement by its key. */
const pageOf = (db: Executor, projectId: string, after: string): Promise<Candidate[]> => db.execute<Candidate>(sql`SELECT r.identity_id AS id, r.addition::pg_catalog.text AS addition
FROM core.retiring_identities r WHERE r.project_id = ${projectId} AND r.identity_id > ${after} ORDER BY r.identity_id LIMIT ${MAX_ERASURE_IDENTITIES + 1}`);

/**
 * The candidates `going` let go of the project's batch, each at the addition a page read alone, as CTEs `step` and `let`: the project's row
 * first, its failures cleared where the part is `served`, then the candidates by its RETURNING, each read again on its newest version, so that
 * one a deletion added again meanwhile is kept.
 */
const letGo = (projectId: string, going: readonly Candidate[], served: boolean): SQL => sql`WITH step AS (
    UPDATE core.identity_steps s SET retire_attempts = CASE WHEN ${served}::pg_catalog.bool THEN 0 ELSE s.retire_attempts END,
        retire_available_at = CASE WHEN ${served}::pg_catalog.bool THEN NULL ELSE s.retire_available_at END
    WHERE s.project_id = ${projectId}
    RETURNING s.project_id
),
let AS (
    DELETE FROM core.retiring_identities r USING step p
    WHERE r.project_id = p.project_id AND (r.identity_id, r.addition) IN (SELECT * FROM ROWS FROM (pg_catalog.unnest(${sql.param(going.map((c) => c.id))}::pg_catalog.text[]),
        pg_catalog.unnest(${sql.param(going.map((c) => c.addition))}::pg_catalog.int8[])))
    RETURNING 1
)
SELECT (SELECT pg_catalog.count(*) FROM let)::pg_catalog.int4 AS "let"`;

/**
 * A part served, its failures cleared; at the `last`, the batch's day, in a statement after one of its transaction took the project's row, so that
 * it reads every candidate a deletion added before and none is added after it unread: a period after `at` where any is left, none where none is, the
 * first read by the key alone, as a batch emptied finds none.
 */
const dayDecided = (projectId: string, at: Date, last: boolean): SQL => sql`UPDATE core.identity_steps s SET retire_attempts = 0, retire_available_at = NULL,
    retire_due_at = CASE WHEN NOT ${last}::pg_catalog.bool THEN s.retire_due_at
        WHEN (SELECT r.identity_id FROM core.retiring_identities r WHERE r.project_id = s.project_id ORDER BY r.identity_id LIMIT 1) IS NOT NULL
        THEN ${instant(at.getTime() + RETIREMENT_PERIOD_MS)} END
WHERE s.project_id = ${projectId}`;

/**
 * What a batch's erasure of identities writes, the upkeep's roots: her identities, whose delete takes their values and canonicals by the keys'
 * cascades, their classes, names, operations, archives and generations, the lines of the releases and the audit that named them, the requests,
 * the mark it moves, and the project's row it asks a step of, whose reach holds the candidates it takes (identityClasses.ts, eraseIdentities).
 */
const RETIRED_ROOTS = ['entity_identity', 'identity_roots', 'identity_names', 'identity_operations', 'identity_keys', 'identity_judgments', 'identity_proposals',
    'identity_generations', 'release_audits', 'audit_logs', 'person_requests', 'identity_steps', 'erasure_marks'];

/** A batch that failed put off on its project's row until `until`, its failures in a row counted. */
export async function putOffRetirement(db: Executor, projectId: string, until: Date): Promise<void> {
    await db.execute(sql`UPDATE core.identity_steps SET retire_attempts = retire_attempts + 1, retire_available_at = ${instant(until.getTime())} WHERE project_id = ${projectId}`);
}

const wire = (w: CarriedWrap): WireWrap => ({ purpose: w.purpose as WireWrap['purpose'], space: w.space, counter: w.counter, kid: w.kid, blob: w.blob });

/** A candidate's id, as its handles' tag holds it. */
const idOf = (handle: PersonErasure): string => handle.tags[0]!.slice(handle.tags[0]!.lastIndexOf('_') + 1, -1);

/** Whether each of `handles` a row of the project holds, read in `tx` (storeErasure.ts, holdsPerson). */
async function heldOf(tx: Transaction, handles: readonly PersonErasure[]): Promise<boolean[]> {
    const holding: boolean[] = [];
    for (const handle of handles) holding.push(await holdsPerson(tx, handle));
    return holding;
}

/**
 * Those of `ids` a row past the stores' holds, in one statement: a name whose canonical a purge kept, sealed, for a text that holds a key of it or an
 * administrator's (erasureMaterial.ts, checkKept), and an identity a writing in a page's URL stands for (core.url_writings).
 */
async function heldElsewhere(tx: Executor, projectId: string, ids: readonly string[]): Promise<Set<string>> {
    const rows = await tx.execute<{ id: string }>(sql`SELECT i.id FROM pg_catalog.unnest(${textList(ids)}) AS i(id)
WHERE EXISTS (SELECT 1 FROM core.entity_canonicals k WHERE k.project_id = ${projectId} AND k.entity_id = i.id AND k.sealed IS NOT NULL)
    OR EXISTS (SELECT 1 FROM core.url_writings w WHERE w.project_id = ${projectId} AND w.stands_for = i.id)`);
    return new Set(rows.map((row) => row.id));
}

/**
 * A part of a batch served, `last` its last: each candidate's handles, a name's from its value or kept canonical, a keyless name's its tag; each
 * tested; the held and the others let go at the additions read, those no row holds retired in one erasure of identities, whose last statement
 * decides the batch's day at its last part; a part that retires none decides it after its letting go, in one transaction.
 */
async function servePart(db: Database, masker: RetirementMasker, projectId: string, part: readonly Candidate[], at: Date, last: boolean,
    signal: AbortSignal): Promise<RetirementServed> {
    const material = await readHandleMaterial(db, projectId, part.map((c) => c.id));
    // A name its value no Space keeps any more nor its canonical: no key of it can be made, so no row can be shown free of it; it stays.
    const testable = material.identities.filter((i) => !i.name || i.sealed !== null || i.keyless);
    const answered = testable.some((i) => i.sealed !== null)
        ? await masker.erasureHandles({ workspace: projectId, roots: material.roots.map(wire), identities: testable.flatMap((i) => i.sealed ?? []) }, signal)
        : { identities: [] };
    const keys = new Map(answered.identities.map((i) => [i.id, i]));
    const handles = testable.map((i): PersonErasure => ({
        projectId, tags: [tier12Tag(i.type as Parameters<typeof tier12Tag>[0], i.id)], erasureKeys: keys.get(i.id)?.erasureKeys ?? [], pieceKeys: keys.get(i.id)?.pieceKeys ?? [],
    }));
    const tested = handles.length === 0 ? null : await db.transaction(async (tx: Transaction) => ({
        held: await heldOf(tx, handles), elsewhere: await heldElsewhere(tx, projectId, handles.map(idOf)),
    }));
    const nowhere = handles.filter((handle, n) => tested?.held[n] !== true && tested?.elsewhere.has(idOf(handle)) !== true);
    const ids = nowhere.map(idOf);
    // The held, an id the registry holds no more and a name no key of which can be made, let go at the additions read.
    const going = part.filter((c) => !ids.includes(c.id));
    const held = handles.length - nowhere.length;
    if (ids.length === 0) {
        await db.transaction(async (tx: Transaction) => {
            await tx.execute(letGo(projectId, going, true));
            await tx.execute(dayDecided(projectId, at, last));
        });
        return { retired: 0, held };
    }
    if (going.length > 0) await db.execute(letGo(projectId, going, false));
    const erasure: PersonErasure = {
        projectId, tags: nowhere.flatMap((h) => h.tags), erasureKeys: [...new Set(nowhere.flatMap((h) => h.erasureKeys))], pieceKeys: [...new Set(nowhere.flatMap((h) => h.pieceKeys))],
    };
    const upkeep = upkeepAsk({ roots: RETIRED_ROOTS, spaces: [] });
    // Its ids taken out of the batch by its step's ask (stepAsks.ts, askedStep's `erased`), whose statement takes the project's row before this one.
    await eraseIdentities(db, masker, erasure, ids, { passages: [], writes: [] }, {
        holds: async (tx) => (await heldElsewhere(tx, projectId, ids)).size > 0,
        keep: async (tx) => {
            await tx.execute(sql`WITH step AS (${dayDecided(projectId, at, last)} RETURNING 1),
${upkeep.cte}
SELECT (SELECT pg_catalog.count(*) FROM step)::pg_catalog.int4 AS "step", (SELECT pg_catalog.count(*) FROM upkeep_asked)::pg_catalog.int4 AS "asked", ${upkeep.told} AS "told"`);
        },
    }, signal);
    return { retired: ids.length, held };
}

/**
 * A project's batch served a page at a time, MAX_ERASURE_IDENTITIES candidates a part, in their ids' order, the masker's bound on a call
 * (servePart), each page read past the last part's last id: what it retired and what a row holds, `retired` called once a part that retired any
 * committed. A part that fails ends the batch, those of the parts before let go, the rest due as they were.
 */
export async function retireBatch(db: Database, masker: RetirementMasker, owed: RetirementOwed, at: Date, signal: AbortSignal,
    retired: () => void = () => undefined): Promise<RetirementServed> {
    let served: RetirementServed = { retired: 0, held: 0 };
    for (let after = '', last = false; !last;) {
        const page = await pageOf(db, owed.projectId, after);
        last = page.length <= MAX_ERASURE_IDENTITIES;
        const part = page.slice(0, MAX_ERASURE_IDENTITIES);
        const done = await servePart(db, masker, owed.projectId, part, at, last, signal);
        if (done.retired > 0) retired();
        served = { retired: served.retired + done.retired, held: served.held + done.held };
        after = part.at(-1)?.id ?? after;
    }
    return served;
}
