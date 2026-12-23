// How the program knows that it wrote whatever an installation holds: every table of the schema's DDL holds a row once it has written, or is
// named here with why it does not. Its lesson reads the DDL's own list on the world it wrote in; an operator reads the same of an
// installation by the query `./tools/installation tables` writes, which gives a line for each table left empty, and none where all is as here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from '../../rehearsal/contracts.ts';

/** Every table of the schema, by the DDL. */
export const TABLES: readonly string[] = Object.freeze([...readFileSync(join(REPO, 'services/core/db/ddl.sql'), 'utf8').matchAll(/^CREATE TABLE "core"\."([a-z0-9_]+)" \(/gm)].map(([, table]) => table!));

/** The tables the program leaves empty, each with why: no public door writes them, or none at a caller's will. */
export const NOT_WRITTEN: Readonly<Record<string, string>> = Object.freeze({
    authentication_barriers: "a person barred, by the operator's command alone (tools/bar-subject), which no public door reaches",
    overtaken_versions: 'a version of a document whose first page was taken in before that of a newer one and admitted after it: two writers at once, in an order no caller can ask for',
});

/** The tables whose rows go by themselves soon after the writing: empty, they say only that a while has passed. */
export const SOON_GONE: Readonly<Record<string, string>> = Object.freeze({
    oauth_authorizations: 'the sign-ins under way, some minutes long, taken by the worker once past them',
});

/**
 * The tables no reading of the program's shows, each with what reads it: a later write, an erasure or the worker, never an answer. What a
 * customer loses with a row of theirs is met only then, so an operator holds them by the query below, before an upgrade and after it.
 */
export const UNSEEN: Readonly<Record<string, string>> = Object.freeze({
    deletion_audits: 'the line of each deletion, which no operation lists: the operator reads it',
    deletion_counters: 'read by a turn of the chat as it writes',
    document_fences: 'read by a page that comes after its document was deleted',
    document_receipts: 'read by the next page of the document',
    received_pages: 'read by the next page of the document',
    memory_ids: "what a write asked again is answered by once its job has left the queue",
    entity_values: "a name's own form, sealed, which an erasure and the identities' step open: a reading in clear shows the forms of its write's dictionary",
    entity_canonicals: 'a name kept past the Space that held it, sealed, which her erasure alone opens',
    erasure_marks: 'read by a write, against an erasure that came meanwhile',
    identity_links: "read by the identities' next step: the classes read are the last one's",
    identity_vetoes: "read by the identities' next step, and by a link asked across one",
    identity_judgments: "the identities' step's own cache, sealed",
    identity_keys: "the identities' step's own index, sealed",
    identity_proposals: "the identities' step's own cache, sealed",
    identity_steps: "the queue of the identities' steps",
    retiring_identities: "the day's queue of the identities no text holds any more",
    upkeep_asks: "the queue of the upkeep",
    logout_clock: 'read as a session is made',
    logout_epochs: 'read as a session is made',
    users: "a person's own row, made at her sign-in",
    oauth_authorizations: 'spent by the sign-in it served',
    oauth_codes: 'spent by the sign-in it served',
    tier3_namespaces: "the stamp of each write's masking, which an operator's query reads (docs/architecture/releases.md)",
    vocabulary_counts: "read as a model's own text is masked",
    vocabulary_units: "read as a model's own text is masked",
});

/**
 * A read-only query of an installation, a line a table: its name, how many rows it holds and a digest of them all, whatever their order, for
 * an operator to compare before an upgrade and after it; and what is wrong where it is empty and should not be, or holds a row and is named
 * above as left empty.
 */
export const tablesQuery = (): string => `SET TIME ZONE 'UTC';\nSELECT * FROM (\n${TABLES.map((table) => `SELECT '${table}', count(*), md5(coalesce(string_agg(md5(t::text), '' ORDER BY md5(t::text)), '')), ${
    SOON_GONE[table] !== undefined ? "''"
        : NOT_WRITTEN[table] === undefined ? "CASE WHEN count(*) = 0 THEN 'EMPTY: the program should have written in it' ELSE '' END" : "CASE WHEN count(*) > 0 THEN 'HOLDS A ROW: the program names it as left empty' ELSE '' END"
} FROM core.${table} t`).join('\nUNION ALL ')}\n) AS tables (name, rows, digest, wrong) ORDER BY name COLLATE "C";`;
