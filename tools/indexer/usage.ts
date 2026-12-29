// The index explains itself, and the explanation cannot rot — because it is not prose.
//
// Every named query below is executable, carries the arguments that make it
// executable, and is re-run by `./tools/codemap verify` in CI (gate 6) against the
// `example_output` committed with it. A query that stops working, or starts answering
// something else, fails the build exactly like a test.
//
// The constraint that decides whether any of this gets used: ASKING THE INDEX MUST BE
// EASIER THAN GREPPING. If it is not, an agent greps, and the index dies of disuse.
// That is why there are few queries with names, not SQL to write each time.

export type Usage = {
    name: string;
    question: string;
    params: string[];
    example: string[];
    sql: string;
    notes: string;
};

export const USAGE: Usage[] = [
    {
        name: 'owns',
        question: 'Which module declares this table, and which service ships it?',
        params: ['table'],
        example: ['memories'],
        sql: `SELECT ta."table", ta.module, ta.line, m.service, m.owner
              FROM table_access ta JOIN module m ON m.path = ta.module
              WHERE ta."table" = :table AND ta.mode = 'define'
              ORDER BY ta.module`,
        notes: 'One row is the healthy answer; the every-table-defined-once invariant asserts it',
    },
    {
        name: 'who-writes',
        question: 'Which modules write this table?',
        params: ['table'],
        example: ['memories'],
        sql: `SELECT module, mode, file, line FROM table_access
              WHERE "table" = :table AND mode IN ('write', 'unknown')
              ORDER BY module, line`,
        notes: 'one row per writing statement, at the line of its insert, update or delete. mode=unknown '
            + 'rows are reached-but-unresolved and are included on purpose, so a reach whose mode is not '
            + 'resolved is not left out. A form the header of tools/indexer/tables.ts lists as unseen '
            + 'gives no row at all, and there the answer under-reports',
    },
    {
        name: 'who-reads',
        question: 'Which modules read this table?',
        params: ['table'],
        example: ['memories'],
        sql: `SELECT module, mode, file, line FROM table_access
              WHERE "table" = :table AND mode IN ('read', 'unknown')
              ORDER BY module, line`,
        notes: 'complement of who-writes, same treatment of mode=unknown',
    },
    {
        name: 'tables',
        question: 'Which tables does a service own?',
        params: ['service'],
        example: ['core'],
        sql: `SELECT COUNT(*) AS tables, m.service
              FROM table_access ta JOIN module m ON m.path = ta.module
              WHERE ta.mode = 'define' AND m.service = :service
              GROUP BY m.service`,
        notes: 'The day-one deployable count as a query: core owns the schema, masker owns nothing',
    },
    {
        name: 'impact',
        question: 'If I change this file, what else must I check?',
        params: ['module'],
        example: ['tools/indexer/emit.ts'],
        sql: `WITH RECURSIVE up(m, depth) AS (
                SELECT :module, 0
                UNION
                SELECT e.from_module, up.depth + 1 FROM edge e JOIN up ON e.to_module = up.m
                WHERE up.depth < 4
              )
              SELECT up.m AS module, MIN(up.depth) AS hops, mo.service, mo.layer, mo.owner, mo.is_test
              FROM up JOIN module mo ON mo.path = up.m
              WHERE up.depth > 0
              GROUP BY up.m ORDER BY hops, module`,
        notes: 'transitive importers up to 4 hops; is_test=1 rows are the suites that would go red',
    },
    {
        name: 'tests-for',
        question: 'What proves this module works?',
        params: ['module'],
        example: ['tools/english/check.ts'],
        sql: `SELECT test_file, kind FROM test_covers WHERE module = :module ORDER BY kind, test_file`,
        notes: 'kind=lesson means the test was written because something broke; add the @lesson marker '
            + 'to the test file when a finding becomes a test',
    },
    {
        name: 'owner',
        question: 'Who owns this module — can I write here?',
        params: ['module'],
        example: ['services/core/src/schema/core-hierarchy.ts'],
        sql: `SELECT path, service, layer, owner, loc, is_test FROM module WHERE path = :module`,
        notes: 'owner is a shared-kernel bucket when the module is in one, else service/layer. Two '
            + 'agents must never hold a writable path in common. loc is LINES OF TEXT, equal to '
            + 'wc -l on a newline-terminated file, with an unterminated final line still counted '
            + 'and 0 for an empty file; it is NOT a code measure: comment and blank lines count '
            + 'like any other, so two modules can rank one way by loc and the other way by code '
            + 'lines',
    },
];

export type Check = { id: string; statement: string; sql: string };

/**
 * Prose with a runnable check attached, each a claim about this repository that an agent would
 * otherwise have to take on trust. Several hold of ZERO rows, and that is the point: a declared
 * zero with a check is a tripwire; a declared zero without one is a sentence nothing keeps true.
 */
