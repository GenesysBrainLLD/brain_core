# The data

This page covers the data: the Postgres schema the core owns, its SQL sources, how a change of it becomes a step, and the checks that
hold it; then the code that reads and writes it -- the repositories and the database client, the ingest's stages, types, records and
versions, and the locks that keep writers, deletions and erasures in one order. [The request's path](request-path.md) takes a request
before and after its statements, the client's bounds and the driver's workarounds among it. [Building and checking](building-and-checking.md)
takes the gates in general, the generated files and the local cluster. [The formats](formats.md) takes the bytes of what the tables keep
opaque, and [the repository's map](repository.md) what each folder may import.

## Where the schema is declared

The schema's source is the Drizzle modules of `services/core/src/schema/`, read through one entry point, `index.ts`: a table it does
not export is not in the DDL. The core is the one service that owns a schema, `core` (`SCHEMA_OWNERS`).

`./tools/emit-ddl` writes five files from them. None is edited by hand: change the source, run the tool, commit what it writes.

| File | What it is |
| --- | --- |
| `services/core/db/ddl.sql` | the schema, made on an empty database |
| `services/core/db/grants.sql` | its two roles and their privileges |
| `services/core/db/type_contract_ok.sql` | the rule of a type's contract (`services/core/src/catalog/contractRule.ts`) as the function `record_types_contract_chk` calls |
| `services/core/src/catalog/contractFault.ts` | the same rule as the validator the schema step holds a proposed type to |
| `tools/db/type-contract-vectors.sql` | the rule's vectors (`services/core/src/catalog/contract-vectors.json`) as the rows gate 13 calls the function on |

`services/core/src/schema/emit.ts` renders and is pure; `tools/ddl/emit.ts` reads the inputs and writes, and `tools/ddl/contract.ts`
renders the contract's three files. The same tree gives the same bytes. Gate 15 (`./tools/check-ddl`, `tools/ddl/check.ts`) compares each
committed file with the emission, byte for byte, and names the first line that differs, as committed and as emitted (`firstDifference`).

Three inputs of the DDL are not tables, because Drizzle cannot declare them:
- `services/core/db/deferred-foreign-keys.json`, the foreign keys checked at COMMIT: keys two tables hold of each other, keys that name a
  version, keys between two tables one cascade takes;
- `services/core/db/deferred-triggers.json`, the constraint triggers, each checking a row at COMMIT against another table's row by a
  function of the schema;
- `FUNCTIONS` in `tools/ddl/emit.ts`, the SQL functions of `services/core/db/`, in the order the DDL creates them.

Each entry of the two JSON files carries a one-line note, which the DDL writes as a comment above it; `deferredFaults` and `triggerFaults`
in `emit.ts` refuse an entry the DDL could not write.

The schema imports nothing from outside its directory but Drizzle's two entry points (`PACKAGES`) and masker-wire's two data modules,
`packages/masker-wire/src/profile.ts` and `packages/masker-wire/src/wordKeys.ts` (`DATA_MODULES` in `tools/ddl/escapes.ts`). Gate 15 refuses
any other import, and any import it cannot follow: a symbolic link, a CommonJS module, the runtime's own loader, a specifier written as
an expression. So a constant another package owns -- the kernel's key operations, the surface's key id, gbtag's types -- is written again
in the schema, and a suite holds each copy equal ([Columns](#columns)).

To the code index, a `.table("name", …)` or `pgTable("name", …)` call with a literal name declares a table of the schema, in any module of
the repository, a suite's or a tool's included (`defineRows` in `tools/indexer/tables.ts`). Gate 15 holds the tables the index declares
to the tables the DDL creates, both ways (`declarationGaps`), so a module whose tables `index.ts` leaves out is refused, and so is an index
not generated again with `./tools/codemap-generate`. The index's invariants (`tools/indexer/usage.ts`) refuse a table declared by two
modules (`every-table-defined-once`), a table declared by any service but the core (`one-schema-owner`), and a masker module that touches a
table (`masker-owns-no-table`). A suite or a tool that needs tables of its own builds them at run time, in a schema it is given
(`tools/db/oracle-cases.ts`), or writes their module's text to a scratch directory and imports it from there (`tools/ddl/fixture.ts`).

## What the DDL holds, in order

`emitDdl` writes `ddl.sql` in this order:
1. `SET standard_conforming_strings = on`, and the DDL's own path, `pg_catalog, pg_temp` (`OWN_PATH`);
2. a refusal of a database that is not UTF8;
3. pgvector and pg_textsearch in the schema `extensions`, each made where it is absent; where either is in another schema, or the server
   runs a pg_textsearch older than 1.7, the DDL stops, says what to do and moves nothing. pg_textsearch needs `shared_preload_libraries`;
4. the schema `core`;
5. three settings on the database, for every session that sets none: `hnsw.iterative_scan = relaxed_order`,
   `search_path = pg_catalog, extensions, pg_temp` (`SEARCH_PATH`) and `jit = off`, by a DO block over `format()` and `current_database()`,
   because `ALTER DATABASE` takes a name;
6. the functions, copied byte for byte from their files, never through a JavaScript string;
7. the sequences, all of one form (`SEQUENCE_FORM`: bigint, from 1 by 1 up to `Number.MAX_SAFE_INTEGER`, `CACHE 1`, `NO CYCLE`);
8. the tables, sorted, each with its primary key `<table>_pk` and its CHECKs, and `PARTITION BY` where `PARTITIONED_BY`
   (`services/core/src/schema/core-hierarchy.ts`) names one;
9. the indexes, every `uniqueIndex()` among them;
10. `SET STATISTICS 0` on each column `ANALYZE` must not sample, and on each index key that reads one ([Columns](#columns));
11. the foreign keys, after the indexes, because Postgres lets a unique index back a foreign key only once it exists;
12. the deferred foreign keys and the constraint triggers, each `DEFERRABLE INITIALLY DEFERRED`;
13. last, the session left on the database's path.

`ddl.sql`'s literals hold a backslash as a backslash, as Postgres reads them under `standard_conforming_strings = on`: a CHECK's pattern
means what it says only then. The file's first statement sets it for a client that sends a statement at a time, as `psql -f` does. A
client that sends the file as one query has it read whole before that statement runs, so it sets the setting on its connection first, as
the schema's step (`ensureSchema`) and the suites' scratch database (`services/core/src/repositories/testing/scratchDatabase.ts`) do.

The DDL makes its objects under `pg_catalog, pg_temp`, so a declaration names pgvector's types and operator classes with their schema,
`${PGVECTOR_SCHEMA}.halfvec(1536)` (`PGVECTOR_SCHEMA` in `services/core/src/schema/columns.ts`). The services' sessions resolve names under
`pg_catalog, pg_temp` alone too (`SERVICE_SEARCH_PATH` in `packages/db/src/index.ts`): a startup parameter, which outranks the database's
and the role's paths and which `RESET` and `DISCARD ALL` return to. So a repository writes every name of the two extensions with its
schema: pgvector's cast and `OPERATOR(extensions.<=>)`, pg_textsearch's `extensions.to_bm25query` and `OPERATOR(extensions.<@>)`
(`services/core/src/repositories/passageSearch.ts`). `extensions` stays off those paths because a function or an operator of exact types
made there would stand for the catalogue's polymorphic or coerced one in every statement, whatever the path's order: an `&&` of two
`text[]`, a `>` of a double and an integer. The database's own path, `pg_catalog, extensions, pg_temp`, serves a session that sets none,
`psql` by hand among them.

pg_textsearch does not live in `pg_catalog`: the extension has a composite type, and Postgres, with its settings as they come, makes none
there, for a superuser either. `allow_system_table_mods` lifts that, which our lessons set and no installation is asked to. Its planner
hooks look its types and operators up in the extension's own schema, so no path has to name it.

## What the emitter renders and refuses

The emitter renders what the schema uses: a column's type, NOT NULL and default; a stored generated column computed of its row's own
columns (`generationOf`); the primary key, named `<table>_pk`; unique indexes, CHECKs, and foreign keys with their `ON DELETE` action; each
index's name, method, columns or expressions, and predicate; sequences of `SEQUENCE_FORM`; LIST partitions, whose key is one NOT NULL
column of the primary key (`partitionFaults`). Anything else a module declares is refused, naming the table and the property, rather
than dropped (`unrendered`, `unrenderedObjects`):

| Refused | Write instead |
| --- | --- |
| a column's own `.unique()` | a `uniqueIndex()` |
| an enum type, an enum column, or Drizzle's enum option on a text column | the set as a CHECK |
| a property declared before `.array()`, which Drizzle drops | the property after `.array()` |
| `.primaryKey()` on two columns, two `primaryKey()`, or both forms | one `primaryKey({ columns })` |
| a primary key named otherwise than `<table>_pk` | that name |
| an operator class, an order other than ascending, or NULLs placed other than last, on an index's column key | the operator class in the key's expression, as the vector indexes write it |
| an identity or a serial column, whose sequence the grants do not let the service's role use | -- |
| an index with no name, built concurrently, or with storage parameters | -- |
| `NULLS NOT DISTINCT`, `ON UPDATE`, an `ON DELETE` outside its five actions | -- |
| row-level security, a policy, a view, a materialized view, a role, an enum type | -- |
| a schema or a sequence with no table, a sequence of another form, a declaration Drizzle drops | -- |
| a name holding a double quote; another kind of generated column, or a generated column with a default | -- |

**Expressions.** A CHECK, an SQL default, an index's key or predicate is written with Drizzle's `sql` template, the columns of its own
table interpolated: `` sql`${t.x} IS NOT NULL` ``. The emitter writes the text as written, and each such column as its quoted name
(`written`). Any other interpolation is refused with the table and the constraint's name -- a JavaScript value, a placeholder, `undefined`,
a list, another table or one of its columns, an identifier, a view, an alias, a subquery, an enum: write it into the SQL text instead. A
default reads no column. A text whose parentheses do not balance, or that leaves a literal, a quoted identifier or a comment open, is
refused (`unbalanced`). A call of a catalogue function is written `pg_catalog.name(...)`, and the name must be in `CATALOG_FUNCTIONS`
(`array_lower`, `array_ndims`, `cardinality`, `char_length`, `gen_random_uuid`, `now`, `num_nulls`, `octet_length`, `regexp_replace`);
any other unqualified call is refused (`qualified`). A new catalogue function is added there, and a function of the schema is called by
its schema, `core.all_distinct(...)`, so that no session's path decides what a constraint binds: a constraint binds its functions and
operators when it is made, and keeps them. `tools/ddl/homonyms.test.ts` holds it, with homonyms of exact types made in `extensions` and in
`public` before the install.

**Defaults.** A default given as a value, `.default(x)`, goes through the column's encoder, as Drizzle's writer sends it, and the DDL
writes the literal Postgres reads as that parameter (`defaultOf`). The emitter writes one only on the types of `VALUE_DEFAULT_TYPES`:
`text`, `varchar`, `char`, `uuid`, `boolean`, `smallint`, `integer`, `bigint`, `numeric`, `real`, `double precision`, `json` and `jsonb`.
Postgres reads a literal default once, when it creates the table, so a date or a time takes an SQL default, `` .default(sql`now()`) ``,
written `DEFAULT (<text>)`. Refused: a string that spells an SQL literal, or one in double quotes outside a JSON column (write the SQL); a
value other than `true` or `false` on a boolean column, which the driver would send as false; on a JSON column, a string that is the JSON
text of another value than a string, such as `'{}'`, which the encoder would store as a JSON string (write `.default({})` or the SQL); a
value the column's encoder refuses, or one that reaches the driver as nothing the DDL can write. `tools/ddl/installed.test.ts` holds each
default to what Postgres reads. A default only Drizzle's writer computes, `$defaultFn` or `$onUpdateFn`, has no DDL, so any other writer would
store NULL: gate 13's oracle refuses it (`tools/db/oracle-declared.ts`).

**A key's `SET NULL`.** `ON DELETE SET NULL` with no column list nulls every column of the key, and Drizzle has no place for the list,
so the emitter derives it (`setNullList`). A column can hold NULL when it is neither NOT NULL nor in the primary key, which Postgres makes
NOT NULL whatever the column declares (`canHoldNull`). A key whose nullable columns are a strict subset is written `SET NULL (those
columns)`; a key whose columns are all nullable, with no list. A key with none is refused, as no delete of the parent could perform it,
and so is `SET DEFAULT` over a column that cannot hold NULL and has no default (`unperformable`). Gate 13's oracle derives the list by the
same rule, on its own (`setNullColumns`).

**Backslashes.** JavaScript reads the escapes of a string or a template before Drizzle sees the text: `\.` reaches the DDL as a bare dot,
and a CHECK's pattern then admits any character there. So the schema's text writes every backslash doubled, `\\`, which reaches Drizzle
as one: a pattern writes `\\.` for a literal dot. Any other backslash -- `\.`, `\d`, `\n`, `\u0000`, one before a line break -- is
refused at its file, line and column, with what JavaScript reads in its place (`escapeFailures` in `tools/ddl/escapes.ts`). The check reads
every string, identifier and template of the schema and of the data modules it imports, `String.raw`'s templates aside, and every
template tagged with Drizzle's `sql` in the directory's other modules. `./tools/emit-ddl` runs it first, and writes nothing on a failure;
gate 15 runs it again.

## The functions of the schema

A CHECK holds no subquery, so a rule over a list's elements calls a function. Such a function, like a trigger's and those the ingest's and the
upkeep's statements call, is SQL written by hand, in a file of its own under `services/core/db/` (`type_contract_ok.sql` aside, which
`./tools/emit-ddl` renders). A new one is listed twice: in `FUNCTIONS` (`tools/ddl/emit.ts`), for the DDL, and in `FUNCTION_INPUTS`
(`tools/db/oracle.ts`) with its signature, for gate 13, which compares the installed function with its file, its body and its settings
included (`FUNCTION_TREATMENT`).

Each function sets `search_path = pg_catalog, pg_temp`. PL/pgSQL resolves a body's names under its caller's path when it plans it:
without the pin, a function of an exact type in a schema the caller's path names, such as a `cardinality(text[])`, stands for the
catalogue's, and a path that leaves `pg_temp` out searches it first for types, so that a session's own `pg_temp.text` stands for the
catalogue's. Gate 13's SQL files hold the pin of the functions the CHECKs call, each under a shadow that a twin of its body made without
the pin falls for (`tools/db/lists.sql`, `tags-hold.sql`, `type-contract.sql`, `value-subjects.sql`, `unit-key.sql`).

EXECUTE stays as Postgres grants it, to `PUBLIC`, because a CHECK runs its functions as the role that writes. Eight functions also set
`plan_cache_mode = auto` (`all_distinct`, `change_ticketed`, `distinct_within`, `fingerprint_holds`, `raise_gb`, `source_fingerprint`,
`vocabulary_counted`, `written_in_a_transition`); none deletes a passage or a record, and
[Statements and transactions](#statements-and-transactions) says why that matters.

`core.raise_gb(code, hint)` is how a statement refuses from inside itself: a refusal raised in a CTE leaves nothing of its statement
written and costs no statement of its own. Its codes are SQLSTATEs of a class no Postgres error is in, closed in its file -- `GB001` to
`GB008` and `GB010` to `GB019`, no `GB009` --; any other code raises `XX000`. Each code is answered where it is read: the registry's below
([The ingest](#the-ingest)), the write's door's in [the request's path](request-path.md).

## Indexes and foreign keys

Postgres does not index a foreign key, so the schema declares an index beside each. Every foreign key, the deferred ones included, is led
by the primary key, a unique constraint, or a full btree index whose first column is the key's first column. A partial, GIN or HNSW index
does not count: a partial one holds only the rows its predicate admits. Gate 15's third check refuses a key with none, and names the
indexes it did not count and why (`unindexedForeignKeys`). The rule reads the first column alone: an index that leads a key need not cover
all its columns.

The schema declares each uniqueness with `uniqueIndex()`. Drizzle keeps it among the indexes, so the DDL writes it as `CREATE UNIQUE INDEX`
after every table, and the foreign keys after the indexes. In the catalogue, the schema's uniqueness is in `pg_index`: `pg_constraint`
holds no unique constraint of it.

An index enters with the query of this repository it serves, named in its note beside the declaration, and with a suite that pins its plan.
No gate ties an index to a query: the person reading the change does, and `emitDdl` writes the rule as a comment above the indexes. A plan
suite (`services/core/src/repositories/oauthCodesPlan.test.ts`, `ingestJobsPlan.test.ts` and the other `*Plan.test.ts` of that folder) plans
the very statement the repository sends, its text and parameters taken from the driver as it sends them. Six of them (`oauthCodesPlan`,
`keptChecksPlan`, `notReadWholePlan`, `replacementsPlan`, `spaceReadFactsPlan`, `writerRowsPlan`) analyze each table whose index they pin,
which holds fewer rows than the 30,000 `ANALYZE` samples, so that the statistics are the whole table's and the plan is the same from run to
run. They then plan the statement with the index dropped, in a transaction rolled back, and see the table read: their positive control. The
others drop no index: they count the rows or the loops of the plan's scans, and `ingestJobsPlan`'s control is that the claim reads the queue
at all.

The server reads a partial index only where the statement's condition proves the index's predicate, so the statement says the predicate too.
That of `documents_not_read_whole_idx`, an expression of its own, is one text, which the schema exports and the statement calls
(`recordsShort` in `core-hierarchy.ts`). It is an equality, since no statistic says how many rows such an expression keeps: the server takes
an equality for one row in two hundred, and reads the index; a `NOT` or a `<>` it takes for nearly every row, and reads the table.

## Columns

| Rule | Where it is written | What holds it |
| --- | --- | --- |
| Every column that may hold what someone wrote -- text, JSON, bytes, a list, a range, a vector -- declares what it holds, `holds(kind, column)`. `ANALYZE` samples none of what a person, a client or a model wrote, nor whoever wrote it (`UNSAMPLED_KINDS`: written, person, account, end_user, owner, secret, sealed, vector), and samples the product's own ids, sets, digests, keys and counts (`SAMPLED_KINDS`) | `services/core/src/schema/columns.ts` | `columnKinds.test.ts`; the DDL's `SET STATISTICS 0` |
| A column that may hold whoever writes says which: `account`, a subject or a key's lineage; `owner`, a row's owner or what names one; `end_user`, an app's end user's id. The indexes whose key reads one are those the upkeep rebuilds once a deletion took such a writer for good ([the upkeep](#deletion-and-erasure)), so a new index is among them by its columns' declarations | `columns.ts` (`WRITER_KINDS`), `declared.ts`, `services/core/src/repositories/writerIndexes.ts` | `columnKinds.test.ts`, `writerIndexes.test.ts`, `endUserDeletion.test.ts` |
| A `written` column is one a person's erasure takes her names out of (`ERASURE_INVENTORY`), or one declared, with what it is, as holding no person's name (`WRITTEN_OF_NO_PERSON`) | `services/core/src/repositories/erasureInventory.ts`, `columnKinds.test.ts` | `columnKinds.test.ts` |
| An actor's kind is one of `ACTOR_KINDS` (`subject`, `api_key`, `system`). A column whose name, in snake case, ends in `_kind` or `_kinds` is an actor column, closed by a CHECK of its own that `actorKindIn` writes from the list, unless it is declared another kind with why (`OTHER_KINDS`: `owner_kind`, `audience_owner_kind`, `created_by_kind`, `replace_kind`, `slot_kind`) | `columns.ts`, `actorKinds.test.ts` | `actorKinds.test.ts`; gate 13's `tools/db/actors.sql`, which writes each table with an actor column again by hand and proves each actor column closed |
| A column that holds a subject is named for the part the subject plays in its row, `<verb>_by` or `subject`, never for the identity provider's word | -- | `subjectColumns.test.ts` |
| A bearer secret is stored as its hash, and the column says so by name | -- | `bearerSecretColumns.test.ts` |
| Every array column carries the list rule's CHECK, in its one form and under its one name | `services/core/src/schema/lists.ts` | `listColumns.test.ts`; gate 13's `tools/db/lists.sql`, which writes each shape into every array column installed |
| A bound on a text, a label or a JSON document an erasure may rewrite counts `[REDACTED]` as one character or byte (`erasableLength`, `erasableOctets`), and a pattern reads the placeholder as a space (`withoutPlaceholder`), so that a row the schema admits is admitted rewritten and an erasure never fails on a bound | `columns.ts` | `storeHandleColumns.test.ts` |
| A constant another package owns is copied into the schema and held equal: the kernel's key operations and owner kinds, the surface's key id, and the others the suites name | the schema's modules | `apiKeyColumns.test.ts`, `ownerColumns.test.ts` and their siblings |
| The audit log admits exactly the acts the product writes, each named by a module that writes the log | `identity-access.ts` | `auditActions.test.ts` |
| A table no product module names is refused, and so are the tables and the columns of `core.memories` the suite names, so that a merge that brings one back is red | -- | `unusedStorage.test.ts` |
| Every column of every table is named in the erasure inventory, as holding a person or as holding none | `ERASURE_INVENTORY`, `HOLDS_NO_PERSON` in `erasureInventory.ts`; `ERASURE_COLUMNS` in `storeErasure.ts` for the ingest's stores | `services/core/src/repositories/erasureInventory.test.ts` |

The suites without a folder in the table are in `services/core/src/schema/`. A column named as holding her is one her erasure, run to its
end, takes her out of; every column her handles stand in is named as holding her. A column that holds an actor's kind under a name the
convention does not reach is outside both actor checks, and a name declared another kind is exempt on every table that has it.

The seven tag types with an id are a list of the schema's own, `ENTITY_TYPES` in `columns.ts`, from which the CHECK on
`core.entity_identity`'s type is written, beside the class CHECK `entity_identity_class_type_chk`. `services/core/src/ingest/tags.test.ts`
holds `ENTITY_TYPES` equal, in order, to gbtag's `TIER12_TYPES` (`packages/gbtag/src/grammar.ts`) and refuses any other core module that
spells out the types. `tools/sealed/typeClasses.test.ts` holds `ENTITY_CLASSES` and the class CHECK to the masker's `TAG_CLASSES` and
`classOf`, and refuses a masker module that spells out the Tier 3 set again. The core's suites keep a `classOf` of their own
(`services/core/src/repositories/testing/maskedJob.ts`), because the core may reach no masker module. A type gbtag adds or moves turns these
tests red until every copy follows ([the formats](formats.md) says what such a change is).

## Ports and additive tables

`services/core/db/additive-tables.json` classifies every table the DDL creates, and gate 14 (`./tools/check-additive`,
`tools/additive/check.ts`) holds it:
- a table is a port or an additive table, the two sets partitioning the tables; `table_count` and `port_count` match the DDL and the list;
- the ports are six, each frozen with its collection in `FROZEN_PORTS`: `audit_logs`, `cluster_members`, `clusters`, `memories`,
  `projects` and `users`. The set may lose a pair, never gain or change one: `tools/additive/check.test.ts` holds each pair to the
  manifest of the commit that froze it (`GENERATED_AT`), read with git, so a shallow clone fails it; the public history, which opens
  after that commit, skips it. An entry whose table is gone fails the gate until it is deleted, in the commit that removes the table,
  so that no new table takes its name;
- an additive table declares one of three types (`TYPES`), with the evidence that type owes (`REQUIRED`). A: a property the mechanism in
  use cannot express, with `mechanism`, `missing_property`, `requirement_source` and `property_test`, the path of a test file that exists
  and names the table. B: a form already repeated, with `merges`, naming at least two collections, and `identical_form`. C: a choice on
  record the table implements, with `decision`, and `minimality`, which opens with the table's number of columns in words ("Six
  columns") as the DDL counts them. Each evidence text but `property_test` holds at least 80 characters (`MIN_EVIDENCE`). No type is
  performance;
- a `supersedes_column` names a column that stays in the DDL and that no product module reads (`supersededReads`).

An entry's `purpose` is read by no check.

## The roles and their grants

`grants.sql` makes two roles for the schema `core`:
- `svc_core_owner`, `NOINHERIT NOLOGIN`, which owns the schema and its two sequences, and which nothing logs in as;
- `svc_core`, `NOINHERIT LOGIN`, which every process of the core connects as, and which owns nothing: a process taken over cannot drop,
  create, alter or truncate a table.

`svc_core` holds USAGE on `core`; SELECT, INSERT, UPDATE, DELETE and MAINTAIN on every table; USAGE on the sequences `receipt_tickets` and
`vocabulary_generations`; and USAGE on `extensions`, to name what the two extensions hold. The tables, their indexes and the functions
belong to the role that installs, which every schema step runs as. Default privileges, the installing role's and `svc_core_owner`'s, give
`svc_core` the same on a table either makes later. Postgres applies default privileges for the role that creates an object, never for a
member that inherits it, so a table is made by the installing role, or after `SET ROLE svc_core_owner`. `PUBLIC` holds nothing on `public`.

No grant crosses a schema but USAGE on `extensions`, and the masker has no role and no table: gate 7 (`./tools/check-grants`,
`tools/grants/check.ts`) checks `grants.sql` against the index. Gate 13 holds the installed database to `POLICY` (`tools/db/oracle.ts`),
stated apart from `grants.sql`, and runs the service's statements as `svc_core` ([What gate 13 compares](#what-gate-13-compares)).

## How the schema is installed

The core's schema step (`ensureSchema`, `services/core/src/process/schema.ts`) is the one code that connects as the installing role
(`connectInstaller`, `packages/db/src/installer.ts`: one connection, each script sent whole by the simple protocol, notices dropped, no
statement bound). In order:
1. `SET standard_conforming_strings = on`, then the advisory lock `hashtext('genesysbrain schema')`, so that two starts take turns;
2. a database that holds neither `core` nor a mark is given the tree's schema: `ddl.sql`, `grants.sql` with each `CREATE ROLE` of a role
   the cluster holds left out, the service's password, and the mark as the database's comment, in one script, which Postgres runs as one
   implicit transaction;
3. a database whose mark is not the tree's is brought along the steps from its mark (`stepsFrom`), each step's SQL and its mark in one
   script; a mark no step leads from, a mark with no `core`, and `core` with no mark are refused (`AnotherSchema`), nothing changed;
4. at every start, the client's startup parameters are set on `svc_core` in the database (`roleSettings`, `ALTER ROLE … IN DATABASE …
   SET`), so that a session a pooler resets keeps them. The core's schema step (`runSchema`) also writes the service's password at every
   start, its SCRAM verifier alone sent (`scramVerifier`), so that a password the deploy rotates is taken at the next start.

The mark is `genesysbrain schema <sha-256 of ddl.sql then grants.sql>` (`markOf`), so any change of either file, a comment included,
gives the tree a new mark.

`grants.sql` creates its roles with a bare `CREATE ROLE`, and a role is the cluster's while a schema is the database's: run alone, the
file fails on a cluster that holds them. The schema step leaves out each `CREATE ROLE` whose role `pg_roles` holds; `./tools/db-up` makes
an empty cluster; gate 13 drops the roles the file creates, read off its `CREATE ROLE` statements, before each pass and after the last.

## A change of the schema

A change of the schema is a change of its Drizzle modules and of what they bring with them. In order:

1. **Declare it** in a module of `services/core/src/schema/`, a new table exported from `index.ts`, following [Columns](#columns): a kind
   for every column that may hold what someone wrote, an actor's kind closed by `actorKindIn`, an erasable bound written with
   `erasableLength`, the list rule's CHECK on an array column.
2. **Give each foreign key its index**, beside the key and led by its first column, and give a new index the query it serves, named in its
   note, and a plan suite ([Indexes and foreign keys](#indexes-and-foreign-keys)).
3. **Write what Drizzle cannot declare** where it lives: a deferred key or a constraint trigger in its JSON file, with its note; a function
   in a file of `services/core/db/`, listed in `FUNCTIONS` (`tools/ddl/emit.ts`) and with its signature in `FUNCTION_INPUTS`
   (`tools/db/oracle.ts`).
4. **Classify a new table** in `services/core/db/additive-tables.json`, with its type and evidence, and raise `table_count`
   ([Ports and additive tables](#ports-and-additive-tables)).
5. **Name each new column in the erasure inventory**: `ERASURE_INVENTORY` or `HOLDS_NO_PERSON`, or `ERASURE_COLUMNS` for the ingest's
   stores. A new writer of a person's rows is declared in `tools/census/writerCensus.test.ts` with its barrier
   ([Deletion and erasure](#deletion-and-erasure)).
6. **Emit**: `./tools/emit-ddl` writes the five files; commit them with the source.
7. **Write the step**: append a `SchemaStep` to `SCHEMA_STEPS` (`services/core/src/process/schemaSteps.ts`), after the last one:
   - `from`, the mark of the schema before the change, the last step's `to`;
   - `to`, the mark of the emitted files (`deliveredSchema().mark` in `services/core/src/process/schema.ts`);
   - `at`, a commit whose `ddl.sql` and `grants.sql` give `from`: `schema.test.ts` reads both at it with `git show`, so it is a commit the
     history keeps;
   - `sql`, the statements that turn the one schema into the other, empty where only a comment moved; a function's, by `functionOf` and the
     name of its file, and an index's, by `indexOf` and its name, each of which `services/core/db` holds once. No module writes the name of
     a store of the ingest in SQL text (`coreMemoriesInSqlText.test.ts`): what else a step says of one is a file there too. A step runs in
     the installer's session, under the database's path, `pg_catalog, extensions, pg_temp`, where a `CREATE` that names no schema makes its
     object in `pg_catalog`: a role that is no superuser is refused, and so is a superuser's table, but a superuser's function, operator,
     enum or domain is made there without a word, and `pg_dump` does not write it. So each statement names the schema of what it makes, and
     calls a catalogue function qualified, `pg_catalog.cardinality(...)`, as the DDL does. A step runs in one transaction with its mark, so
     it holds no statement a transaction refuses, such as `CREATE INDEX CONCURRENTLY`.

   Once a release holds a step, its SQL stays as it was. `functionOf` and `indexOf` read the tree's files: before the function or the index
   is changed again, the step that a release holds is given the text it had, in the place of the call. Else that step would make the new
   function, beside the old one where its arguments are others, and fail where one is only named otherwise; or the new index, in the place
   of the one that its release made. And a step that changes a function's arguments drops the old one first, by its signature,
   `DROP FUNCTION "core"."<name>"(<its types>)`: `CREATE OR REPLACE` would leave it there.
8. **Generate the index**: `./tools/codemap-generate`, so that `index/table_access.jsonl` declares the tables the DDL creates.
9. **Run the checks** below, then the suites of the repositories the change touches.

| Check | What it refuses |
| --- | --- |
| `./tools/emit-ddl` | a backslash JavaScript consumes, or an import the escapes check cannot follow; a declaration the emitter does not render. It writes nothing then |
| Gate 15, `./tools/check-ddl` | a committed file that is not the emission; a table the index declares and the DDL does not create, or the reverse; a foreign key no primary key, unique constraint or full btree index leads; a backslash JavaScript consumes |
| Gate 14, `./tools/check-additive` | a table the manifest does not classify; an entry whose table is gone; a port outside `FROZEN_PORTS`; evidence short of its type's; counts that do not match the DDL |
| Gate 13, `./tools/check-schema` | an error of the install; a catalogue that differs from the declaration; a requirement one of its SQL files refutes; a statement of the repositories that the service's role cannot run, or that the run leaves unrun |
| Gate 7, `./tools/check-grants` | a schema or a pair of roles beyond one a service; a grant across schemas but USAGE on `extensions` |
| `services/core/src/process/schema.test.ts` | a chain of steps that does not lead from the first mark to the tree's; a `from` that is not the mark of its commit's files; a database brought along the steps, its rows kept, whose catalogue is not a first start's |
| the schema's suites, `services/core/src/schema/*.test.ts` | a column that breaks a rule of [Columns](#columns) |
| `services/core/src/repositories/erasureInventory.test.ts` | a column the inventory does not name |
| `tools/census/writerCensus.test.ts` | a writer of a person's rows it does not declare with its barrier |
| the index's invariants | a table declared twice, or outside the core |

`schema.test.ts` needs a server and the repository's history; it brings a database at the first step's commit, and one at the last
step's, to the tree's schema with their rows kept. The public history opens after the first steps' commits: it holds the last three's, the
commits of 1.0.2 and of 1.0.3 among them, whose lessons run on it, and skips those of the steps before. A DDL up to 1.0.2's puts pg_textsearch in
`pg_catalog`, where a server of this tree makes it under `allow_system_table_mods` alone, which the lessons set for the session that installs
it.

## What gate 13 compares

Gate 15 holds the DDL to the emitter's own output, so an emitter that writes valid SQL meaning something else passes there. Gate 13
(`./tools/check-schema`, `tools/db/check.ts`) runs the schema and holds what Postgres installed to the declaration, through no part of the
emitter. A pass, on a scratch database (`genesysbrain_schema_check`):

1. The cluster is read before the first `DROP`: one that holds anything `initdb` did not make -- an application role, a user database --
   fails the gate, and nothing is dropped. The pass then starts from an empty database, with the scratch database and the roles
   `grants.sql` creates dropped. Anything else the cluster holds is not the run's: it is named and left where it is.
2. `ddl.sql` runs with every error collected rather than the first, because a run that stops hides how far the damage went; each error
   must be a declared gap.
3. `grants.sql` runs, any error a failure.
4. The oracle (`tools/db/oracle.ts`) reads the declaration through Drizzle's metadata alone, never the emitter, `ddl.sql` or `grants.sql`
   (`tools/db/oracle.test.ts` refuses any path from the oracle to them). It rebuilds each declared table as a temporary replica, in a
   transaction always rolled back, so that Postgres normalizes both sides alike, then compares every row of the schema, in every catalogue
   that holds one, column by column (`TREATMENTS`): a catalogue column it has no treatment for fails the gate rather than go unread. It
   holds the database to `POLICY`: the two roles and no membership, the database's three settings, each schema's owner and privileges,
   each extension in its schema; a schema with no entry is refused.
5. The SQL files of `tools/db/` below, each raising on what it refutes.
6. The service's role at work (`tools/db/service-role.ts`). In a process of its own, connected as `svc_core` -- not reached by `SET ROLE`,
   which does not apply a role's own settings --, the product's client and repositories run every statement the repositories build, and
   five statements the role must be refused with 42501: `DROP TABLE`, `CREATE TABLE`, `ALTER TABLE`, `TRUNCATE` and `DROP SCHEMA`. The
   census (`tools/db/sql-census.ts`) reads off the repositories' syntax each place a statement is built and each of its forms, and the
   process's V8 block coverage names each place and form that did not run: the pass is red. A run that wrote no coverage is red. A
   repository module that imports the driver, or reaches it through Drizzle's `$client`, is refused, and so is a statement's method taken
   as a value.
7. `tools/db/catalog.sql` against the DDL's objects, both ways, and the DDL's tables against the index's, both ways.

All of it runs twice, and the two outcomes must match: a schema that installs once has shown only that the database it met suited it.
Then the oracle's controls run once (`tools/db/oracle-cases.ts`): renderings of a defective emitter beside a control that is green, and a
battery of mutations, each red as declared, a kind none reaches declared in `UNMUTATED` with its reason. The service run's controls follow
(`tools/db/service-role-cases.ts`), each red as declared: USAGE on `extensions` revoked, a table privilege revoked, `CONNECT` revoked, the
schema given to `svc_core`, homonyms made in pgvector's schema, the path taken from the database. Last, the cluster is given back as the
pass found it, and read again.

The oracle holds the install to the declaration and never judges the declaration: a CHECK widened in a module installs and stays green. A
requirement that must hold whatever a module declares is written apart, in a file of `tools/db/` that gate 13 runs on the installed schema:

| File | What it holds |
| --- | --- |
| `verify.sql` | the catalogue assertions that need no declared side: pgvector's version, the vector columns and their HNSW indexes by type and modifier, the service role's own path |
| `identity.sql` | the property that justifies `project_admins`, the one table of type A, shown at work |
| `deletes.sql` | a chain of NOT NULL cascading keys from every table to `core.projects`, a project's deletion leaving no row, and no NO ACTION or RESTRICT key between two tables a cascade takes, whose check Postgres would not defer to the COMMIT |
| `stamps.sql` | three timestamps the server stamps, NOT NULL beside their `DEFAULT now()` |
| `principal.sql` | who acted, in the audit log and in the ingest's queue, each near miss refused by its constraint's name |
| `actors.sql` | every actor constraint, CHECK and default, held to a canon written by hand |
| `actions.sql` | an API key's operations, and their constraint to a twin written by hand |
| `lists.sql` | lists of every shape written into every array column, each refused by its constraint's name; what each CHECK hands `core.all_distinct` and `core.all_match`; an array column it does not write refused |
| `type-contract-vectors.sql`, `type-contract.sql` | `core.type_contract_ok` on the contract's vectors, its form and its pinned path |
| `value-subjects.sql` | `core.value_subjects_ok`, the form of a row's attribution of its Tier 3 values |
| `tags-hold.sql` | `core.tags_hold`, a row's tags holding every identity its texts name |
| `unit-key.sql` | `core.ascending_set`, the form of a record's unit key, and `memories_unit_key_chk` |

Each file sets the catalogue's path, `pg_catalog, pg_temp`, before its first statement, and `tools/db/ownPath.test.ts` refuses one that does
not, or that changes it later. So a new or changed actor column is an edit of the schema and of `actors.sql`, and a new array column meets
`lists.sql`, which refuses an array column it does not write. The files run by hand too, each as `verify.sql` does, and so does the
oracle's SQL. Run so, their names resolve under the database's path, where the oracle sets the catalogue's path first in each of its
calls:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/verify.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/type-contract-vectors.sql -f tools/db/type-contract.sql
psql "$DATABASE_URL" -tA -F '\t' -f tools/db/catalog.sql
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f tools/db/oracle-catalog.sql -c "SELECT pg_temp.oracle_describe(ARRAY['core'::regnamespace])"
psql "$DATABASE_URL" -X -t -A -f tools/db/oracle-initdb.sql
```

`KNOWN_GAPS` in `tools/db/check.ts` holds each statement of the DDL expected to fail, with the errors it causes and the declared objects it
takes down. A count that moves fails the gate, either way, zero included, so an entry is deleted when its count reaches zero. The list
is empty: every error of the install fails the gate, and every declared object must be in the catalogue. A gap also leaves a declared
object missing, which the oracle reports, so a gap owes an account of what the oracle reports as well.

## The repositories

Queries live in `services/core/src/repositories/`, and nowhere else in the core. Gate 2 keeps the ORM and the driver in the data layer
(`orm-only-in-the-data-layer`, `no-raw-sql-outside-repositories`), and [building and checking](building-and-checking.md) says what else
holds SQL text there and how a new query form is taught to the index (`access-mode-is-resolved`). To find a table's statements:

```sh
./tools/codemap q who-writes memories    # which statement writes it, at which line
./tools/codemap q who-reads memories
```

The modules this page's rules rest on:

| Modules | What they hold |
| --- | --- |
| `spaceWriteFacts.ts`, `spaceReadFacts.ts`, `spaceCandidates.ts` | the facts a write and a read are decided on, each in one statement: a write's plainly or `FOR SHARE` in its commit; a read's with no lock, binding no Space |
| `readRule.ts`, `storeReads.ts`, `passageSearch.ts` | the read rule in SQL, the reads of the ingest's stores under it, the search |
| `maskedIngest.ts`, `sealedIngestFacts.ts`, `edgeAdmission.ts`, `registryWrite.ts` | a write's admission, claim and enqueue; the receipt's ticket, the erasure mark and its line; the registry's identities |
| `ingestJobs.ts`, `documentStages.ts`, `createdTypes.ts`, `typeDeclarations.ts` | the queue, the stages' writer, the automatic types a deletion withdraws, the types administrators declare |
| `storeErasure.ts`, `erasureReading.ts`, `erasureMaterial.ts`, `erasureInventory.ts`, `identityClasses.ts`, `identityRetirement.ts`, `identitySteps.ts`, `stepAsks.ts` | a person's erasure, the identity step, the day's batch of identities |
| `deletions.ts`, `writerRows.ts`, `chatDeletions.ts`, `derivedAnswers.ts`, `accountErasure.ts`, `upkeep.ts`, `writerIndexes.ts`, `indexRebuild.ts` | the deletions, the answers derived from what they take, the upkeep they ask, the indexes that keep a writer they took and how one is rebuilt |
| `authenticationSessions.ts`, `authorizationServer.ts`, `logoutEpoch.ts`, `apiKeys.ts`, `delegation.ts`, `apps.ts`, `people.ts`, `administration.ts` | sessions, credentials, keys and the administration's writes ([the request's path](request-path.md)) |
| `enclaveWraps.ts` | the masker's wraps, opaque, each minted once |
| `jsonbAsStored.ts`, `listParameter.ts`, `postgresError.ts`, `statementFailures.ts` | how a statement is built, read and failed ([Statements and transactions](#statements-and-transactions)) |

These modules access data and decide nothing: the authorization decisions on what they read are `packages/kernel-authorization`'s, taken by
the caller between the reads and the writes, never in a `WHERE` clause that would be a second copy of a rule. The Space a statement reads
or deletes in is no rule but the address the transaction is bound to. What the reads settle themselves are facts: whether a row is live --
not tombstoned, not revoked -- and whether the subject owns the project.

One exception: `readRule.ts` evaluates the kernel's read rule in SQL, and `storeReads.ts` spreads its conditions in the `WHERE` clause of
each read, because a read that orders and limits before the rule applies hands an unreadable neighbour one of its places. That second copy
is held to the kernel's by two things: `storeReadRule.test.ts`, with the suites its head names, runs every store's read with the kernel over
rows built to cross every condition (the folder's `testing/readRuleCrossing.ts`); and every store's read decides each row it returns
again with the kernel, and fails rather than answer with a row the kernel refuses (`ReadRuleDisagreement`). A second rule moved into SQL
owes the same two.

The suites of the folder run against a scratch database on the server gate 13 uses: `DATABASE_URL`, else
`postgresql://postgres:postgres@127.0.0.1:54329/postgres`, the cluster `./tools/db-up` starts. The folder's `testing/scratchDatabase.ts`
installs the delivered `ddl.sql` into a database of its own and drops what it made on the way out; [building and
checking](building-and-checking.md) says how it reads the cluster first.

## Statements and transactions

The product's database client is `packages/db/src/index.ts`. Every connection opens with its settings as startup parameters
(`startupParameters`): the path `pg_catalog, pg_temp`, `default_transaction_isolation` `read committed`, `jit` off, `plan_cache_mode`
`force_custom_plan`, and the statement policy's bounds. They outrank the database's and the role's defaults and cost no statement; a URL
whose query names one of them otherwise than as the client sets it is refused (`GUARDED`). The schema's step writes the same on the
service's role in its database at every start, so that a session a pooler resets keeps them.

**Unprepared, custom plans.** The statements run unprepared (`STATEMENT_POLICY`, `prepare: false`): Drizzle hands each to the driver's
`unsafe`, which sends it unnamed, two round trips, with a custom plan made afresh at every run. Preparing is that module's switch: a
statement sent outside a transaction is then prepared on its connection, one round trip at each run after its first, and, with the policy's
`planCacheMode` set to `auto`, may run the server's generic plan; a transaction's statements, given no name in Drizzle, stay unprepared.
Prepared statements need a pooler that keeps a connection's named statements, as session mode does (`deploy/kubernetes/pooler.ini`).

The custom plan matters for the partitions. Postgres 17 locks every partition of a generic plan as its executor starts, and the foreign
keys into a Space's partitions carry the Space's key (`passage_lexicon_passage_fk`, `record_vectors_record_fk`, with `space_key`), so a
cascade planned for the deleted row's values locks that Space's partition alone. `services/core/src/repositories/spaceCascades.test.ts`
reads the locks in `pg_locks`: under a generic plan, every Space's. A session of another role, `psql` among them, plans as it sets.

**READ COMMITTED.** Every transaction runs at READ COMMITTED, named in the `BEGIN` that opens it (`READ_COMMITTED`), and a statement outside
a transaction runs at that level through the startup parameter. A repository opens a transaction as `db.transaction(work)` and names no
level: asking Drizzle for one sends it as a statement of its own, one more round trip on every attempt. A statement that opens a
transaction itself is refused (`UNSAFE_TRANSACTION`). The code that locks a row and then reads what the lock waited for rests on the level:
under REPEATABLE READ a transaction keeps its first statement's snapshot, and a writer that waited misses the rows the writer ahead of it
committed. The minting of a root or an epoch key (`insertRootWrap`, `insertEpochWrap` in `enclaveWraps.ts`) locks its project's or Space's
row `FOR NO KEY UPDATE`, then reads for a wrap at that counter under any kid, so two mintings take turns and the second is refused; at
REPEATABLE READ both would land (`enclaveWraps.test.ts`). `services/core/src/repositories/transactionLevel.test.ts` is red under another
default of the database, the role or the session.

An absence is settled under a lock or a key, never by a read alone: a minting reads under its parent's row lock, a door's insert meets a
primary key or a unique index, and the erasures' line and the subject's lock are transaction-scoped advisory locks.

**Tried again.** A transaction Postgres ends as a deadlock's victim (40P01) or for a serialization failure (40001), or whose write the
rebuild of an index refused ([Deletion and erasure](#deletion-and-erasure)), runs again, for these alone, up to three attempts
(`inTransaction`, `triedAgain`, `ATTEMPTS` in `postgresError.ts`); a person's erasure takes five (`ERASURE_ATTEMPTS` in `storeErasure.ts`).
A lone statement of a request refused so is sent once more ([the request's path](request-path.md)). The writers lock their ids in sorted
order; where two orders still cross, Postgres breaks the deadlock after `deadlock_timeout`, and the retry takes both through.

**A list is one parameter.** A list a statement compares a column with is bound as one array parameter, `column =
ANY($n::pg_catalog.text[])` (`anyOf`) or `&&` against an array column (`overlaps`, both in `listParameter.ts`): the statement keeps one
text whatever the list's length, and a list of 65,534 ids stays within the driver's bound on a statement's parameters. The array's type
is written with its schema, so that no other schema's type stands for it. Drizzle's `inArray` writes a parameter an element, a text for
each length, which a connection that prepares keeps until it ends; some modules use it, and no rule or suite refuses it.

**jsonb as stored.** Drizzle's postgres-js adapter parses a jsonb column twice when it is selected through its table's symbol, so a stored
JSON string whose text is itself JSON reads back as the value it spells. A repository selects such a column through `jsonbAsStored`, which
hands over the driver's one parse; `jsonbAsStored.test.ts` reads every repository module's selections off its syntax tree and fails on a
jsonb column selected through its table's symbol. A jsonb column read elsewhere, in a test or a tool, still parses twice.

**Arrays.** The client reads every array type with its own reader, set at a connection's first connect on each array type the catalogue
holds then (`setArrayTypes`): an unquoted NULL element is null, a quoted `NULL` is that text, and every other element goes through its
element type's parser, at any depth (`readArray`). The driver alone hands a NULL element to that parser as the text `NULL` -- false in a
`bool[]`, NaN in an `int4[]` --; Drizzle reads `timestamp[]`, `date[]`, `timestamptz[]` and `numeric[]` as texts, and the driver leaves
`record[]` unread (`LEFT_UNREAD`). The reader is set through a trap on the driver's record of the catalogue's array types (`typeArrayMap`),
as getters no later write replaces: a connection pays it once, with no statement, and the trap rests on members the driver's types do not
name, which an upgrade may move. An array of a domain reads its elements as texts, and an array of a type made after the first connect
reads whole as its text: the schema declares no domain and no type, and the product makes none while it runs. The suites' clients take the
product's reading (`testing/scratchDatabase.ts`, `testing/interleaved.ts`, `testing/planRows.ts` in `services/core/src/repositories/`); a
plain driver client keeps the driver's, which `arrayElements.test.ts` pins, so that an upgrade that changes it shows.

**Notices.** The client drops every notice and warning the server sends (`onnotice`), the installer's connection too, so no code may rely on
one. A commit whose wait for a synchronous standby is cancelled is answered with such a warning, so the client reads it as a plain commit.

**Text a column cannot hold** is never sent: Postgres refuses a NUL in text and in jsonb, and an unpaired surrogate in jsonb, and the driver
writes one in a text column as U+FFFD, so that two ids would become one value. `holdsUnstorableCharacter`
(`services/core/src/ingest/contract.ts`) finds both. The HTTP boundary refuses a body holding one before any statement, and an id holding
one reads as no row with no statement sent -- a project as no project, a Space as no candidate (`spaceReadFacts.ts`). Code that takes text
from a client keeps the rule.

**A failed statement.** Drizzle wraps every failed statement, a dropped connection among them, in an error whose message holds the
statement and every parameter: masked content, ciphertexts, vectors. So a failure leaves a repository as its SQLSTATE and constraint name,
or the driver's connection code, and nothing more (`errorChain`, `failureCode`, `postgresError` in `postgresError.ts`): a repository never
logs, rethrows or hands a route the driver's error. `SpaceWriteFactsFailure` carries the write facts' code; `inStageTransaction`
(`documentStages.ts`) turns a Postgres error into a `StageStoreFailure`, and hands any other failure on as it came. A job's outcome keeps a
failure's name and code (`services/core/src/worker/ingestWorker.ts`), and a log line a failure's name and its code's class
(`services/core/src/log/fields.ts`), never a message. `postgresError` takes any code of five capitals or digits for a SQLSTATE, so a Node code
of that form, `EPIPE` or `EPERM`, reads as one. Where a failure's kind decides a retry, the connection codes are read first
(`CONNECTION_FAILURE_CODES` in `statementFailures.ts`): `EPIPE` is a connection failure there, `EPERM` a SQLSTATE that is not transient. The
transient SQLSTATES are `57014`, `57P01`, `57P02`, `57P03`, `40001`, `40P01`, `55P03`, `GB013` and classes `08` and `53`, a 503
`unavailable` to send again. A line gives a connection code the class `connection`, no code `none`, a SQLSTATE its class where its first
two characters are a class it lists, and any other code `UNLISTED` (`codeClassOf`).

## Vectors and a Space's partitions

Every vector is in one space, stamped on each row as `openai:text-embedding-3-large:1536` (`EMBEDDING_SPACE_STAMP`,
`services/core/src/embedding/space.ts`), with the CHECK `(embedding IS NULL) = (embedding_model IS NULL)`. A column is
`extensions.vector(1536)`, at full precision. Every HNSW index is an expression index over the cast to `extensions.halfvec(1536)` with
`halfvec_cosine_ops`, partial on `embedding IS NOT NULL`: half precision is lost in the index, which a DROP and a CREATE change, never in
the column. `tools/db/verify.sql` asserts both by type and modifier. The similarity is cosine, so no vector needs a unit norm; another model
or another width is another space, in which every stored vector is embedded again.

In half precision, a vector with no component of magnitude 2^-24 or more may round to the zero vector, which has no direction and which no
nearest read finds; a component past 65,504 is past half precision. The embedder keeps no vector `vectorFault` refuses
(`services/core/src/ingest/contract.ts`; `readVectors` in `services/core/src/embedding/factEmbedder.ts`): a kept vector is 1,536 finite
numbers, one of at least 2^-24 and none past 65,504. The column's type holds the width, and nothing else in the stores or the schema checks
a vector: another producer of vectors applies `vectorFault` before it writes.

Each Space holds its own LIST partition of `core.passage_lexicon` and of `core.record_vectors`, made with the Space and dropped at the
commit of the worker's step that deletes it (`services/core/db/space_lexicon.sql`: `space_lexicon_made`, `space_lexicon_gone`). A leaf
takes no statistics target of its parent's, so `space_lexicon_made` sets `STATISTICS 0` on each column and index key of the leaf whose
parent's samples none. The passages' partition takes a BM25 index of its own (`text_config english`), so that a Space's word statistics
are its own. The functions run as the installer, owner of every table (`SECURITY DEFINER`).

The drop locks each parent alone (`ONLY`) and its leaf `ACCESS EXCLUSIVE NOWAIT`, in the order a writer of a leaf takes them, so that it
waits for no statement and none queues behind it: a statement of any project that holds either puts the commit off (55P03), and the step
is taken again after its pause (`services/core/src/repositories/spaceDeletion.test.ts`). The drop runs in the deferred constraint trigger
`clusters_lexicon_gone`, at the commit that deletes the Space's row; a leaf detached `CONCURRENTLY` would take only a
`SHARE UPDATE EXCLUSIVE` lock of its parent, which blocks no read or write, but Postgres detaches so only outside a transaction block.
`space_lexicon_tidied` drops the invalid index a rebuild cut short leaves.

Making a Space's partitions takes a `SHARE ROW EXCLUSIVE` lock of `core.memories` and `core.passages`, the tables that their foreign keys
refer to (`PARTITIONS_REFER_TO` in `declared.ts`). A vacuum or a rebuild of either holds that lock up for as long as it lasts, and every write
of the two then queues behind whoever waits for it. So the making and the upkeep share the two tables by a lock that no read and no write waits
for (`services/core/src/repositories/spaceReservation.ts`):

- **A making first holds both tables as the upkeep does**, `SHARE UPDATE EXCLUSIVE`, before anything else of its transaction and until its
  commit: it waits for what the upkeep is doing there, nobody waits for it meanwhile, and nothing else of the upkeep's begins there before it
  has ended. Its wait has its request's time, past which it is refused as what may clear, 503: where one rebuild alone outlasts a request.
- **It goes before the upkeep's next target**, and so does every other that has come by then. Postgres gives a lock in the order it is asked
  for, and every making asks for the first of the two tables first. A making says what it is as its transaction begins, by an advisory lock
  that everyone is given at once; before each target on either table the upkeep looks for one, and while there is any it takes its turn on that
  first table behind those in line (`afterSpaces`). Spaces made one upon another keep it from its target for as long as a request lasts, 20 s:
  by then whoever was there as it took its turn has been made, or refused.
- **It waits with no snapshot.** A concurrent rebuild waits for every snapshot older than its own, so one that waited for the rebuild with
  a snapshot would make a deadlock, which Postgres ends by the rebuild, or by the making where that has only just come. A `LOCK TABLE`
  takes a snapshot to read what its session has not read yet of the table, its name and who may hold it; and a session keeps the snapshot
  of a statement that has parameters until its next. So the statement before the lock reads the table, with no parameter and no lock on it
  (`heldAsUpkeep`): the drop of what a rebuild cut short left would wait for such a lock. An advisory lock, asked for by a `SELECT`, waits
  with a snapshot.
- **Two makings of a process wait on a connection at once** (`placeInLine` in `creations.ts`), and another takes the place of each as it is let
  in, so that the line is never empty while one of them waits. The others wait on none: however many Spaces are asked for, they hold three
  of the pool's connections at the most.
- **A vacuum gives way**, for it leaves nothing behind: one of either table is cut once makings have waited for its table for a quarter of a
  second, twice as long at each attempt, 8 s at the most (`vacuumWaitedFor`, `UPKEEP_PATIENCE_MS`), and is put off as where a lock is held; so
  it is for whoever asks for the table in a mode that holds its writes behind, and not for another worker's upkeep. A rebuild, which would
  leave an index half made, is waited for.
- **Its Space written, it locks the two tables against their writers, and then commits** (`lockedForPartitions`). The commit alone would lock the
  partitioned tables first. Whoever writes a document takes the records, the passages and then those, and would meet it the other way round: each
  held what the other was to ask for next, every search behind them, until Postgres ended one as a deadlock a second later. So whoever deletes
  passages deletes the records that rest on them first, which would go with them by their key, and so after them.
- **There it waits for the transactions that hold one of the four tables.** For those that have gone on for two seconds or more, a long search
  or a backup, it waits with no lock asked for, looking until they have gone, so that nobody waits behind it however long they last
  (`othersGone`). Then it asks for the tables and waits in line, whoever comes after behind it, for two seconds at the most: longer than a
  search or a stage holds one. Past them it lets go and begins again, in its request's time, and whoever had it refused has by then gone on for
  as long, so that it is waited for the first way. Of a making and a write that wait for each other all the same it is the making that lets go,
  or that Postgres ends as a deadlock, for it has waited the longer: it is tried again. All the while it holds the two tables as the upkeep
  does, so that nothing of the upkeep's begins there. Where transactions longer than two seconds come one upon another for as long as its
  request, it is refused: let in, it would have everybody else wait for the longest of them.

Each Space's vectors have an HNSW index of their own, in its partition, so that no other Space's vector decides what a Space's scan finds.
A Space's branch of the search's vector channel (`passageSearch.ts`) and of the agent's `record_search` (`storeReads.ts`) keeps its index's
K when the scan finds K within its budget, and otherwise reads that Space's exact order, which no index orders. Within a Space, rows the
reader may not read still spend the scan's budget; `passageSearch.test.ts` and `services/core/src/search/tools.test.ts` read both answers.

## The ingest

A write reaches the core as a job of `core.ingest_jobs`, which the worker (`services/core/src/worker/ingestWorker.ts`) claims under a lease
and runs. A document's version passes through three stages, each a job and one transaction ([The stages](#the-stages)).

### The queue and the worker

A job records the incarnation of the project that admitted it. At the claim, the worker abandons a job whose project is gone
(`project_gone`) or of another incarnation (`project_replaced`, `abandonedAtClaim`), and the commit's fence compares the incarnation again,
the project's row held `FOR SHARE` (`fencedJob` in `ingestJobs.ts`). Whether the project takes writes is the kernel's to say at the stage's
commit: `decideSpaceWrite` reads no incarnation, which is the queue's rule of a job's life, and the request's read gate compares none
(`decideRequestRead`).

The claim walks the projects holding queued stages, starting after the one its last walk claimed for and then from the first, at most 16
or 4 a place (`CLAIM_WALK_LEAST`, `CLAIM_WALK_PER_PLACE`, `turnOf`), so that each project's first due job comes before any project's second;
the places left take the due jobs, earliest first. A later stage masks what its model wrote in the masker's turn of the ingest's class,
which refuses `masker_busy` past its places, so the worker claims no more later stages at once than the places the masker declared on its
last answer (`gb-masker-places`, `PLACES_HEADER`), one before any answer, and keeps one place of its own for first stages, which take no
turn of the masker. A stage still refused busy -- by the API's own maskings, a second worker, or a masker that hangs past its call -- is put
off with its attempt not counted, after a pause that doubles from one second to an hour at most, counted apart from the deferrals that wait
for the model provider (`pauseMs`, `ingest_jobs.busy_deferrals`); its model's calls are paid again at its next try.

A later stage whose provider took none of its calls has paid for nothing, and is put off as by a spent quota, its attempt not counted
(`failed` in `ingestWorker.ts`). What the provider took is the client's to say, in each call's failure (`FailureFacts` in
`packages/model-client/src/outcomes.ts`), and the attempt's to keep: every call of it is made through its `WorkCalls` (`made`), and is taken
from its start unless its failure says otherwise, so that one answered, one cut and one under way at the attempt's end all are. An attempt
that had one taken before its provider went away counts, so that an outage that lets some calls through has a document pay for no more
attempts than a job has. The pause doubles from a second to an hour on the provider's deferrals, a quota's among them, whose own pause, from
five minutes, doubles on the same count; it is drawn in its upper half (`awayPauseMs`), for the stages that one outage or one rate put off
together may be more than the provider takes at once, and would be refused together each time they came; and the wait that an answer says is
waited whole where it is longer. Where the provider was away for any call alike (`away`: a rate, an overload, no connection made) the job's
horizon alone bounds its waits. Where the stage's own text may be why -- a 500, a connection made and dropped --, the attempt counts once the
job has had `INGEST_JOB_DOUBTFUL_DEFERRALS` (36), twelve and a half hours of them at the least. A first stage's attempt counts whatever its
provider took, for whoever wrote waits for its end.

The worker's `close()` waits for the claim pass in flight and its jobs, up to its drain, then hands every job it holds back in one
statement. A pass still in flight past the drain can claim a job the close has just handed back, and hands it back itself after `close()`
has resolved: under that timing a job is held after the close, until that pass hands it back or its lease ends.

### Receipts and versions

A document's versions are ordered by their receipt, never by their jobs. Every write a door admits takes the next number of the
sequence `core.receipt_tickets` in the door's first statement, before it is masked (`ticketColumn` in `sealedIngestFacts.ts`). A memory's
write, a connector item's write, a page sent alone and a version sent whole are each a version of their document, and a version sent whole
takes the ticket of its first admitted page. A write of a version not received before, whose ticket is below that of the document's
newest received version, is overtaken, as is every later page of a version sent whole one of whose pages was (`core.overtaken_versions`):
its version is 0, and its job succeeds with `unchanged: older_version` (`OVERTAKEN_OUTCOME`; `setReceiptPart`, `pageReceiptPart` in
`maskedIngest.ts`).

A version sent whole is over, short of its last page, once a newer version of its document has been received, a page sent alone has closed
it, or a week has passed with no page held for the document. Every page of it that comes after is overtaken too, for no reader would get the
edition whole, and its id begins no other version: its receipt stays, incomplete, or, where a page sent alone closed it, complete with the
pages it had, the id then in `core.overtaken_versions`. The week ends the pages held, `version_incomplete`, and closes the version that the
document holds open, in one transaction (`endHeldOf` in `documentStages.ts`): the pages left would complete it without the first ones. A
server of 1.0.x left such a version open, with nothing held for it: each page of the document that comes reads it as closed (`doc_seen` in
`maskedIngest.ts`, `waitsForOthers` in `ingestJobs.ts`), and the recovery's pass closes it with the next held page of the document that it
ends. So is read a version whose every page so far a person's erasure ended, once the rows of their jobs are gone, a day after: nothing
tells the two apart.

A first stage takes each page's newest write that stands, never one older than the write of that page it has committed, compared by version,
then by ticket (`olderThanCommitted` in `stageOne.ts`; `core.received_pages`). One refused takes nothing from the write before it: the stage
goes on to that one, each refused by its own reason, and where the commit refuses one, its key ended, it reads and composes again. Under a
refused one, a write asking another publication to the Space than the version is refused for it, since two would refuse the version whole. A
version that is not written, for none of its pages' newest writes stands and it holds to no edition (below), or for the publication they
ask, leaves the writes under the refused ones to the stages of their own versions, which give them their own days. So neither how long a
masking took nor the order in which jobs run or commit decides what a reader sees, but for the two things that [the client's
format](formats/client.md) names.

A version sent whole is an edition, taken whole or not at all (`compose` in `stageOne.ts`): a page of its list refused -- by its writer, an
erasure since its masking, a veto, the project's profile or its contract --, or held no more since an erasure ended it, refuses every page
of it, and the document stays as it was. The first stage of a page sent alone after it holds to the same rule, by the editions past the
version a reader sees, which its read brings with the pages held (`StageOneSource.editions`). One whose first stage has no job was closed by
a page sent alone, and is written with what it had, by that page's stage or a later one's, also where that page is itself refused.

A sealed ingest under an API key takes its number in its first statement, where the key holds and no job has the operation's key, before
the key's client thumbprint is compared with the proof's in memory (`keyRefused` in `apiKeys.ts`), and before the route refuses an end user
no row of the key's app holds (`404 end_user_not_found`, `sealedIngestRoute.ts`): a proof under another client's key and that refusal each
spend a number no ingest uses. The numbers are not dense, and no client is shown one.

### The stages

The stages' writer is `documentStages.ts`. Each stage's transaction moves the document's row to its stage, the later two on the fingerprint
they read, and names the erasure mark it read: `documents.erasure_mark`, `[version, stage, mark]`, which `documents_marks_chk` holds to the
row's version and stage.

| Stage | Module | What its one transaction writes |
| --- | --- | --- |
| 1 | `services/core/src/ingest/document/stageOne.ts` | the version's passages and their vectors, its tables' census and its forms, replacing the version before whole: the commit that makes the version readable before its brief and records |
| 2 | `stageTwo.ts` | the brief a model writes from the passages, masked like its source, saved with its derived write |
| 3 | `stageThree.ts` | the types its records are written under, chosen by one schema step from the catalogue and the brief, then the records, section by section (`sectionParts.ts`), each masked and with a vector |

A first stage gives every passage cut from a page the page's lists of erasure and piece keys (`fromCut`): a page's masking hands back the
erasure keys of the names it leaves in clear for the whole page, each once and with no position. So a passage may carry the key of a name
it does not hold, and an erasure that finds it by that key reads it, finds nothing to take, and misses no name.

A first stage starts again where what it read moved: on a stale epoch it has the masker bring its pages' ciphertexts to the Space's
current epoch, in memory alone (`ports.reseal`, the worker's `resealed`, the masker's `epoch.reseal`); on `GB002` it reads the registry's
types again; on `57014` -- it waited on an erasure past its statement's bound -- it reads again. Past its restarts (`STAGE_RESTARTS`) it
ends `StageKeptMoving`, which the queue tries again. A later stage started again -- the mark moved, the Space's epoch rotated, a type
corrected -- reads its source again. A second stage generates again; a third asks its model again for what it had not answered under the same
mark, its prompt the same to the character (`answering` in `stageThree.ts`). No text generated before is written under a mark read after its
generation.

A page sent alone is a version of its own, which the next page's replaces, its brief with it. Whoever sends the pages knows how many they
are, and says of each whether others follow (`PAGES_FOLLOW_HEADER` in `packages/masker-wire`): the page's job keeps the word for its first
stage, in `ingest_jobs.waiting_since`. The brief of such a page's version is queued for `BRIEF_AFTER_MS` after its first stage
(`enqueueNext` in `documentStages.ts`), and the first stage of the version that takes its place ends it, where it still waits, in its own
transaction, with the outcome a worker would give it, `older_version`: a document has one such brief at the most, and none wakes the worker
for a version that is gone. Where the next page never comes, is refused or fails for good, the brief is begun once that time has passed,
under the key that sent the page, as every later stage is: where that key has ended by then, it ends refused, `credential_revoked`. Of every
other write it is due at the first stage's commit. A job queued for later wakes a pass of the queue alone, without the recovery and its
sweeps, which keep their own interval (`armAt` in `ingestWorker.ts`).

**Which types take a text's records** is asked twice of the catalogue (`takesFromTexts` in `typeContract.ts`): a version that is closed
takes none, nor does a type left to typed writes alone. The schema step chooses among the others. Of the types left to typed writes the
prompt says the names, the descriptions and the fields' names, with what to do of them (`elsewhereText` in `schemaStep.ts`), since a type
that the model is not told of it makes again under another name. What is left to typed writes is the type, and not what it is about: the
model is to use none of them and to make none that stands for one, and to choose among the others for all that the text states, of the very
same things too. So where a ticket stands may have a record under an `event` or a `finding` beside the app's, rather than none. It is told
besides to choose a type whose subject the text names, since a fact that a type of wide words, a note's, would have held as it stands has to
go elsewhere, and the records' call mostly writes none of a type whose subject the text leaves out. A use of such a type all the same, or a
proposal by its name, however the answer writes it, is left out and counted as no refusal; but where the answer has no other type for the
text, nothing is read of it, and each is counted as refused, so that the text is told as one not read whole. A catalogue with no such type
has no word of it in the prompt.

And minutes later the statement that inserts the stage's first records reads their versions again, held `FOR SHARE` to the commit
(`typesNamed` in `documentChanges.ts`): where one takes none any more the stage writes nothing (`CatalogMoved`, `stopped`) and reads the
catalogue again. The records of a version closed it leaves out, as records refused, `closed`, asking the model for nothing; or, where the
version closed has a later one open, it reads for that type alone, under it, the sections that gave some. Where the type is left to typed
writes it keeps nothing of what it read, chooses its types again and reads the text whole (`standsUnder` in `stageThree.ts`): what the text
states of the same things goes under the other types, and would be in no record if those of the type were left out alone. So no record of a
text is written once an administrator was answered that the type takes none, and no fact is lost to the choice. A typed write's stage asks
neither: its door admitted it.

**A record goes under the type that its text was read under.** The catalogue that the stage reads gives each type's id, which no prompt
shows, and the insert compares it, under the row's lock, with the id of the version that bears the name then (`readUnder` in
`insertRecords`): one that differs, or a version that is there no more, is a type withdrawn by a deletion, its name perhaps taken again by a
type of another contract, and the stage chooses its types again (`CatalogMoved`, `withdrawn`). The keys of the records to their types would
not say it: they are checked at the commit alone, and the new type's row passes for the old one's. A type that the stage itself inserts in
that transaction is its own, and has no id to compare; a base type that another stage wrote first is the base vocabulary's all the same.

A third stage pays for its model's calls and its maskings before its single commit. It reads at most `MAX_RECORD_SECTIONS` (8) sections,
each asked for whole, in one call, for its first `PART_RECORDS` (25) records: one that states fewer is read in that call. An answer of as
many stops there, and what it leaves is asked for in parts, at once, each shown the section whole. `sectionParts.ts` says what is asked
for, and when:
- **what an answer that stopped leaves** (`leftBy` in `records.ts`): each line of a table and each sentence of prose past where it stood, the
  earlier of its last two records, since one may look ahead; and what its last record rests on, which may state more: its statement is told,
  not to be given again. What it passed over on the way too, where records rest on a third of the text it went through (`STATED_SHARE`):
  where less does, as in a manual most of whose sentences are no fact, one passed over is as the others are, and the model, asked for it
  again, makes a record of it all the same. A line that its passage says more than once is left as well, for a record of it does not say
  which was read; and the whole part, where no record rests on words of it. In as many parts as the records to come are likely to fill,
  seven tenths of an answer each (`PART_LIKELY`), by what each line and each sentence gave so far, and in eight at the most
  (`PARTS_OF_ONE`). Words that an answer stops on and that bring nothing new are given up, and told;
- **a table that an answer gave nothing of**, where its lines are more than the answer still had room for, whether it stopped or not: asked for
  a number of records, a model may leave out the table that would pass it, and go on to what follows. It is asked for on its own, once;
- **the version's bound** (`MAX_VERSION_RECORDS`, 480): each section has its share of it, and past that what the others turn out not to want;
- `PARTS_AT_ONCE` (24) calls in flight at the most, and `MOST_CALLS` (144) in all. Where the address takes the provider's cache, the first
  of several parts asked at once goes `PART_LEAD_MS` (5 s) before the others, whose prompts then begin with what the provider holds. A
  section's first call writes no cache, which one read in that call would pay for and never read;
- **a call that was cut**, or whose connection was dropped again after as long as `PART_LONGEST_PAUSE_MS` (30 s), or whose answer no JSON
  reads: its part again in smaller ones, of `CUT_CHARS` (3,000) characters or `CUT_ROWS` (20) lines of a table, two at the least, each for
  half as many records, and so on down to one line or sentence;
- **a part the provider could not take** -- a rate, an overload, a connection refused or dropped --: whole, after the wait its answer said or
  a pause that doubles, from 1 s to 30 s, for as long as the calls' time lasts. A wait past that time leaves the part unread, for another
  attempt would meet the same rate; but one longer than the stage has been reading ends the attempt, where the job has another, and the
  queue waits it;
- a part refused for good, no more.

A section's answers are one reading (`gather`). A record's words are found in its passage whatever white space stands between them, and its
evidence is the passage's own text. Two records are one where they make one statement of words that meet and either states all that the
other does: the one that states more is kept, and whose each of its values is counts by what both said. Another statement of the same words
is another fact. Words that the passage says more than once may stand at any of those places, and each record that states the same takes
the next one free, so that a sentence that stands twice states two facts and no third. What every answer says of a passage's values is
joined too (`saidTogether`), in a reading made again as well, before anything is decided (`subjectsOf`); that a value is nobody's is
believed only where the whole of its section was read. The answers are masked together once none of the section's calls is left, so that a
section is one derived write as if it had been read in one call: a later masking names 64 at the most. A records' write holds two thirds of
what the masker takes at the most (`RECORDS_WRITE_UNITS`), and one the masker has no time for is sent again in halves, the writes after it
no larger.

The calls have the attempt's time but its last `AFTER_CALLS` (15%), looked at where each begins, and the maskings, which go one at a time,
all but `AFTER_MASKINGS` (5%): an attempt writes what it read. A section none of whose text a call read is counted in the version's residue
as `unread`, and one some of whose text none did as `saturated`; the worker's line says both, and the records tool that the records are
short. What is no part's own failure ends the attempt, and nothing more is masked: a quota spent, a key refused, a tenant's stop, the
masker's failure, the job's end. So does a failure where no section gave anything: the one that another attempt may get past, where a part
met one. An attempt that fails, or runs past its job's deadline, loses what it paid, and the next pays again. Within one attempt no answer
that came is paid for twice: a stage whose catalogue alone moved keeps what it extracted, and asks again only for the records of a type
whose name another stage took, or of a version closed since whose type has a later one open (`CatalogMoved`), of the sections that held
some. One whose records were read under a type that a deletion withdrew, or that an administrator left to typed writes meanwhile, reads the
catalogue, chooses its types and reads its sections again, whole: whether it finds so as it starts again (`standsUnder` in `stageThree.ts`),
the insert finds the type gone (`CatalogMoved`, `withdrawn`), or the commit is refused by `memories_type_fk` or `memories_type_id_fk`
(23503) ([Types, records and versions](#types-records-and-versions)).

A value of a record's key that a model read in a text is written as the text writes it. Where a pair of brackets or of quotation marks stands
about the whole of a reference, or the mark that closes its sentence after it (`keyName.ts`: an identity's tag, or letters and a number), the
record takes the writing without them if the project holds a unit of its type under that one and none under its own: looked for once every
section has answered, in one statement, a probe of `memories_unit_words_idx` a key (`keysHeld` in `writtenKeys.ts`), and in none where no
key has such marks.

### The masked registry and the codes of raise_gb

The masked registry holds no clear and no key (`services/core/src/schema/masking-registry.ts`):
- `core.entity_identity`, a project's, holds an identity's class, its type and a commitment that tells two canonicals of one 64-bit id
  apart; it holds no ciphertext. A name read off a card's line alone, or minted of its parts, is held in part (`parts_only`), and its
  first whole reading gives it its type (`promotion` in `services/core/src/repositories/registryWrite.ts`). The rows written before keep
  the type they were written with, so a read by a name's tag looks for its id under each type a name takes (`nameTags.ts`), and an
  erasure asks here whether a place that a record names beside her is a person or an organization, for whose sake the record stays
  (`subjectsAsPlaces` in `storeErasure.ts`);
- `core.entity_values`, a Space's, holds the canonical alone, sealed under the Space's epoch key;
- a write's Tier 3 values and the forms to show are one dictionary in `core.family_tier3_dictionaries`, 1 to 151 `gbc/1` pieces of at most
  18,000 bytes (`DICTIONARY_PIECES_MAX`, `DICTIONARY_BLOB_MAX_BYTES`), under the namespace the write reserved in `core.tier3_namespaces`,
  unique in its project, so that a duplicate refuses the reserving statement whole. The write's commit inserts the pieces once, and a
  duplicate piece is refused (`family_tier3_dictionaries_pk`); an erasure's reseal alone replaces them, holding them meanwhile
  (`holdDictionary`, `replaceDictionary` in `erasureMaterial.ts`).

Every memory row names its write's namespace (`memories.tier3_ns`). A dictionary lives while a row names its namespace: it cascades with
the namespace, and the rows' deferred keys -- `memories_tier3_ns_fk`, `passages_tier3_ns_fk`, `documents_brief_ns_fk`,
`conversation_messages_tier3_ns_fk`, `NO ACTION` -- fail at COMMIT a retirement of a namespace a row still names. The core stores each blob
opaque, beside the columns its associated data is rebuilt from, and reads no more of it than the epoch in its header.

The registry's writes refuse with `raise_gb`:

| Code | Raised when | Answered |
| --- | --- | --- |
| `GB001` | an identity's id is claimed under another commitment | `entity_collision` |
| `GB002` | the registry holds another type than the job's map | the stage reads the map again and retries |
| `GB003` | a ciphertext is under another epoch than the Space's current one | `409 stale_epoch`, the current epoch in its hint |
| `GB004` | an identity the registry does not hold is named | the writer's error |

## Types, records and versions

A project's catalogue of types is `core.record_types`, a row a version: its primary key is `(project_id, type_name, version)`, its id
`type_id` (`typ_` and 24 lowercase hex, unique with the version by `record_types_id_uq`), its origin `standard`, `auto` or `declared`, its
state `open` or `closed`, and whether typed writes alone fill its type, `typed_writes_only`. A type's contract -- its fields, its unit's
key, its subject, its succession, its personal values, its period -- is held by `record_types_contract_chk`, which calls
`core.type_contract_ok`, the rendering of `services/core/src/catalog/contractRule.ts`; the schema step holds a proposed type to the same
rule (`contractFault.ts`), and `contractRule.test.ts` and gate 13's `type-contract.sql` hold both to `contract-vectors.json`. The base
vocabulary is ten types aligned to schema.org (`services/core/src/catalog/base-vocabulary.json`), which a project's catalogue starts from.

| Origin | Written by | Its id |
| --- | --- | --- |
| `standard` | a third stage, seeding a type of the base vocabulary; a version another stage wrote first is left as it is | the column's default, at the insert of the first version |
| `auto` | a third stage's schema step, at most `TYPES_A_WRITER_CREATES` (20) a writer, its creator in `created_by_kind`, `created_by`, `created_by_document`, `created_by_class` | the column's default |
| `declared` | an administrator, through `declareType` (`POST /v1/projects/{projectId}/types`) | minted by the route (`mintTypeId`) |

`declareType` is the one door that declares a type or a type's next version: the CLI and both SDKs reach it, no MCP server serves it, and
it is the one caller of `declareVersion` (`services/core/src/repositories/typeDeclarations.ts`). The route, not the repository, refuses a base
type's name, whether or not the catalogue holds that type yet, and a version of a type whose newest version is standard: `409
type_name_taken` for a new type, `409 type_not_declarable` for a version by a type's id (`services/core/src/http/typeRoutes.ts`). A new door
that declares types keeps both refusals. `declareVersion` writes a version only where the type stands as the declaration's first statement
read it: a version 1 whose name no type holds, or a later one whose predecessor is still the newest of its id. The database does not hold
a later version to its first's id, unit key, subject or succession: that writer does.

**Who fills a type is the type's, and no version's.** Every version of a type's id holds the one value of `typed_writes_only`, so that whoever
reads a version reads the type's: the stage that chooses its types, the one that commits under a version read minutes before, the list, the
agent's first context. The database does not hold the versions to one another: their two writers do. `declareVersion` gives a version what the
declaration says, and then gives it to the versions before, or with nothing said what the newest holds; `setTypeWriters` (`closeType` with
`typedWritesOnly`, and a declaration asked again that gives it) writes them all. The two take turns on the type's advisory lock (`typeLock`),
and each reads the type after it, so that a version declared as the choice changes is left with the choice that came last. And a choice that
a request gives always comes to that lock, where it is compared with the one that stands then: a declaration read the type before its
masker's call, which another administrator's change may pass meanwhile. Where it stands so already, neither a row nor an audit line is
written; where the type has a newer version by then, a declaration asked again is answered `409 type_moved`, as any is. One asked again with
no choice is one read, and no write. It is false for every type of the base vocabulary
(`record_types_typed_writes_only_chk`), and the route refuses it for a type whose newest version no administrator declared. It stands in no
contract: a third value of `state` would be read as closed by whoever knows two, and a closed type takes no typed write. Each change has its
act in the audit log, `type_closed_to_texts` or `type_open_to_texts`, by the type's id.

Before any statement, `declareType` holds the declared contract to the same rule (`contractFault.ts`) and refuses the first part it fails,
in the rule's order, `400 invalid_request`: its issue `contract_fault` at the body's member that holds the part (`PART_MEMBERS`), its
detail what that whole part requires (`partRequires`). The detail's words are made once, at load, from the rule's own steps
(`services/core/src/catalog/contractWords.ts`), so that a form of the rule with no words there fails the core's start, never a
refusal; `contractWords.test.ts` holds them to the rule.

Then the masker reads the type's names and texts, in one call (`services/masker/src/calls/typeMask.ts`). Beside each text masked it answers
what it read in them as a name or a value, `read`: which text, as what, and from where to where in the text as it was sent, or which name
of a list (`packages/masker-wire/src/typeReadings.ts`). A type that holds any is `422 type_holds_data`, an issue for each, said in code
points and never by the words (`packages/surface/src/heldWords.ts`; `heldIssues`, `services/core/src/http/typeRoutes.ts`).

A record is a row of `core.memories`, its id of the core's reserved form (`recordMemoryId`, [the formats](formats.md)). It names its type by
name and version (`memories_type_fk`) and by id and version (`memories_type_id_fk`), both deferred to COMMIT, so that a project's deletion
takes the catalogue and the records in one statement whichever cascade runs first. The stage writes the id by a sub-select of the type's
row; the database admits a record of no id (`memories_type_version_chk` holds an id to its form and to a version, and asks none), so a typed
write writes it too.

A document's deletion locks, in their ids' order, every automatic version its documents' records name, whichever document created it,
beside those born of its documents (`createdBy` in `createdTypes.ts`). Under that lock it withdraws each automatic version no record
names whose creator's document is gone (`withdrawUnnamed`), and keeps for its contract one another document's record names, without the
text the taken documents gave it. A version an administrator declared is never locked or withdrawn.

`core.vocabulary_units` holds the phrases the catalogue counts, and with a typed write's the entries of its records' keys
([the entries](formats/tags.md#the-vocabularys-entries)), the lines that show these uncounted beside them. An erasure that rewrites a unit's
texts drops those entries and counts the lines (`unitRewritten`, `services/core/src/repositories/storeErasure.ts`). A unit leaves the counts
only when its row is deleted: the deferred trigger `core.vocabulary_counted` counts it out at the commit, and a record's delete takes its
unit through `vocabulary_units_record_fk`. A writer that tombstones a record instead of deleting it removes the record's unit in the same
commit, as a profile change's withholding does (`withholdingParts` in `documentStages.ts`): a unit left behind keeps phrases in a reader's
view that no row the reader may read shows.

The search reads what stands in a unit through its front: `core.unit_front` forms a unit's front in one call, from the sources alone, and
the search marks its rows' records, and reads what displaces them and what stands beside them, by a subquery each unit and one call each
unit (`standingsOf`, `displacementsOf` in `storeReads.ts`), as the records tool forms a page's. For a model that reads the rows, the same
call says which of their values no longer hold (`toldIn`). Of a unit of which someone said an end, a day to come or a mistake, one call more,
of the fields, by name, from the first those words speak of to the last, all of them where one speaks of the whole, says where each statement
stands in each field and what closed it there. A second round of the same reading forms the units of the facts that the words displacing a
row state and none of the rows' records is of. What a model's page of units says beside the records its rows name may ask the kernel again
([What an answer goes with](request-path.md#what-an-answer-goes-with)).

## Locks and their order

**A write's facts.** The facts a write is decided on lock their rows in one order: the project, the administrator's grant, the Space, then
the membership, `FOR SHARE` in the commit's transaction (`readSpaceWriteFacts`). A writer that changes more than one of these rows locks them
in the same order -- a Space's rekey before the membership it tombstones --, or it deadlocks with a write reading its facts. A minting of a
wrap locks the same project's or Space's row `FOR NO KEY UPDATE`, which waits on, and holds up, a commit that reads it `FOR SHARE` for the
minting's short transaction.

**A member.** A member's removal waits for any write of that member whose commit holds the membership `FOR SHARE` (`removeMember` in
`people.ts`), and an add of the member waits the same way. Each waits behind its caller's own lock, taken shared (`callerAgain` in
`administration.ts`). Until that commit ends, or the statement's bound passes, the caller's logout waits, and so does any killer of the
caller, along with whatever takes their lock behind that killer, their sign-in included. An add that waits at a person's account
(`core.users`) while another transaction writes it for the first time holds them the same way.

**Keys.** A killer locks a subject's keys, or an app's, in their ids' order (`killStatement`, `revokeHeldKeysStatement` in `delegation.ts`;
`deleteApp` in `apps.ts`). An adoption of a key that is not its lineage's first holds that key, then takes the lineage's first key through its
heir's `api_keys_lineage_fk`: run side by side, the two can deadlock, and Postgres ends one with 40P01, a transient failure answered 503
`unavailable`. The revocation of a key's lineage locks its keys `FOR NO KEY UPDATE` in their ids' order, which an heir's key share does not
wait on: if a delegation of the lineage commits while the revocation waits, the revocation writes nothing (`revokeKeyStatement`, `moved`),
and asked again it ends the heir.

An app's removal revokes the keys its statement's snapshot sees. A key issued, rotated or adopted while the removal waited commits after
it, with `revoked_at` NULL, and holds nowhere all the same: a key holds by one predicate every read takes whole (`keyHolds` in `apiKeys.ts`)
-- not revoked, not ended at the instant, its project live, its app live (`appLive`), its holder not barred, and its holder the project's
owner or an administrator by a grant given no later than the key. Every statement that hands a key back reads its revocation as the earlier
of its row's and its app's removal, counting the removal no earlier than the key's creation (`KEY_JSON` in `delegation.ts`). A reader of
`core.api_keys` reads a key's end through `KEY_JSON`, never through `revoked_at` alone.

**The logout's clock and epochs.** Every mint of a person's credential on the identity provider's word reads the logout clock before the
provider is asked (`logoutOrder` in `logoutEpoch.ts`): the exchange in the identity port's `beforeAsking` step, the authorization server's
flow in its INSERT (`logout_order`, which its code copies), the edge's admission into its ticket (`lo`). Each mint compares that order with
the subject's epoch in `core.logout_epochs`, behind the subject's lock (`begunBeforeKill`), and the edge's enqueue reads the epoch's row `FOR
SHARE`. Every kill advances the clock and raises the epoch in one step (`closeFamiliesOfSubject` in `authorizationServer.ts`), so an attempt
begun before a kill whose commit it never saw mints nothing. The clock is the one row of `core.logout_clock`, not a sequence, because a
sequence can hand a value out again after a crash. No statement lowers an epoch, the clock's row is never deleted, and an epoch goes only
with its subject's account erasure. An identity port that asks the provider without calling `beforeAsking` makes the mint throw, and nothing
is minted (`services/core/src/session/mint.ts`). The killers' census holds every write of both tables ([the request's path](request-path.md)).

**Deletions and erasures.** Every deletion and a person's erasure take the rows two of them may share in one order, so that none waits on
another in a circle:
1. the Space's deletion counter, alone in its statement (`counterMoved` in `derivedAnswers.ts`); for a person's erasure, the project's
   erasure mark;
2. the documents, in their ids' order, with the documents bound to them;
3. the catalogue's versions, in their ids' order;
4. every row of the threads it writes, as one set in their places' order;
5. the project's row of the identity steps;
6. last, the upkeep's rows.

Where two CTEs of one statement must lock in that order, the later one reads the earlier one's rows, or a count of them, so that the SQL
states the dependence (`upkeepAsk` and its `after` in `upkeep.ts`). A chat turn reads the counter in its first statement and holds it `FOR
SHARE NOWAIT` in its write, so a turn in flight writes nothing a deletion took, and answers 503 instead (`turnHeadPart` in
`maskedIngest.ts`). `services/core/src/repositories/derivedDeletions.test.ts` holds each pair in both orders.

**Automatic types.** Because a deletion locks every automatic version its records name, deletions of documents naming one automatic type run
one after the other; a third stage writing a record of it waits for each at the statement that inserts its first records and, where the
deletion withdrew the type, reads its catalogue again and chooses or creates again; a turn resting on it is refused while one runs (`FOR KEY
SHARE NOWAIT`, 55P03). A stage holds the types of the records that a text gave it `FOR SHARE`, from the statement that inserts the first of
them to its commit, in their ids' order, as a deletion locks them: neither waits for the other in a circle.

**Who fills a type, and a version's state.** An administrator who closes a version, or says who fills a type, by itself or with its next
version, locks its rows `FOR UPDATE`, in the order of their numbers, compares them as they are once locked, and so waits for each stage that
is committing records of it: those are written before the answer. A stage that comes to its records meanwhile waits for the administrator's
commit, and reads what it wrote. The rows are locked behind the caller's own lock and, for a declaration and a change of who fills the type,
behind the type's (`typeLock` in `typeDeclarations.ts`), which no stage takes.

**A reseal.** An erasure's reseal of a write locks the write's dictionary pieces in their order across its masker's call (`holdDictionary`),
and inserting its new pieces needs the write's row (`replaceDictionary`). A deletion that retires the write holds that row and takes the
pieces through its cascades (`NAMESPACE_CASCADES` in `documentStages.ts`) in the order its plan reads them. The two can deadlock whatever
that order: Postgres breaks it, and the one rolled back runs again.

**Closing grants.** A closing grant's creation holds each writer to an app of the project not removed or to a key's lineage, and its scope to
a type of the catalogue or a live Space, in its one statement, locking none of their rows (`closingGrants.ts`). A removal committed
meanwhile leaves the grant naming a removed app or a deleted Space, whose purge then takes it; a withdrawn type leaves it naming none. The
read that applies a grant reads its writers against what stands.

## Deletion and erasure

**The mark and the line.** Every writer of a person's rows -- her identities and their classes, the sealed values and dictionaries, a
document's text in every store, a chat's thread -- holds its project's erasure mark (`core.erasure_marks`) `FOR SHARE` before any row it
writes, and compares it with the mark it read before the masking (`erasureMarkHeld` in `sealedIngestFacts.ts`). Those writers are a page's
route, a chat turn's write, each stage, an identity step's slice and the classes' operations, and a person's request; a veto and an unmerge
hold the mark alone (`FOR NO KEY UPDATE`). An erasure moves the mark first and holds it to its end. A writer whose mark moved writes
nothing, and a stage then reads and generates again: no text masked before an erasure is written after it.

The worker's writers -- a stage's transition and commit, a slice of the identity step -- first take the project's erasures' line shared
(`erasureLine`), an advisory lock granted in the order asked, which an erasure takes whole and no request takes. A person's requests and an
administrator's vetoes stand outside the line and hold the mark's row instead, within a request's life of 21 s (`REQUEST_LIFE_MS`): an
erasure's move waits for them, requests that overlap with no gap hold it to their 20 s statement bound, and the erasure is tried again after
its pause, 5 s doubling to 10 minutes (`ERASURE_PAUSE_MS` in `services/core/src/worker/erasureRunner.ts`). A writer that also takes the
project's lock of identities takes the mark first (`markThenLock` in `identityGenerations.ts`), as an erasure does, so the two neither cross
nor deadlock.

`tools/census/writerCensus.test.ts` declares every function that writes a person's rows (`TABLES`), each with the barrier that holds it
against her erasure, from a closed set (`BARRIERS`): a page's route, a chat turn, a stage, the erasure itself, the transaction of the units
`core.vocabulary_counted` counts, an identity step's slice, the classes, a person's request, a purge's keeping, an administrator's
declaration, or nothing of a person written. A writer added and not declared is red, and so is a file that is not a module, not the SQL of
`services/core/db/` and not data or prose where it names the schema `core` or a database client, unless the census leaves it out by name
with its reason.

**What a deletion settles.** A write reads the memory it replaces with no lock. A deletion of memories settles, after its commit and in a
statement of its own, what a write bound to them in its flight (`bindingsSettled` in `storeErasure.ts`), clearing the binding on the
documents and jobs that name them. It cannot see a job whose write has not committed, because that would ask a lock on the write's path that
deadlocks with the deletion: such a job keeps the memory's id until its first stage clears it or the jobs' sweep takes it, and the write
asked again answers `unbound`. A Space's purge and an end user's deletion settle nothing: each waits a kept period after its mark, longer
than any write admitted before it lives (`DELETION_KEPT_MS`, 120 s, in `deletions.ts`; `END_USER_KEPT_MS`, 232 s, in
`services/core/src/worker/deletionRunner.ts`).

**A writer's conversations.** What a writer wrote -- an end user's at her deletion, a person's by her account at her erasure -- goes a
part at a time (`writerRows.ts`). Her conversations go a Space at a time, its deletion counter moved first: each lot locked
`FOR KEY SHARE`, then its messages, no more than the lot's size, through the walk that retires every answer resting on them (`walkOf` in
`derivedAnswers.ts`), the identities they named added to the day's batch. A conversation is deleted only once none of its messages is
left: a lot that met messages a Space's purge took first takes fewer than its size while others of its threads lie past it, and the next
lot takes those through the walk, never the conversation's cascade, which would take them without it (`derivedDeletions.test.ts`).

**A Space's purge keeps names.** A purge's step that deletes a name's last value (`takeSpaceValues` in `erasureMaterial.ts`) has the masker
seal that name's canonical past the Space while a key of it stands among the project's texts' keys or it stands in clear in an
administrator's text, and a check lets it go once neither holds it (`checkKept`). The keeping holds its project's erasure mark alone, in the
line whole (`keptHeld`), while it reads the keys and texts that may let a name go: a step only where its values hold a name's last value, a
check only for the names its first reading, under no hold, found held by nothing. Meanwhile the project's writes, stages and identity-step
slices wait, and a person's request is refused at once (55P03), as during an erasure; a slow masker lengthens the hold by its calls. Every
deletion that takes a key of the project's texts, or rewrites an administrator's text, counts itself on the project's row of
`core.identity_steps` (`deletions`), inside a statement it makes anyway, and the check goes by that count (`stepAsks.ts`): a new deletion
that takes such a key counts it too.

**An administrator's text.** An erasure that finds an administrator's text holding her reads the project's names in clear in lots, by their
erasure keys alone (`othersAmong`), and hands them to the masker in an operation of its own (`erasure.others`), in parts of at most
`STEP_PART_BYTES` (1 MiB), so that another's whole name holding hers stays whole and a project of any size ends. A rewrite beside more names
than a part holds asks each text beside none first, then beside the names its reading answers (`narrowedOthers`). An erasure no
administrator's text held reads none of them.

**The day's batch.** The identities a deletion leaves with none of the rows it took join their project's day's batch
(`core.retiring_identities`), which the deletions' runner serves in parts of `MAX_ERASURE_IDENTITIES` (257), each one erasure of identities
(`servePart` in `identityRetirement.ts`, `eraseIdentities` in `identityClasses.ts`) that moves the project's mark, so that the project's jobs
in flight are made again once a part. A candidate is tested as a person's erasure tests her, by its tags and the erasure keys of its name
in the stores' rows (`holdsPerson`), never by a piece key, which every name holding that word shares; one whose canonical a purge kept, or
that a page's URL writing stands for, is kept (`heldElsewhere`). A name only a piece key holds stays held by its kept canonical until a
check finds it held by nothing, which adds it to the batch (`checkKept`). A retired identity has its audit lines' ids and its release
lines' tags written `[REDACTED]`, its classes, names and archives' rows taken, and its requests' identity cleared.

After a part that retired identities, the runner tells the masker to forget its project (`erasureForget`), which puts down the project's
identity-step lease and aborts a slice in flight: the identity runner counts that slice a failure, puts it off for its pause
(`IDENTITY_PAUSE_MS`, 2 s doubling to 10 minutes) and serves it then, so nothing is lost. A project is told again no sooner than a lease's
length (`TOLD_AGAIN_MS`).

**The upkeep.** Once a deletion or a person's erasure commits, the worker vacuums and analyses each table whose rows it took or rewrote,
its indexes cleaned, and first rebuilds the words' index of each Space whose partitions it touched, so that no index entry and no word keeps
what it took (`core.upkeep_asks`, `upkeep.ts`). No statistic does either, for `ANALYZE` samples no column that holds what somebody wrote or
whoever wrote it ([Columns](#columns)); a table left with no row keeps the last sample of its others, ids, digests, counts and instants, since
an `ANALYZE` of an empty table writes none.

A B-tree's inner pages and the bounds of its leaves copy keys that no vacuum takes, and only a rebuild does: so where a deletion took whoever
wrote for good -- an account by its erasure, an app's end user by their own deletion or by their project's --, the worker also rebuilds each index
whose key may hold such a writer, of the tables that deletion took rows from (`writerIndexes.ts`, `indexRebuild.ts`). Which those are is read
off the columns' declarations ([Columns](#columns)) and the catalog. A document's deletion asks none, its writer being there.

- **In rounds, one a day at the most**, for a round reads and writes each of those indexes whole (`beginRound`, `ROUND_MS`). One begins at the
  first such deletion, or a day after the last began, once the tables of every such deletion asked by then are asked for their vacuums, and
  serves them all; a deletion that comes while it runs is the next one's. So an identifier stays in an index's file for a day and a round's own
  length at the most, where nothing holds the round up. A round is a row an index among the asks, gone once that index is rebuilt, and a row a
  writer, which counts the deletions that a round has begun for and says when the next may begin, all written in one transaction: a worker that
  ends loses no round and begins no other. An instant that only a clock gone wrong can have set, more than two days ahead, holds none.
- **What another release took is among them.** How many such deletions there have been is read off the asks of their roots, which every release
  counts: so those of a release that rebuilds nothing, before this one or beside it, have their round. Two releases may share the steps of a
  project's deletion, and the one that ends it is not told who took its end users: so each such deletion counts, whether the project had one or
  none. A release that rebuilds nothing takes for a table each row asked more than it is served, whatever its kind: an index's row and a writer's
  say as many served as asked (`upkeep_asks_round_chk`), and only whoever rebuilt an index says that it is.
- **How one is rebuilt.** `REINDEX INDEX CONCURRENTLY`, beside which the table's writes go on. While it runs on a unique index, Postgres may end an
  `INSERT … ON CONFLICT` that meets another of the same key in a unique violation, of that index or of the one being made: nothing was
  written and the other has committed, so the client sends the statement again, once, or the transaction that held it is tried again
  (`conflictOfARebuild` in `packages/db`, `triedAgain` in `postgresError.ts`).
- **One at a time.** Two rebuilds of one table's indexes can end one another in a deadlock, so the whole database claims one index at a
  time. A rebuild waits, as it runs, for each transaction that holds its table or an older snapshot. Those there as it is claimed are waited for
  before it begins, five seconds at most, past which it is put off with nothing made; one that comes later is waited for 15 minutes, or a
  minute where a Space's making waits for the table too, and one that outlasts them cuts the rebuild short.
- **One cut short**, by that wait, its session's end or a full disk, leaves an invalid index beside, `<index>_ccnew` or `<index>_ccold`: no
  read is given it, the table's writes keep it up, and it may hold what the rebuild was to take. The next rebuild on that table drops it first
  (`leftoversDropped` in `indexRebuild.ts`). The service owns no table, so a function of the installer's does it,
  `core.index_leftover_dropped`: an index of `core` that is invalid and named so, and no other, nor one whose rebuild still runs, which holds
  the table in the mode that the function asks for first, waiting for nobody. A drop wants the table alone: it waits for whoever is at it half a
  second at most, those who come after behind it. Refused, the index is put off with it, and both are tried again until it is gone.
- **What is left.** A GIN keeps every value it ever held until it is rebuilt, and an index of identities' handles keeps handles in its
  bounds as another does: after a person's erasure their tag may stay there, a code that no row, registry or dictionary of the project gives
  a name any more. And where a record type's name held a person's in clear, which their erasure changes, the bounds of the indexes by that
  name may keep it as it was: no round takes it, but a rebuild by hand.

A deletion asks the upkeep in its last statement (`upkeepAsk`). The identity step's
publication asks the upkeep of each of its archives -- `core.identity_judgments`, `core.identity_proposals`, `core.identity_keys` -- that
it took rows out of, and of no other, the counts read off the DELETE it makes anyway (`identitySteps.ts`). Whatever made the rows stale,
the ask is the same and carries no cause; it goes in the transaction's last statement, so that the asks' rows, which every project
shares, are held only to its commit.

## Where a statement reads more than it returns

Each of these reads more rows than it returns, a cost the code accepts:

| Statement | What it reads | Why |
| --- | --- | --- |
| a kill's first statement and an erased account's end (`closeFamiliesOfSubject`, `deleteGrantsOfSubject`) | every flow `core.oauth_authorizations` holds | its indexes are by state, consent token and end, none by subject; no other subject's kill waits behind it, the clock's tick standing in the second statement, and the subject's own mints and enqueues wait behind its exclusive lock |
| a step of a Space's purge (`spaceStep` in `deletions.ts`) | the project's other Spaces' documents, while it finds the Space's first by id | no index orders one Space's documents by id (`documents_pk` is by project and id, `documents_cluster_idx` by project and Space); it costs more as the project grows |
| the check of `memories_type_fk` and `memories_type_id_fk` at a type's withdrawal | the project's records | no full index of `core.memories` leads with the type's id; only a withdrawal pays it |
| `core.unit_front` (`services/core/db/unit_front.sql`) | pairs of one field's statements | a correction naming no wrong value, the later word's closings, the covered periods and the rounds of corrections compare pairs, so the cost grows with the square of one field's statements; a correction naming a wrong value reads that value's statements alone |
| the documents read only in part for their records, or not at all since a type was refused, which the records tool says on a set's first page and on its last, of a type that texts fill (`notReadWhole` in `storeReads.ts`) | those of the read's Spaces that the reader may not read, or that the read's writers, source or days leave out | `documents_not_read_whole_idx` holds them by Space and no other document, so that the read costs nothing where there is none; but it knows no reader. Each found is held to the rule, some 6 us, up to the first that it allows past `NOT_WHOLE_COUNTED` (1,000) |
| a front of the records tool (`readUnitPage`, `frontOfUnit` in `storeReads.ts`) | the records of every Space its identities' tags find, dropping those the read rule refuses | the walk weighs each unit by the records the reader may read, so no count, bound or page size tells of a record the reader may not read; a type whose identities' records are mostly another writer's costs its pages more than they weigh |
