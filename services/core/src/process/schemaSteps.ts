// The schema's steps: each brings a database whose mark is `from` -- the digest of a schema's DDL and grants (schema.ts, markOf) -- to the
// schema whose mark is `to`, its data kept, in one transaction with that mark; `at`, a commit of main whose tree delivers the schema of
// `from`. Every change of services/core/db/ddl.sql or grants.sql writes its step here, after the last, its SQL naming the schema of all it
// makes, so that the chain leads from the first mark to the tree's (schema.test.ts holds it, and each step to the schema it ends at).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The schema's SQL, as the tree delivers it. */
const SQL = join(import.meta.dirname, '..', '..', 'db');

/**
 * A function's statement as services/core/db holds it, for the step that changes it: its text once, as the DDL copies it, for as long as
 * the function stays so. Once a release holds a step, its SQL stays as it was: before the function is changed again, the step is given the
 * text it had, in the place of this call (docs/architecture/data.md, "A change of the schema").
 */
const functionOf = (file: string): string => readFileSync(join(SQL, file), 'utf8');

/** An index's statement as the DDL holds it, for the step that makes it, on the same terms: its text once, for as long as the index stays so. */
function indexOf(name: string): string {
    const made = readFileSync(join(SQL, 'ddl.sql'), 'utf8').split('\n').find((line) => line.startsWith(`CREATE INDEX "${name}" ON `));
    if (made === undefined) throw new Error(`ddl.sql makes no index ${name}: the step that makes it is given the text it had`);
    return made;
}

/** One step of the schema's: from one mark to the next, the SQL that makes the difference. */
export type SchemaStep = { readonly from: string; readonly to: string; readonly at: string; readonly sql: string };

