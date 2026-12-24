// How the program knows that it wrote whatever an installation holds: every table of the schema's DDL holds a row once it has written, or is
// named here with why it does not. Its lesson reads the DDL's own list on the world it wrote in; an operator reads the same of an
// installation by the query `./tools/installation tables` writes, a line for each table, which says at its end where one is not as here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from '../../rehearsal/contracts.ts';

/** Every table of this tree's schema, by the DDL. */
export const TABLES: readonly string[] = Object.freeze([...readFileSync(join(REPO, 'services/core/db/ddl.sql'), 'utf8').matchAll(/^CREATE TABLE "core"\."([a-z0-9_]+)" \(/gm)].map(([, table]) => table!));

/** The tables the program leaves empty, each with why: no public door writes them, or none at a caller's will. */
export const NOT_WRITTEN: Readonly<Record<string, string>> = Object.freeze({
    account_port: "how far the worker has read what an operator's account service tells, where the installation answers to one: the program's answers to none",
    authentication_barriers: "a person barred, by the operator's command alone (tools/bar-subject), which no public door reaches",
    overtaken_versions: 'a version of a document whose first page was taken in before that of a newer one and admitted after it: two writers at once, in an order no caller can ask for',
});

/** The tables whose rows go by themselves soon after the writing: empty, they say only that a while has passed. */
export const SOON_GONE: Readonly<Record<string, string>> = Object.freeze({
    oauth_authorizations: 'the sign-ins under way, some minutes long, taken by the worker once past them',
});

/**
 * The tables no reading of the program's shows, each with what reads it: a later write, an erasure or the worker, or an answer that these
 * texts leave without it. What a customer loses with a row of theirs is met only then, so an operator holds them by the query below, before
 * an upgrade and after it.
 */
export const UNSEEN: Readonly<Record<string, string>> = Object.freeze({
    deletion_audits: 'the line of each deletion, which no operation lists: the operator reads it',
    deletion_counters: 'read by a turn of the chat as it writes',
    document_fences: 'read by a page that comes after its document was deleted',
    document_receipts: 'read by the next page of the document',
    received_pages: 'read by the next page of the document',
    memory_ids: "read by the next write under a memory's id, which it may refuse",
    entity_values: "a name's own form, sealed, which an erasure and the identities' step open: a reading in clear shows the forms of its write's dictionary",
    entity_canonicals: "a name kept past the Space that held it, sealed, which her erasure opens, and the deletions' own look at the names kept",
    erasure_marks: 'read by a write, against an erasure that came meanwhile',
    identity_vetoes: "read by the identities' next step, by a link asked across one, and by the list of the pairs the judge is unsure of, where it has any",
    identity_judgments: "the identities' step's own cache, sealed",
    identity_keys: "the identities' step's own index, sealed",
    identity_proposals: "the identities' step's own cache, sealed",
    identity_steps: "the queue of the identities' steps",
    retiring_identities: "the day's queue of the identities no text holds any more",
    upkeep_asks: "the queue of the upkeep",
    logout_clock: 'read as a session is made',
    logout_epochs: 'read as a session is made',
    users: "a person's own row, made as she makes a project or is given a part in one",
    oauth_authorizations: 'spent by the sign-in it served',
    oauth_codes: 'spent by the sign-in it served',
    tier3_namespaces: "the stamp of each write's masking, which an operator's query reads (docs/architecture/releases.md)",
    vocabulary_counts: "read as a question is masked, once by each process of the core, which keeps it in its memory from then on",
    vocabulary_units: "read as a model's own text is masked",
});

/** What is under way in an installation, each by what counts it: before a stop, what the stop leaves half done; none, and all of it has ended. */
const UNDER_WAY: Readonly<Record<string, string>> = Object.freeze({
    jobs: 'SELECT 1 FROM core.ingest_jobs WHERE finished_at IS NULL',
    deletions: ['projects', 'clusters', 'end_users'].map((table) => `SELECT 1 FROM core.${table} WHERE deleted_at IS NOT NULL`).join(' UNION ALL '),
    erasures: 'SELECT 1 FROM core.person_erasures WHERE finished_at IS NULL',
    "identities' steps": 'SELECT 1 FROM core.identity_steps WHERE requested > served',
});

const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;

/**
 * A query of an installation, which makes nothing but a function of its own session's: a line for each table its database holds, whichever
 * release made it: its name, how many rows it holds and a digest of them all, whatever their order, for an operator to compare before an
 * upgrade and after it; and what is wrong where it is empty and should not be, or holds a row and is named above as left empty. Then a line
 * for each thing that may be under way, and how many. All is read at one instant, the query's own, which a function that is STABLE keeps to:
 * two rows that one transaction writes are in no two lines one without the other.
 */
export const tablesQuery = (): string => `SET TIME ZONE 'UTC';
CREATE OR REPLACE FUNCTION pg_temp.held() RETURNS TABLE (name text, rows bigint, digest text) LANGUAGE plpgsql STABLE AS $$
BEGIN
    FOR name IN SELECT c.relname FROM pg_catalog.pg_class c WHERE c.relnamespace = 'core'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition LOOP
        EXECUTE format('SELECT count(*), md5(coalesce(string_agg(md5(t::text), '''' ORDER BY md5(t::text)), '''')) FROM core.%I t', name) INTO rows, digest;
        RETURN NEXT;
    END LOOP;
END $$;
WITH named (name, how) AS (VALUES ${[...Object.keys(NOT_WRITTEN).map((name) => [name, 'left empty']), ...Object.keys(SOON_GONE).map((name) => [name, 'soon gone'])].map((row) => `(${row.map((text) => quoted(text!)).join(', ')})`).join(', ')})
SELECT * FROM (
    SELECT t.name, t.rows, t.digest, CASE WHEN t.rows = 0 AND n.how IS NULL THEN 'EMPTY: the program should have written in it'
        WHEN t.rows > 0 AND n.how = 'left empty' THEN 'HOLDS A ROW: the program names it as left empty' ELSE '' END AS wrong
    FROM pg_temp.held() t LEFT JOIN named n USING (name)
    ${Object.entries(UNDER_WAY).map(([what, rows]) => `UNION ALL SELECT ${quoted(`under way: ${what}`)}, (SELECT count(*) FROM (${rows}) w), '', ''`).join('\n    ')}
) answered ORDER BY name LIKE 'under way:%', name COLLATE "C";`;
