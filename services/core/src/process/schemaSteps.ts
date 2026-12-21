// The schema's steps: each brings a database whose mark is `from` -- the digest of a schema's DDL and grants (schema.ts, markOf) -- to the
// schema whose mark is `to`, its data kept, in one transaction with that mark; `at`, a commit of main whose tree delivers the schema of
// `from`. Every change of services/core/db/ddl.sql or grants.sql writes its step here, after the last, its SQL naming the schema of all it
// makes, so that the chain leads from the first mark to the tree's (schema.test.ts holds it, and each step to the schema it ends at).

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
]);