export const CHECKS: Check[] = [
    {
        id: 'no-absolute-paths',
        statement: 'No module path is absolute, so the manifests are machine-independent',
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got FROM module WHERE path LIKE '/%'`,
    },
    {
        id: 'every-module-has-a-service',
        statement: 'Every scanned module is assigned to a service, so a new top-level directory '
            + 'cannot enter unclassified',
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got FROM module WHERE service = 'unassigned'`,
    },
    {
        id: 'every-table-defined-once',
        statement: 'Every table is declared by exactly one module: one table, one home',
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got FROM (
                SELECT "table" FROM table_access WHERE mode = 'define'
                GROUP BY "table" HAVING COUNT(DISTINCT module) > 1)`,
    },
    {
        id: 'one-schema-owner',
        statement: 'Exactly one service declares tables, and it is core. This is the day-one '
            + 'deployable count in falsifiable form',
        sql: `SELECT (COUNT(*) = 1 AND MIN(service) = 'core') AS ok, COUNT(*) AS got FROM (
                SELECT DISTINCT m.service AS service
                FROM table_access ta JOIN module m ON m.path = ta.module
                WHERE ta.mode = 'define')`,
    },
    {
        id: 'masker-owns-no-table',
        statement: 'masker touches no table at any mode. Its boundary is the absence of a GRANT, '
            + 'and this is the same absence stated where it can be checked',
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got
              FROM table_access WHERE module LIKE 'services/masker/%'`,
    },
    {
        id: 'access-mode-is-resolved',
        statement: 'No table is reached through a table symbol from outside a schema module without '
            + 'read-vs-write resolved, save in the forms the header of tools/indexer/tables.ts lists '
            + 'as unseen. When this fails, the fix is to teach tools/indexer/tables.ts the query form '
            + 'it just met',
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got FROM table_access WHERE mode = 'unknown'`,
    },
    {
        id: 'kernel-authorization-single-copy',
        statement: 'No name the kernel-authorization package exports is declared again outside it. '
            + 'One copy, never copy-paste: a duplicated authorization rule is the most direct way '
            + 'to produce a hole. The names are read off this index, not listed here: every '
            + 'exported declaration of a non-test module under packages/kernel-authorization/src/, '
            + 'functions, types and constants alike, decideSpaceWrite and isReservedFieldName '
            + 'among them, so a predicate added to the package is watched from the regeneration '
            + 'that indexes it. Three names no module of this repository declares stay reserved as well, canReadMemory, '
            + 'allowsSharedMemory and isPersonalFact: a rule of who may read a memory, or of whether a fact is its reader\'s '
            + 'own, declared under any of them outside the package is a copy, and is refused too. One rule has a second '
            + 'evaluation outside the package on purpose, the read rule as SQL, written once in '
            + 'services/core/src/repositories/readRule.ts and spread into the five '
            + 'reads of the stores of the ingest by document, services/core/src/repositories/storeReads.ts; '
            + 'services/core/src/repositories/storeReadRule.test.ts and the suites its head names, not this check, hold them to one answer. It compares '
            + 'names, not behaviour, so a copy under another name passes',
        // Derived rather than listed, because a list fixed by hand misses each predicate the
        // package comes to hold under a name the list does not have.
        // Exported only, because a private helper of the kernel is not a rule it publishes,
        // and helper names are the ones that collide by accident.
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got FROM symbol
              WHERE module NOT LIKE 'packages/kernel-authorization/%'
                AND name IN (
                    SELECT k.name FROM symbol k JOIN module m ON m.path = k.module
                    WHERE k.module LIKE 'packages/kernel-authorization/src/%'
                      AND k.exported = 1 AND m.is_test = 0
                    UNION VALUES ('canReadMemory'), ('allowsSharedMemory'), ('isPersonalFact'))`,
    },
    {
        id: 'search-reached-through-its-doors',
        statement: 'Nothing but the search\'s doors and the modules of services/core/src/repositories/ reaches the reads of the '
            + 'stores of the ingest by document, services/core/src/repositories/storeReads.ts, or the search, '
            + 'services/core/src/repositories/passageSearch.ts, by an import that runs -- its own, or through any module that has one. '
            + 'The doors are six. The sealed search\'s route, services/core/src/http/searchRoute.ts, the opened tools\' route, '
            + 'services/core/src/http/toolRoute.ts, and a chat turn\'s, services/core/src/http/turnRoute.ts, hand the search, or the search\'s tools, '
            + 'the reader and the Spaces of the one entry of the three, services/core/src/http/sealedRead.ts, which reads the gate\'s facts and decides '
            + 'them: each is a door while it imports the entry. '
            + 'The edge\'s search, services/core/src/http/edgeSearchRoutes.ts, whose admission decides the read and mints a ticket naming the '
            + 'subject and the Spaces it admitted, and whose search reads what its ticket names alone, is a door while it imports the ticket\'s '
            + 'module, services/core/src/http/admissionTicket.ts. The ingest\'s two routes hand the masked ingest\'s statement the writer\'s reader '
            + 'and the one Space their write gate admitted, which it reads the memory a write replaces under '
            + '(services/core/src/repositories/maskedIngest.ts): the sealed one, services/core/src/http/sealedIngestRoute.ts, a door while it '
            + 'imports the kernel\'s gate, which decides its first statement\'s facts, and the masked one, services/core/src/http/ingestRoute.ts, '
            + 'while it imports the ticket\'s module, whose ticket its admission minted. The entry and the edge\'s search decide by one module, '
            + 'services/core/src/http/readGate.ts, which each imports, and it the kernel\'s read gate; '
            + 'and no module takes the ticket\'s module by an import that runs but the edge\'s search, the ingest\'s admission and the '
            + 'masked ingest, services/core/src/http/edgeRoutes.ts and services/core/src/http/ingestRoute.ts, and the composition that holds '
            + 'the ticket\'s key, services/core/src/http/application.ts, suites and their fixtures (a module under a testing/ directory) aside: '
            + 'a module that took it could mint a ticket naming a read no gate admitted, which the edge\'s search would read. Both doors read '
            + 'what the scope they are handed admits, and the kernel decides every row they return '
            + 'again: a module that handed them a scope of its own making would read what no gate admitted. The search\'s tools, '
            + 'services/core/src/search/tools.ts, call the store reads and pass on the read they are handed: they are callers, not a gate, '
            + 'none of them builds a scope, and a module that reaches one of them is counted. So are four modules of the answer, each '
            + 'handed the read a door admitted -- the sealed search\'s route\'s gate, or the edge\'s search\'s ticket -- and reached through '
            + 'the doors alone: the computation\'s tool, '
            + 'services/core/src/answer/private.ts, which reads the lines of tables as rows and the writes the rows a reader may read '
            + 'name; the agent\'s tools, services/core/src/answer/tools.ts, the search\'s tools under that read and a search of the agent\'s '
            + 'words; the source of the rows an answer showed, services/core/src/answer/source.ts, read once under that read for its '
            + 'completions; and what runs an answer, services/core/src/answer/serve.ts, which reads the agent\'s first context; and the '
            + 'binding\'s door, services/core/src/http/ingestWrite.ts, which hands the statement the reader its route gives. Not '
            + 'counted, none of them builds a scope, and a module that reaches one of them is counted. Suites and their fixtures (a module '
            + 'under a testing/ directory) aside, a module of '
            + "tools/ is not counted, since it ships with no service -- gate 13 runs the service's statements as its role through one, "
            + 'tools/db/service-role.ts --, and a module of services/, packages/ or apps/ that reached them through one is counted itself; '
            + 'a module that reaches them only through a door\'s import is not, the composition and the suites\' servers among them: the walk '
            + 'stops at a door along its import alone, so that a door that re-exports the store reads or the search hands them on, and '
            + 'it and every module that takes them from it are counted -- a re-export by `export … from`, the one form the index records '
            + 'as one: a door\'s export of what it imported reads as its import -- (a walk stopping at a door along every '
            + 'edge passes a door that re-exports: tools/indexer/usageSearchReadDoors.test.ts). An import of '
            + 'types alone runs nothing and reaches nothing. It sees the imports this index records, which are not all of them: an import() '
            + 'or a require of no literal, for one, gives no edge (tools/indexer/modules.ts); and each module it starts from and each door must be one, '
            + 'or it fails rather than start from fewer. Paths are compared with GLOB, which is case-sensitive, where LIKE is not',
        sql: `WITH RECURSIVE seed(path) AS (
                VALUES ('services/core/src/repositories/storeReads.ts'), ('services/core/src/repositories/passageSearch.ts')),
              door(path) AS (VALUES ('services/core/src/http/searchRoute.ts'), ('services/core/src/http/edgeSearchRoutes.ts'), ('services/core/src/http/toolRoute.ts'),
                ('services/core/src/http/turnRoute.ts'), ('services/core/src/http/sealedIngestRoute.ts'), ('services/core/src/http/ingestRoute.ts')),
              needs(path, module) AS (VALUES ('services/core/src/http/searchRoute.ts', 'services/core/src/http/sealedRead.ts'),
                ('services/core/src/http/toolRoute.ts', 'services/core/src/http/sealedRead.ts'), ('services/core/src/http/turnRoute.ts', 'services/core/src/http/sealedRead.ts'),
                ('services/core/src/http/sealedRead.ts', 'services/core/src/http/readGate.ts'),
                ('services/core/src/http/edgeSearchRoutes.ts', 'services/core/src/http/readGate.ts'),
                ('services/core/src/http/readGate.ts', 'packages/kernel-authorization/src/index.ts'),
                ('services/core/src/http/edgeSearchRoutes.ts', 'services/core/src/http/admissionTicket.ts'),
                ('services/core/src/http/sealedIngestRoute.ts', 'packages/kernel-authorization/src/index.ts'),
                ('services/core/src/http/ingestRoute.ts', 'services/core/src/http/admissionTicket.ts')),
              reach(path) AS (SELECT path FROM seed
                UNION SELECT e.from_module FROM edge e JOIN reach r ON e.to_module = r.path
                      WHERE e.kind <> 'import-type' AND NOT (e.from_module IN (SELECT path FROM door) AND e.kind = 'import'))
              SELECT (COUNT(*) = 0 AND (SELECT COUNT(*) FROM seed s JOIN module k ON k.path = s.path) = 2
                      AND (SELECT COUNT(*) FROM door d JOIN module k ON k.path = d.path) = 6
                      AND NOT EXISTS (SELECT 1 FROM needs n WHERE NOT EXISTS (SELECT 1 FROM edge WHERE from_module = n.path
                                        AND to_module = n.module AND kind <> 'import-type'))
                      AND NOT EXISTS (SELECT 1 FROM edge e JOIN module m ON m.path = e.from_module
                                      WHERE e.to_module = 'services/core/src/http/admissionTicket.ts' AND e.kind <> 'import-type'
                                        AND m.is_test = 0 AND e.from_module NOT GLOB '*/testing/*'
                                        AND e.from_module NOT IN ('services/core/src/http/edgeSearchRoutes.ts', 'services/core/src/http/edgeRoutes.ts',
                                                                  'services/core/src/http/ingestRoute.ts', 'services/core/src/http/application.ts'))) AS ok,
                     COUNT(*) AS got
              FROM reach r JOIN module m ON m.path = r.path
              WHERE m.is_test = 0
                AND r.path NOT GLOB 'services/core/src/repositories/*'
                AND r.path NOT GLOB '*/testing/*'
                AND r.path NOT GLOB 'tools/*'
                AND r.path NOT IN ('services/core/src/search/tools.ts', 'services/core/src/answer/private.ts', 'services/core/src/answer/tools.ts',
                                   'services/core/src/answer/source.ts', 'services/core/src/answer/serve.ts', 'services/core/src/http/ingestWrite.ts')`,
    },
    {
        id: 'memories-written-by-the-erasure-or-the-stages',
        statement: 'Outside the suites, core.memories is written through its table symbol by four modules only: the erasure of the '
            + 'stores of the ingest by document, services/core/src/repositories/storeErasure.ts, in six statements, which delete a record of '
            + 'which an erased person is the only subject; write the record\'s contract, its evidence, its labels, its unit key, its '
            + 'attribution, its handles, its statement and its fields rewritten, and its anchors; clear the span of an evidence on a '
            + 'passage rewritten; rename a record of a type of the catalog an erasure renamed, and its fields with it; and rename a value of an erased '
            + 'person\'s in the records that keep it beside her, given again under a new tag of its write (givenAgain); and write [REDACTED] for a '
            + 'copy in the records of its write where the value it copies went (copiesTaken); and the '
            + 'stages\' writer of the ingest by document, services/core/src/repositories/documentStages.ts, in two statements: '
            + 'insertRecords, which writes the records of a version whole at its third stage, in the transaction of the transition that '
            + 'moved its document to that stage, each under the erasure mark and the source fingerprint that transition named '
            + '(memories_source_fk, the net; core.written_in_a_transition); and withholdingParts, the mark a change of the masking profile '
            + 'sets on the records of a version it withholds, in the administrator\'s statement (projects.ts), no person written; and the worker\'s deletion of a Space marked deleted, '
            + 'services/core/src/repositories/deletions.ts, in one statement, which deletes a batch of its records of no document once its '
            + 'documents are gone, and writes none; and a writer\'s rows taken by her namespace, services/core/src/repositories/writerRows.ts, in one, '
            + 'which deletes a batch of hers of no document once hers are gone, and writes none. A record\'s vector is no column of it but a row of its '
            + 'Space\'s partition of core.record_vectors, made of its statement and its fields: the stage writes it beside the record, '
            + 'and the erasure clears it wherever it changes either -- '
            + 'document-stores-read-by-their-reads-and-written-by-the-erasure counts those writes. Another module that writes the table, '
            + 'or a seventh write in the erasure, or a third in the stages\' writer, or a second in the deletions or in a writer\'s rows, makes this red. A write named '
            + 'only in SQL text gives this index no row (tools/indexer/tables.ts says which forms it cannot see); '
            + 'services/core/src/repositories/coreMemoriesInSqlText.test.ts holds that half, failing on SQL text that names '
            + 'core.memories in a module that ships, within the limits it lists above its first test, and on a module it cannot read. The writes no '
            + 'module makes, the foreign-key actions on core.memories -- the cascades of its passage and its Space, which delete the row --, '
            + 'change neither a statement nor fields',
        sql: `SELECT (COUNT(*) = 0
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode IN ('write', 'unknown')
                             AND module = 'services/core/src/repositories/storeErasure.ts') = 6
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode IN ('write', 'unknown')
                             AND module = 'services/core/src/repositories/documentStages.ts') = 2
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode IN ('write', 'unknown')
                             AND module = 'services/core/src/repositories/deletions.ts') = 1
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode IN ('write', 'unknown')
                             AND module = 'services/core/src/repositories/writerRows.ts') = 1) AS ok,
                     COUNT(*) AS got
              FROM table_access ta JOIN module m ON m.path = ta.module
              WHERE ta."table" = 'memories' AND ta.mode IN ('write', 'unknown') AND m.is_test = 0
                AND ta.module NOT IN ('services/core/src/repositories/storeErasure.ts', 'services/core/src/repositories/documentStages.ts',
                                      'services/core/src/repositories/deletions.ts', 'services/core/src/repositories/writerRows.ts')`,
    },
    {
        id: 'memories-read-through-the-store-reads',
        statement: 'Outside the suites, core.memories is read through its table symbol by nine modules only: '
            + 'services/core/src/repositories/storeReads.ts, in twenty-one reads, each under the read rule but two, that decide every row they return '
            + "again with the kernel and whose counts storeReadRuleTools.test.ts holds to it: what the search's tools read of records -- "
            + 'the records of a type and their counts, the roles their participants write, the records a read forms units of, each statement '
            + 'of a unit the reader may read and the counts beside a page of a type\'s units, the records that name an '
            + "identity by document, the records of each step of a graph's traversal and of the forms written as one with its start, and "
            + 'those that name its start, counted where it keeps none, in its one statement, and the nearest records, in three reads of one statement, each Space\'s branch joining its partition of core.record_vectors to its records --, '
            + 'the units of what holds, their records and each unit\'s statements, and where each record a search\'s rows or the nearest records name stands, '
            + 'the records a turn\'s rows showed beside them, read again by their addresses (besideShownAgain), and the record that closed each link '
            + 'of what displaced one, read again by its key (recordShownAgain), these two under no rule, their facts decided by the kernel alone, '
            + 'and what an agent reads of them -- the records of each type of the catalog counted, for its first context, and the statements '
            + 'and fields of the records it was shown, its search\'s source --, the reads that hand a reader rows of the table; and the records '
            + 'that name a write\'s namespace, one a namespace, which the computation hands the masker that write\'s dictionary by and no reader '
            + 'its row; and the records an answer in clear rests on, and those of what stands beside its rows, by their keys, for the namespaces of '
            + 'their writes, which hand the masker those writes\' dictionaries and no reader their rows, and those its rows rested on, by their keys, '
            + 'whether each is still read, which read no record\'s texts and hand no reader their rows; services/core/src/repositories/storeErasure.ts, in twelve statements, the read of '
            + 'the documents of the rows an erasure finds by an erased person\'s handles, which of those hold a record with a name of hers in '
            + 'clear and the read that locks those rows, the keys of the other names in clear on the records of a document, the keys of the '
            + 'names in clear of every record of a project, in lots by their key (KEY_SOURCES), which a Space\'s purge and the deletions\' runner '
            + 'hand the masker in parts to keep a name\'s canonical by while a text keys it, and a person\'s erasure to read an administrator\'s text '
            + 'beside (erasureMaterial.ts, othersAmong), the records that cite the passages it finds, where their evidence stands and how they attribute '
            + 'its values, by which it tells a value\'s occurrences apart, and the typed records of hers whose write\'s passages it reads with them (herRows), and '
            + 'the records that keep a value of hers beside her (givenAgain), the documents of the typed records of a version whose names it renames, whose '
            + 'lines carry them, the '
            + 'namespaces the records of a document erased by document name, and, where it renames a field of the catalog, the Spaces '
            + 'of the records whose fields hold the name and those records in the statement that clears their vectors, which read no '
            + 'record\'s texts -- whether a record names a '
            + 'namespace an erasure would retire is read by the stages\' retirement, which both '
            + 'erasures call (documentStages.ts, retireUnnamed, E.7) --, which hand none of them to a reader; '
            + 'services/core/src/repositories/documentChanges.ts, in one, the types of the records of each document an erasure rewrote, read in the '
            + 'statement that moves their change rows (changesRewritten), which reads no record\'s texts and hands no reader their rows; and '
            + 'services/core/src/repositories/documentStages.ts, the stages\' writer of the ingest by document, in three, the namespaces of '
            + 'the records of the version a first stage replaces, whether a record names a namespace the stage or an erasure would '
            + 'retire, and the read facts of a record its vocabulary\'s unit copies -- its Space, its writer, and whether the read rule\'s '
            + 'own clause reads it published -- in the statement that writes the unit (core.vocabulary_units); and '
            + 'services/core/src/repositories/createdTypes.ts, in two, the types the records of the documents a deletion takes name and '
            + 'whether a record of another document names one, for the automatic types the deletion withdraws, '
            + 'which read no record\'s texts and hand nothing to a reader; and services/core/src/repositories/deletions.ts, in two, '
            + 'whether a Space marked deleted still holds a record, which the claim of its deletion\'s step reads for its next part, and '
            + 'the ids of the batch of its records of no document that step deletes, which read no record\'s texts and hand nothing to a '
            + 'reader; and services/core/src/repositories/writerRows.ts, in three, the same of a writer\'s records by her namespace, and the Space of '
            + 'the first, whose counter its part moves first; and '
            + 'services/core/src/repositories/erasureReading.ts, in one, the texts of every record of a document, which a person\'s erasure hands the masker for a '
            + 'name of hers no key says, and no reader; and services/core/src/repositories/writtenKeys.ts, in one, the keys, masked, that the records of a type '
            + 'write their units by, which a typed write\'s first statement hands the masker to write the same key by, and no reader. The rule is written once '
            + 'as SQL, in services/core/src/repositories/readRule.ts, which names no table, and the store reads spread its conditions '
            + 'over the columns of a record; a read rule written into another statement is a copy storeReadRule.test.ts and the suites '
            + 'its head names were not given, so another reader, or a second read in storeReads.ts, makes this red: it owes the rule, as a read of '
            + "storeReads.ts, or the kernel's decision on every row it returns. A read named only in SQL text gives this index no row; "
            + 'services/core/src/repositories/coreMemoriesInSqlText.test.ts holds that half, within the limits it lists above its first test',
        sql: `SELECT (COUNT(*) = 0
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/storeReads.ts') = 21
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/storeErasure.ts') = 12
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/documentChanges.ts') = 1
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/erasureReading.ts') = 1
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/documentStages.ts') = 3
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/createdTypes.ts') = 2
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/deletions.ts') = 2
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/writerRows.ts') = 3
                      AND (SELECT COUNT(*) FROM table_access WHERE "table" = 'memories' AND mode = 'read'
                             AND module = 'services/core/src/repositories/writtenKeys.ts') = 1) AS ok,
                     COUNT(*) AS got
              FROM table_access ta JOIN module m ON m.path = ta.module
              WHERE ta."table" = 'memories' AND ta.mode IN ('read', 'unknown') AND m.is_test = 0
                AND ta.module NOT IN ('services/core/src/repositories/storeReads.ts',
                                      'services/core/src/repositories/storeErasure.ts',
                                      'services/core/src/repositories/erasureReading.ts',
                                      'services/core/src/repositories/documentChanges.ts',
                                      'services/core/src/repositories/documentStages.ts',
                                      'services/core/src/repositories/createdTypes.ts',
                                      'services/core/src/repositories/deletions.ts',
                                      'services/core/src/repositories/writerRows.ts',
                                      'services/core/src/repositories/writtenKeys.ts')`,
    },
    {
        id: 'document-stores-read-by-their-reads-and-written-by-the-erasure',
        statement: 'Outside the suites, the stores of the ingest by document -- core.documents, core.passages, core.table_lines, '
            + 'core.written_as_one, core.record_participants, core.passage_lexicon, a passage\'s words as BM25 reads them and its vector, '
            + 'in its Space\'s partition, and core.record_vectors, a record\'s vector in its Space\'s partition -- are read through their '
            + 'table symbols by these modules only: '
            + 'services/core/src/repositories/storeReads.ts, in sixty-one reads of them, each under the read rule but one '
            + '(services/core/src/repositories/readRule.ts), its rows decided again by the kernel and its counts held to it by '
            + 'storeReadRule.test.ts and the suites its head names -- a document\'s row beside the rows read through it, a table\'s first line beside its lines, '
            + 'the passages a line and its table\'s first stand in, a pair of forms written as one, and a memory that replaces another, its document\'s first, each for its write, '
            + 'a record\'s participants and its document through the record, the documents of a unit\'s statements, their times, writers and '
            + 'replacements, the documents of a set of records, and of a graph\'s, of a unit\'s history and of a page of units, for each one\'s place in '
            + 'its day and a nearest record\'s for what its row says of its writing, the records an identity takes part in and the identities they reach, a '
            + 'graph\'s steps in its traversal\'s one statement, the passages and the documents that name a write\'s namespace, its page\'s or its '
            + 'brief\'s; the documents a unit\'s statements stand in and those that replace them, the passage whose words displace a search\'s row, '
            + 'and, under no rule, the documents a turn\'s rows showed beside them, read again at the versions shown, the kernel deciding each '
            + '(besideShownAgain, allowedFound); '
            + 'and what an agent reads, the documents of its first context, their last pages, how many there are and the lines '
            + 'of their tables counted, and its search\'s source, the passages it was shown, those of the table lines it was shown and the '
            + 'briefs; and what an answer in clear names, read after its model, the passages it shows and rests on and the table lines it rests on, '
            + 'by their keys, for the namespaces of their writes and their identities, the documents of its first context it rests on, by their '
            + 'addresses at the versions its reads saw, for their briefs\' writes, the page each record of what stands beside its rows rests on, for its '
            + 'write\'s, and the documents of the lines its handles read and its '
            + 'units stated twice name, and those that replace the documents of a computation\'s lines; and the memories a write names as replaced, read in its second statement, which hands their ids and '
            + 'versions to its job alone (maskedIngest.ts) --; and services/core/src/repositories/storeErasure.ts, '
            + 'in thirty-four -- the search for the documents of the rows an erasure finds, their locks, which of them the masker reads whole, by '
            + 'the keys of their rows, the reads that lock the rows it rewrites or deletes, the marks of the passages a typed write\'s records in '
            + 'flight cite, with their documents, by which the records are attributed as their third stage will (herRows), '
            + 'the passages of her documents that hold a value of hers another keeps and the lines of their tables, rewritten occurrence by occurrence (givenAgain), '
            + 'the passages that copy a value that went, found link by link by the index of the values copied (copiesOf), and the read that locks '
            + 'them with their tables\' lines, the documents of a typed write in flight of a version whose names it renames and the passages of '
            + 'those writes and of the written ones, with their tables\' lines, locked, whose heads and lines carry the names, and the keys of the names in clear in the passages and the brief a type was generated from, and in '
            + 'every passage and every document of a project, in lots by their key (KEY_SOURCES), which a Space\'s purge and the deletions\' runner '
            + 'hand the masker in parts to keep a name\'s canonical by while a text keys it, and a person\'s erasure to read an administrator\'s text '
            + 'beside (erasureMaterial.ts, othersAmong); of the erasure by document, the Space of its document, whose counter it moves first, '
            + 'read as a suite asks it or, as its administrator does, in the statement that reads her, of the Space she names, the document '
            + 'its administrator asks, and the namespaces its passages name; the lock of the documents each deletion of documents takes, '
            + 'with the documents bound to them, which the replacements\' index finds (heldWithBinders); and the '
            + 'masked passage each candidate of a person\'s erasure stands in, found by the tags\' index and then read by its key, which '
            + 'its proposal hands an administrator alone, encrypted for the request (candidatePassages) --; '
            + 'services/core/src/repositories/erasureReading.ts, in five, the texts of every document of a project, its passages, its brief and its records\' '
            + 'participants\' roles, each with its document, which a person\'s erasure hands the masker for a name of hers no key says; and '
            + 'services/core/src/repositories/passageSearch.ts, in eleven, the search\'s one '
            + 'statement under the same rule, masked, to be answered and in clear -- the join of every candidate fused to its passage and document, '
            + 'which the fold reads, then each place\'s passage and document by key, each row '
            + 'then decided again by the kernel, to be answered with the source its answer\'s masking reads and the pages of a brief\'s document '
            + 'that write its sources, in clear with the namespaces and the identities its rendering reads --, and the rows a chat turn\'s reply '
            + 'showed, a column of the turn\'s first statement read by their addresses and versions before its gate decides its scope, under no '
            + 'rule, with the passages its fold kept and that of each link of what displaced it, the kernel deciding each before any reaches the turn asked again '
            + '(shownRowsColumn, allowedFound), whose two channels read each '
            + 'Space\'s partition of core.passage_lexicon by its name, its words and its '
            + 'vectors, as the nearest records of storeReads.ts read each Space\'s partition of core.record_vectors, which this index '
            + 'cannot see: services/core/src/search/lexical.test.ts holds that no other module names one; and the '
            + 'stages\' writer of the ingest by document, services/core/src/repositories/documentStages.ts, in eighteen -- the document\'s '
            + 'row in the three reads of a stage\'s own, its first stage\'s source, a later stage\'s, and the outcome of a transition that '
            + 'moved no row, and in the lock an end of pages takes on it, which reads no mark; whether the memory a first stage\'s binding names is there, by its key, in its '
            + 'transition, which binds none gone; the brief\'s derived write a first stage\'s transition clears, read in that statement so that its '
            + 'replacement retires it; the brief and the namespaces a later stage reads; the passages of the version, their vectors in their '
            + 'Space\'s partition and their tables\' lines, '
            + 'which a first stage carries over and a later one generates from; and the two checks of a retirement that no passage '
            + 'and no brief names a namespace, a stage\'s or an erasure\'s (retireUnnamed, E.7); the read facts of the document\'s row '
            + 'a first stage\'s passages\' words copy, in the statement that writes them; and those a page\'s or a brief\'s vocabulary\'s '
            + 'unit copies, in the statement that writes the unit (core.vocabulary_units); the namespaces of the passages of the versions a change of the '
            + 'masking profile withholds, in the administrator\'s statement (withholdingParts), whose answers it retires --, the masked source a stage generates '
            + 'from, whatever it generates masked as that '
            + 'source was before it is stored, which hand none of them to a reader. '
            + 'And the doors\' first statements read core.documents through services/core/src/repositories/sealedIngestFacts.ts, in two: '
            + '(sessionColumn) the writer\'s document\'s session by its key -- its id, whether the page completes the version open on it, '
            + 'the ids of the names its pages proposed --, which the route hands the masker\'s call alone; and (replacedSpaceOf) the Space of '
            + 'the memory a write names as replaced, by its key, which its writer\'s candidate is read in and its gate decides; never a reader. '
            + 'And a write\'s job answers whether it bound the memory it replaces through services/core/src/repositories/ingestJobs.ts, in one (replacementOf): '
            + 'whether the memory its binding names is there, by its key, in the statement that reads the job, never a reader. '
            + 'And a turn\'s first statement reads core.documents through services/core/src/repositories/conversationTurns.ts, in one '
            + '(turnColumns): the version of the fact its asker\'s gesture names, by its keys, whether its first stage committed, which the '
            + 'route reads to refuse a gesture too early, never a reader. '
            + 'And the identity step reads core.documents and core.passages through services/core/src/repositories/identitySteps.ts, in '
            + 'five -- the documents present of a project at the version a reader sees, read for its inputs and again under the lock of its '
            + 'publication, and their passages with their documents, counted before they are read and read --, in a snapshot read alone, '
            + 'which it hands the masker\'s call of the step, never a reader. '
            + 'And an administrator\'s list of a project\'s identities reads core.passages through '
            + 'services/core/src/repositories/identityList.ts, in two -- each listed identity\'s passages of live Spaces, found by the tags\' '
            + 'index, counted for its documents, its passages and its writings, and the writings its forms are read from; asked with pairs, '
            + 'every name\'s first writing, off the passages\' tags --, for an administrator of the project alone, which hands counts and '
            + 'namespaces on, '
            + 'never a passage. '
            + 'And the counts an installation\'s account service is told read core.documents and core.passages through '
            + 'services/core/src/repositories/accountPort.ts, in three (readProjectCounts) -- how many documents the live Spaces of a project hold, '
            + 'and the bytes of their passages\' texts with the documents they are of --, which hands on numbers alone, never a text nor a document\'s id. '
            + 'And the deletions read core.documents for the automatic types one withdraws: services/core/src/repositories/createdTypes.ts, '
            + 'in two -- the writers of the documents it takes, and whether a type\'s document is another one still there --, and '
            + 'services/core/src/repositories/deletions.ts, in two, whether a Space marked deleted still holds a document, which the claim '
            + 'of its deletion\'s step reads for its next part, and the document of it a step deletes, by its id, '
            + 'services/core/src/repositories/writerRows.ts, in two, a writer\'s next document, found by her namespace, and its Space, whose '
            + 'counter its part moves first, and services/core/src/repositories/chatDeletions.ts, '
            + 'in two, the facts a chat\'s deletion takes, a thread\'s by their memory ids and those a turn\'s forgetting names, locked; each '
            + 'of these locked before it is deleted, the step\'s, the writer\'s and the thread\'s by the erasure\'s lock (heldWithBinders), '
            + 'which hand none of them to a reader. '
            + 'And they are written through their table symbols, a write or an access whose mode is not resolved, by the erasure, '
            + 'in seventeen, its clearing of the session\'s names of the documents it locks, and of what names a memory a deletion takes replaced '
            + 'on the documents it locked with it (bindingsTaken) and, once committed, on those a write bound in its flight (bindingsSettled), its rewrite of a passage\'s words and the '
            + 'clearing of its vector in its Space\'s partition, the clearing of the records\' vectors in theirs and the renaming of the fields of the '
            + 'records in flight of a version it renames among them, and the renaming of a value of hers another keeps, given again, in the records in flight '
            + 'and the briefs of her documents, and of the value each copy of it names as its source in the passages that copy it (givenAgain), and the '
            + 'taking of a copy whose value went from the records in flight and the briefs of its documents (copiesTaken); and by the ingest\'s receipt, '
            + 'services/core/src/repositories/maskedIngest.ts, which reads and writes '
            + 'core.documents alone, once each, in its one statement: the writer\'s document\'s row by its key, its receipt\'s columns '
            + 'read -- its id, its pages admitted, its versions received, the version open and its pages left --, and the row written '
            + 'at its first receipt, of no stage, its session minted, and moved on at each by those columns and its session\'s names alone, '
            + 'never a stage\'s nor a person\'s; and by '
            + 'the stages\' writer, in fourteen: two the mark a change of the masking profile sets on a version it withholds, its row\'s and its '
            + 'words\' in its Space\'s partition, in the administrator\'s statement (withholdingParts), no person written; twelve each in the transaction of the transition that moves the document\'s row to the stage\'s '
            + 'version and stage -- its two transitions, and its second stage\'s brief, on that row; its first stage\'s replacement of the '
            + 'version before, its passages and its forms deleted, and its own inserted with their tables\' lines and, in the passages\' '
            + 'statement, their words and their vectors in their Space\'s partition; its third stage\'s records\' vectors, in their '
            + 'Space\'s partition, and participants, and its attribution of the passages\' values --, under the erasure mark the transition names, '
            + 'which it holds and compares with the project\'s (sealedIngestFacts.ts, erasureMarkHeld), every row of the stage held to that transition '
            + '(core.written_in_a_transition, GB010) and a first stage\'s passages to the fingerprint it named (core.fingerprint_holds, '
            + 'GB011): a stage masked before an erasure commits nothing after it, and every column it writes is one ERASURE_COLUMNS '
            + 'classifies, so that the erasure\'s rules reach whatever it wrote. And a write\'s first statement, the sealed route\'s or the edge\'s '
            + 'admission, reads core.documents and core.passages through services/core/src/repositories/copiedMaterial.ts, in three -- for each tag '
            + 'its payload copies, the first passage, else the brief, that holds it of a document its writer reads in clear, by the index of its '
            + 'namespace or of its tags, the kernel deciding each again (copiedOf) --, which hands the masker\'s call the writings it names alone, '
            + 'never a reader. A read of another module, or a '
            + 'statement more in storeReads.ts, is a read with no rule, or a copy of it the storeReadRule suites were not given: it owes '
            + 'the rule as a read of storeReads.ts, which the search\'s tools (services/core/src/search/tools.ts) read through, never '
            + 'a statement of their own. A write of another module, or of storeReads.ts, bypasses the erasure\'s rules -- every column '
            + 'of every store classified (ERASURE_COLUMNS), the project\'s erasure mark moved first, past which no stage masked '
            + 'before it commits --, which a writer owes too. Either makes this red. A module of tools/ is counted as any '
            + 'other, as on core.memories: gate 13\'s, tools/db/service-role.ts, writes the stores\' rows as SQL text and reads them '
            + 'through storeReads.ts. A statement named only in SQL text gives this index no row; '
            + 'services/core/src/repositories/coreMemoriesInSqlText.test.ts holds that half for the modules that ship, within the '
            + 'limits it lists above its first test',
        sql: `SELECT (COUNT(*) = 0
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read'
                             AND "table" IN ('documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors')
                             AND module = 'services/core/src/repositories/storeReads.ts') = 61
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read'
                             AND "table" IN ('documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors')
                             AND module = 'services/core/src/repositories/storeErasure.ts') = 34
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read'
                             AND "table" IN ('documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors')
                             AND module = 'services/core/src/repositories/erasureReading.ts') = 5
                      AND (SELECT COUNT(*) FROM table_access WHERE mode IN ('write', 'unknown')
                             AND "table" IN ('documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors')
                             AND module = 'services/core/src/repositories/storeErasure.ts') = 17
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read'
                             AND "table" IN ('documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors')
                             AND module = 'services/core/src/repositories/passageSearch.ts') = 11
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/maskedIngest.ts') = 1
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'write' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/maskedIngest.ts') = 1
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/sealedIngestFacts.ts') = 2
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/ingestJobs.ts') = 1
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/conversationTurns.ts') = 1
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" IN ('documents', 'passages')
                             AND module = 'services/core/src/repositories/identitySteps.ts') = 5
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'passages'
                             AND module = 'services/core/src/repositories/identityList.ts') = 2
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" IN ('documents', 'passages')
                             AND module = 'services/core/src/repositories/accountPort.ts') = 3
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" IN ('documents', 'passages')
                             AND module = 'services/core/src/repositories/copiedMaterial.ts') = 3
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read'
                             AND "table" IN ('documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors')
                             AND module = 'services/core/src/repositories/documentStages.ts') = 18
                      AND (SELECT COUNT(*) FROM table_access WHERE mode IN ('write', 'unknown')
                             AND "table" IN ('documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors')
                             AND module = 'services/core/src/repositories/documentStages.ts') = 14
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/createdTypes.ts') = 2
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/deletions.ts') = 2
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/writerRows.ts') = 2
                      AND (SELECT COUNT(*) FROM table_access WHERE mode = 'read' AND "table" = 'documents'
                             AND module = 'services/core/src/repositories/chatDeletions.ts') = 2) AS ok,
                     COUNT(*) AS got
              FROM table_access ta JOIN module m ON m.path = ta.module
              WHERE ta."table" IN ('documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors')
                AND ta.mode IN ('read', 'write', 'unknown') AND m.is_test = 0
                AND ta.module NOT IN ('services/core/src/repositories/storeErasure.ts', 'services/core/src/repositories/documentStages.ts')
                AND NOT (ta.module IN ('services/core/src/repositories/storeReads.ts', 'services/core/src/repositories/passageSearch.ts', 'services/core/src/repositories/erasureReading.ts') AND ta.mode = 'read')
                AND NOT (ta.module = 'services/core/src/repositories/maskedIngest.ts' AND ta."table" = 'documents' AND ta.mode IN ('read', 'write'))
                AND NOT (ta.module = 'services/core/src/repositories/sealedIngestFacts.ts' AND ta."table" = 'documents' AND ta.mode = 'read')
                AND NOT (ta.module = 'services/core/src/repositories/conversationTurns.ts' AND ta."table" = 'documents' AND ta.mode = 'read')
                AND NOT (ta.module = 'services/core/src/repositories/ingestJobs.ts' AND ta."table" = 'documents' AND ta.mode = 'read')
                AND NOT (ta.module = 'services/core/src/repositories/identitySteps.ts' AND ta."table" IN ('documents', 'passages') AND ta.mode = 'read')
                AND NOT (ta.module = 'services/core/src/repositories/identityList.ts' AND ta."table" = 'passages' AND ta.mode = 'read')
                AND NOT (ta.module = 'services/core/src/repositories/accountPort.ts' AND ta."table" IN ('documents', 'passages') AND ta.mode = 'read')
                AND NOT (ta.module = 'services/core/src/repositories/copiedMaterial.ts' AND ta."table" IN ('documents', 'passages') AND ta.mode = 'read')
                AND NOT (ta.module IN ('services/core/src/repositories/createdTypes.ts', 'services/core/src/repositories/deletions.ts', 'services/core/src/repositories/writerRows.ts',
                    'services/core/src/repositories/chatDeletions.ts') AND ta."table" = 'documents' AND ta.mode = 'read')`,
    },
    {
        id: 'masked-enqueue-called-through-the-door-only',
        statement: "services/core/src/repositories/maskedIngest.ts, whose enqueueMaskedIngest writes an ingest's job -- the claim of "
            + 'its identities, its namespace, the comparison of its epoch, its order of admission and the job in one statement --, is '
            + "reached as a value, by an import of its own or through any module that has one, by one module, the binding's door, "
            + 'services/core/src/http/ingestWrite.ts, the modules that reach it only through the door -- the routes, the composition -- '
            + 'not counted: the walk stops at the door along its import alone, so that a door that re-exports the statement\'s module '
            + "hands it on, and every module that takes it from the door is counted; suites and their fixtures (a module under a testing/ directory) aside, and of tools/ gate 13's module alone, "
            + "tools/db/service-role.ts, which runs the statement as the service's role. Another module of tools/ is counted as any "
            + "other -- an operator's command runs the product's statements on the deployment's database, as tools/bar-subject does, "
            + "and a job one wrote would skip the door's refusals --, and so is a module that reaches the statement through a suite, a "
            + "fixture or gate 13's module. Inside the door its one call is enqueueAdmitted's, which refuses a "
            + 'memory id of the reserved form and a publication to the Space no reader could read before the statement: '
            + "tools/indexer/usageMaskedDoor.test.ts holds that half, "
            + "which this index cannot see, reading the door's calls of it. So a route or a command that wrote its job another way -- "
            + "importing the statement, calling it from the door's other function, or reaching it through a module between -- would "
            + 'bind what the door refuses: a second module that reaches it as a value, directly, by a re-export or through any module '
            + 'between, makes this red, and so does a door or a statement renamed, gone or no longer exported, rather than pass on '
            + 'fewer. An import of types alone (import type) is no caller, and carries no reach at any step. It sees the imports this '
            + 'index records, which are not all of them: an import() or a require of no literal, for one, gives no edge (tools/indexer/modules.ts). '
            + 'A second caller in tools/, and a module that ships reaching the statement through one (tools/indexer/usageMaskedReachBetween.test.ts), '
            + 'a door that re-exports the module, and a module that takes the statement from the door (tools/indexer/usageMaskedReachReexport.test.ts) each make it red',
        sql: `WITH RECURSIVE reach(path) AS (
                VALUES ('services/core/src/repositories/maskedIngest.ts')
                UNION SELECT e.from_module FROM edge e JOIN reach r ON e.to_module = r.path
                      WHERE e.kind <> 'import-type' AND NOT (e.from_module = 'services/core/src/http/ingestWrite.ts' AND e.kind = 'import'))
              SELECT (COUNT(*) = 0
                      AND (SELECT COUNT(*) FROM symbol WHERE module = 'services/core/src/repositories/maskedIngest.ts'
                             AND name = 'enqueueMaskedIngest' AND exported = 1) = 1
                      AND (SELECT COUNT(*) FROM symbol WHERE module = 'services/core/src/http/ingestWrite.ts'
                             AND name = 'enqueueAdmitted' AND exported = 1) = 1
                      AND EXISTS (SELECT 1 FROM edge WHERE from_module = 'services/core/src/http/ingestWrite.ts'
                                    AND to_module = 'services/core/src/repositories/maskedIngest.ts' AND kind = 'import')) AS ok,
                     COUNT(*) AS got
              FROM reach r JOIN module m ON m.path = r.path
              WHERE m.is_test = 0 AND r.path NOT GLOB '*/testing/*'
                AND r.path NOT IN ('services/core/src/repositories/maskedIngest.ts', 'tools/db/service-role.ts')`,
    },
    {
        id: 'client-oidc-barrier-is-exercised',
        statement: 'Every app holds its one identity barrier, src/auth/authClient.ts, the one module of the app the client '
            + 'rule (oidc-only-behind-the-client-barrier) lets import oidc-client-ts, the identity library of the clients. '
            + 'This check holds what the index can see: an app module exists, and each app has its barrier; that only the barrier imports the library is the '
            + 'rule\'s, gate 2, since the index holds no edge to a package',
        sql: `SELECT ((SELECT COUNT(*) FROM module WHERE path LIKE 'apps/%') > 0 AND COUNT(*) = 0) AS ok, COUNT(*) AS got
              FROM (SELECT DISTINCT substr(path, 6, instr(substr(path, 6), '/') - 1) AS app FROM module WHERE path LIKE 'apps/%/%') a
              WHERE NOT EXISTS (SELECT 1 FROM module m WHERE m.path = 'apps/' || a.app || '/src/auth/authClient.ts' AND m.is_test = 0)`,
    },
    {
        id: 'every-edge-target-is-a-module',
        statement: 'Every dependency target below the repository root is a module this index also '
            + 'describes, so nothing outside this repository is a node. The exception is a target '
            + 'with no path separator, which is a file at the repository ROOT: SCAN_ROOTS is a list '
            + 'of directories, so the walk cannot list one, and .dependency-cruiser.cjs is the only '
            + 'one today. An index that carries a module of node_modules, '
            + 'node_modules/dependency-cruiser/src/schema/configuration.validate.mjs in BOTH edge '
            + 'and test_covers, is red on it, under every other invariant and gate green, and so is '
            + 'a target that is a DIRECTORY rather than a file, which a probe returning one gives. '
            + 'Its blind spot, stated so it is not read as more: a symlink from a scan root into '
            + 'node_modules made the target a module row too, so this check could not see it -- '
            + 'the walk refusing to follow a symlink is what closes that, not this',
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got FROM (
                SELECT to_module AS target FROM edge
                UNION ALL SELECT module FROM test_covers)
              WHERE target LIKE '%/%' AND target NOT IN (SELECT path FROM module)`,
    },
    {
        id: 'symbol-line-is-inside-its-module',
        statement: 'No symbol and no table access is reported at a line past the end of its own '
            + 'module, which makes module.loc and the line columns one convention rather than two. '
            + "It is TIGHT wherever a module's furthest symbol or table access sits on its very "
            + 'last line, since a loc one short fails it there; those modules, whose loc is the furthest line '
            + 'of their symbols and table accesses, are asked of the index, never counted here, where a count '
            + 'would go stale with the next module. A loc that counted the trailing empty string of a newline-terminated '
            + 'file would be one long and never tight, this check vacuous and nothing saying so',
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got FROM (
                SELECT s.module AS module, s.line AS line FROM symbol s
                JOIN module m ON m.path = s.module WHERE s.line > m.loc
                UNION ALL
                SELECT ta.module, ta.line FROM table_access ta
                JOIN module m ON m.path = ta.module WHERE ta.line > m.loc)`,
    },
    {
        id: 'no-discarded-kernel',
        statement: 'The discarded-kernel bucket has no modules: its path stays empty',
        sql: `SELECT (COUNT(*) = 0) AS ok, COUNT(*) AS got FROM module
              WHERE path LIKE 'packages/kernel-discarded/%'`,
    },
];