export const SCHEMA_STEPS: readonly SchemaStep[] = Object.freeze([
    {
        // The JIT off on the database, as the client turns it off on its connections: a pooler in front may not carry its setting.
        from: 'genesysbrain schema ae0985780017b2f46cb869b216d49febdfc24d23e04622ade77a094ab2d8ec83',
        to: 'genesysbrain schema f9102d4c2252e55f7cec292e37b15ae9455d5cc6d0af6bbe3a8f1d579079674c',
        at: '76709b04d1bcc197a23819a00a08054d64298552',
        sql: "DO $step$ BEGIN EXECUTE format('ALTER DATABASE %I SET jit = off', pg_catalog.current_database()); END $step$;",
    },
    {
        // An answer's sources take the catalog's versions it rests on: their column, its list's form and its index, and the sources' rule over it; and a
        // conversation's generation, which every retirement of an answer of its thread moves.
        from: 'genesysbrain schema f9102d4c2252e55f7cec292e37b15ae9455d5cc6d0af6bbe3a8f1d579079674c',
        to: 'genesysbrain schema c452aaa8f7fcff0ca594b7e798b2ae6eca1c257901b2c6cda6938f507b1300f1',
        at: '787211d4dd476e2286fe67d1510e50a8cd52a9d1',
        sql: `ALTER TABLE "core"."conversation_messages" ADD COLUMN "source_types" text[] NOT NULL DEFAULT ('{}'::text[]),
    DROP CONSTRAINT "conversation_messages_sources_chk",
    ADD CONSTRAINT "conversation_messages_sources_chk" CHECK ((role = 'answer' OR (pg_catalog.cardinality(source_writes) = 0 AND pg_catalog.cardinality(source_versions) = 0
        AND pg_catalog.cardinality(source_facts) = 0 AND pg_catalog.cardinality(source_types) = 0)) AND (CASE WHEN pg_catalog.cardinality(source_writes) = 0 THEN true ELSE core.all_distinct(source_writes) AND core.all_match(source_writes, '^[0-9a-f]+$', '[16,16]'::int4range) END)
        AND (CASE WHEN pg_catalog.cardinality(source_versions) = 0 THEN true ELSE core.all_distinct(source_versions) AND core.all_match(source_versions, '^doc_[a-f0-9]{32}:[1-9][0-9]*$', '[38,47]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(source_facts) = 0 THEN true ELSE core.all_distinct(source_facts) AND core.all_match(source_facts, '^[89a-f][0-9a-f]+$', '[32,32]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(source_types) = 0 THEN true ELSE core.all_distinct(source_types) AND core.all_match(source_types, '^typ_[a-f0-9]{24}:[1-9][0-9]*$', '[30,39]'::int4range) END)),
    ADD CONSTRAINT "conversation_messages_source_types_list_ck" CHECK (pg_catalog.cardinality("source_types") = 0 OR (pg_catalog.array_ndims("source_types") = 1 AND pg_catalog.array_lower("source_types", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "source_types") = 0));
CREATE INDEX "conversation_messages_source_types_idx" ON "core"."conversation_messages" USING gin ("source_types") WHERE pg_catalog.cardinality("source_types") > 0;
ALTER TABLE "core"."conversations" ADD COLUMN "generation" bigint NOT NULL DEFAULT 0;`,
    },
    {
        // The DDL's and the grants' comments alone, which no catalog holds: the mark moves, nothing else.
        from: 'genesysbrain schema c452aaa8f7fcff0ca594b7e798b2ae6eca1c257901b2c6cda6938f507b1300f1',
        to: 'genesysbrain schema d24c5b7a9e1ef6bc7b82a3d65a62d251d2c981e29daeebdd70f3f506410404f2',
        at: '09e15d59cfd91a3d8cc6a8da5289541a77c224d3',
        sql: '',
    },
    {
        // What holds of a unit whose statements take each other's place in a ring; a Space's column that nothing read; and pg_textsearch beside
        // pgvector: its release that corrects the words' search has a composite type, which Postgres makes in pg_catalog under
        // allow_system_table_mods alone, and the extension does not move. So it is made anew there, and with it every Space's index of words,
        // whose scores the release before may have left wrong: after a merge that followed a rebuild, or after a VACUUM of a large one that a
        // crash cut short. A rebuild's leftovers go. The indexes are built in the step's transaction, some six seconds every 100,000 passages,
        // and it holds four locks a Space. One process builds them: past some 100,000 passages of a Space the extension would ask the server for
        // others, and fail, at every start, where it has none to give.
        from: 'genesysbrain schema d24c5b7a9e1ef6bc7b82a3d65a62d251d2c981e29daeebdd70f3f506410404f2',
        to: 'genesysbrain schema 11a655cf234ed0b288c40e4dab45fad99f1677bba6a3b376eb587ba105096ed4',
        at: 'e9eaf2365363ef25b2e84d63629222bbb29be53c',
        sql: `${functionOf('unit_front.sql')}
ALTER TABLE "core"."clusters" DROP COLUMN "access_rekey";
SET LOCAL max_parallel_maintenance_workers = 0;
DO $step$
DECLARE
    library constant text := pg_catalog.current_setting('pg_textsearch.library_version', true);
    leaves text[];
    held record;
    leaf text;
BEGIN
    IF (pg_catalog.regexp_match(library, '^([0-9]+)[.]([0-9]+)'))::integer[] < ARRAY[1, 7] THEN
        RAISE EXCEPTION 'the server runs pg_textsearch %, where this schema needs 1.7.0 or later: install the version tools/db/textsearch.sh pins, restart the server, then start again; nothing is changed', library;
    END IF;
    -- Each Space's partition, by its name, whether its index is there or not. Dropped are the index of that name and what a rebuild cut short
    -- left, which is invalid: anything else that depends on the extension is somebody's own, and refuses the drop below.
    SELECT pg_catalog.array_agg(c.relname::pg_catalog.text ORDER BY c.relname) INTO leaves FROM pg_catalog.pg_class c
        WHERE c.relnamespace = 'core'::pg_catalog.regnamespace AND c.relkind = 'r' AND c.relname ~ '^passage_lexicon_[0-9a-f]{32}$';
    FOR held IN SELECT c.relname FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
            JOIN pg_catalog.pg_am a ON a.oid = c.relam
        WHERE a.amname = 'bm25' AND t.relnamespace = 'core'::pg_catalog.regnamespace AND t.relname = ANY (leaves) AND (c.relname = t.relname || '_bm25' OR NOT i.indisvalid) ORDER BY c.relname LOOP
        EXECUTE pg_catalog.format('DROP INDEX core.%I', held.relname);
    END LOOP;
    DROP EXTENSION IF EXISTS pg_textsearch;
    CREATE EXTENSION pg_textsearch SCHEMA extensions;
    FOREACH leaf IN ARRAY coalesce(leaves, '{}') LOOP
        EXECUTE pg_catalog.format('CREATE INDEX %I ON core.%I USING bm25 (lexicon) WITH (text_config = %L)', leaf || '_bm25', leaf, 'english');
    END LOOP;
END
$step$;`,
    },
    {
        // The documents whose records are short of their text, by Space, which every set of records is told short by: their index, no row changed. It reads
        // the documents once, in less than a tenth of a second for 200,000, and a write of one waits for it meanwhile, never a read.
        from: 'genesysbrain schema 11a655cf234ed0b288c40e4dab45fad99f1677bba6a3b376eb587ba105096ed4',
        to: 'genesysbrain schema 88b66fecaeb7838c5851605650fa801aff95c9a06b6e3409c5e2202e96489724',
        at: 'ba63899f4e7228ddf2d028ae22d4f4c393be346d',
        sql: indexOf('documents_not_read_whole_idx'),
    },
    {
        // What the upkeep of the indexes that keep whoever a deletion took needs: the function that drops what a rebuild cut short left beside one, and in its queue
        // the rows of an index to rebuild and of a round, which a release before this one leaves as they are. And an app's end user's id is sampled by no ANALYZE: a
        // column declared of its own type again loses the sample it had, which a table left with no row would keep. Her table is read once meanwhile, its
        // index kept as it is, and whoever reads or writes it waits; it is locked before the queue, as a deletion locks the two.
        from: 'genesysbrain schema 88b66fecaeb7838c5851605650fa801aff95c9a06b6e3409c5e2202e96489724',
        to: 'genesysbrain schema 525f8df1c7dca47029e3ea94e73cfc2ee49581b473abd722ed13c12a6df91be7',
        at: 'c8099bb33bd2207ae8d03a40fd9f7421906b223e',
        sql: `ALTER TABLE "core"."end_users" ALTER COLUMN "end_user_id" TYPE text, ALTER COLUMN "end_user_id" SET STATISTICS 0;
ALTER TABLE "core"."upkeep_asks" DROP CONSTRAINT "upkeep_asks_kind_enum", DROP CONSTRAINT "upkeep_asks_target_chk",
    ADD CONSTRAINT "upkeep_asks_kind_enum" CHECK (kind IN ('root','table','space','index','round')),
    ADD CONSTRAINT "upkeep_asks_target_chk" CHECK ((kind <> 'space' AND target ~ '^[a-z][a-z0-9_]{0,62}$') OR (kind = 'space' AND target ~ '^[a-f0-9]{32}$')),
    ADD CONSTRAINT "upkeep_asks_round_chk" CHECK (kind NOT IN ('index', 'round') OR served = asked);
DROP INDEX "core"."upkeep_asks_due_idx";
${indexOf('upkeep_asks_due_idx')}
${functionOf('index_leftover.sql')}`,
    },
    {
        // Whether typed writes alone fill a type, false of every type there is, which texts fill too; and the audit's two acts of its change. No row is written. The
        // audit's check is read again over every line of the log, which no administrator's change and no answer in clear writes meanwhile: first, and alone, in
        // some tenths of a second for a million lines. The types are then held for as long as their own few rows take.
        from: 'genesysbrain schema 525f8df1c7dca47029e3ea94e73cfc2ee49581b473abd722ed13c12a6df91be7',
        to: 'genesysbrain schema 53078e73b9454aa35e145f1b4b7661ac234271e77fe1688b6f648a5a75ba2b1e',
        at: '9234220cc36fad29188974a9cd278a4d36d9d28f',
        sql: `ALTER TABLE "core"."audit_logs" DROP CONSTRAINT "audit_logs_action_chk",
    ADD CONSTRAINT "audit_logs_action_chk" CHECK (action IN ('app_created','app_updated','host_approval_changed','app_deleted','api_key_issued','api_key_rotated','api_key_adopted','api_key_revoked','api_keys_revoked_held_by','project_updated','exit_switch_changed','release_switch_changed','administrator_added','administrator_removed','member_added','member_removed','identities_linked','identities_vetoed','identities_unmerged','identities_unmerge_removed','person_erasure_confirmed','person_request_closed','closing_grant_created','closing_grant_deleted','type_declared','type_open','type_closed','type_open_to_texts','type_closed_to_texts','masking_profile_changed','served_in_clear'));
ALTER TABLE "core"."record_types" ADD COLUMN "typed_writes_only" boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT "record_types_typed_writes_only_chk" CHECK (NOT typed_writes_only OR origin <> 'standard');`,
    },
]);
