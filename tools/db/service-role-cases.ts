// What tools/db/check.ts and tools/db/service-role.ts agree on, and the controls that keep the second one able to fail: the role, the
// variable its URL travels in, the steps it must report -- every one, so that a step it stopped running is red rather than missing --
// and how its report is read, without loading the product's repositories.
//
// THE CONTROLS. A run in which every step passes is worth what would have turned it red, so gate 13, once a run, in the database the
// last pass left, applies each control below as the installing role, runs the service's statements again, and holds the steps that
// went red to the declaration; each is applied, run and undone in turn, the search path's last, since only the teardown runs after
// it. One control declares the census too (tools/db/sql-census.ts): without INSERT on the memories the sites its run does not reach
// are named, every other site and form reached, so that a census that finds everything run is a census that can still fail.

/** The role the service connects as, whose statements tools/db/service-role.ts runs: core's. */
export const SERVICE_ROLE = 'svc_core';

/** The owner of core's schema, which nothing logs in as. */
export const SERVICE_OWNER = 'svc_core_owner';

/** The environment variable the gate hands the URL in: the role, its password for the run, the database. */
export const SERVICE_URL_VARIABLE = 'GENESYSBRAIN_SERVICE_URL';

/** The key of the one JSON line the run prints, so that nothing else the process writes is read as its report. */
export const REPORT_TAG = 'service-role';

/** Every step of a run, in its order: the report holds each once, and nothing else. */
export const STEP = {
    session: 'the session is the role, connected as itself',
    dropTable: 'DROP TABLE on a table of core is refused to the role (42501)',
    createTable: 'CREATE TABLE in core is refused to the role (42501)',
    alterTable: 'ALTER TABLE on a table of core is refused to the role (42501)',
    truncate: 'TRUNCATE on a table of core is refused to the role (42501)',
    dropSchema: 'DROP SCHEMA core is refused to the role (42501)',
    receiptTickets: "the receipt's tickets: the role takes the next one, each past the one before, and setting one is refused to it (42501) (SELECT nextval, SELECT setval)",
    fixtures: "the fixtures: a subject, a project and the subject's administrator grant, a Space and the subject's membership of it, the subject's logout epoch's row, an app and a key of it the subject holds, written as the role",
    write: "the stores' fixture: a record of the subject, of no document, and the write it names, written as the role by the gate's SQL (INSERT)",
    ownText: "core.all_match answers in a session of its own that made a type named text in pg_temp before its first call",
    storeReads: "the stores of the ingest by document, each read under the read rule as the service reads them: a document of the subject in the Space, its passage, a line of its table and a pair of forms it writes as one, written by this file's SQL, each found once, and a participant of the fact written last (INSERT, SELECT ... JOIN)",
    endUsers: "an app's end user minted under its key, in two statements: the key read with the end user its operation minted, none, then the end user written under the key read again; the operation written again writing nothing, read again finding her, and a key of another project writing nothing (SELECT ... LEFT JOIN, WITH ... INSERT ... SELECT ... ON CONFLICT DO NOTHING ... RETURNING)",
    searchFacts: "the search's first statement, under a session and under a key, in one statement each: the credential with its client key, the project with the subject's ownership and grant, the candidates -- the Space with the membership in it and its epoch, the generations of the view's parts -- and the masker's carry, the roots and the registry's generation; under a key naming an end user, her row of the key's app with it, and for an id no row holds, none (SELECT, its sub-SELECTs, LEFT JOIN)",
    conversations: "a conversation's creation in two statements: the credential, the project's facts, the candidates and the conversation its operation made, under a session, a key and a key in its end user's name, none then the one written; the write under the credential read again with the Space held, once, its operation asked again writing nothing (SELECT ... LEFT JOIN, WITH ... SELECT ... FOR SHARE, INSERT ... SELECT ... ON CONFLICT DO NOTHING ... RETURNING)",
    turns: "a chat's turn in two statements: the search's first statement with the turn's columns, under a session and a key -- the conversation, the turn its operation wrote with the rows its reply showed and its answer's row, the turn under its id, the thread's last messages with their dictionaries, the Space's deletion counter, the epoch's wraps, the newest identities and the mark --; then the turn's write under the credential read again, the Space and the mark held, the counter FOR SHARE NOWAIT, the conversation FOR UPDATE, the turn's namespace, pieces and values, its rows and the conversation's last place; asked again in clear, what its answer's statement after its model read, its own write among the writings (SELECT ... LEFT JOIN, WITH ... SELECT ... FOR SHARE NOWAIT, INSERT ... SELECT ... RETURNING, UPDATE ... FROM)",
    chatDeletions: "the chat's deletions: a conversation of the subject's, its first turn answered and naming an identity, its second of rows; a fact forgotten after the first, behind the Space's counter moved, its own memory deleted with its fence and its upkeep, another's not and an id none holds not found, the turn's answer told; the first turn deleted, its answer with it and its row its tombstone, every answer derived from what it took retired and the identity it named added to the project's day's batch, and a turn none holds not, its counter rolled back; the conversation read for its deletion under a session and under the key, then deleted by an administrator, its line written; the batch read due, put off on its row, read again past its pause, served and let go (UPDATE ... RETURNING, WITH ... SELECT ... FOR UPDATE ... INSERT, SELECT ... FOR UPDATE OF, WITH DELETE ... UPDATE ... RETURNING, WITH RECURSIVE ... UPDATE, INSERT ... ON CONFLICT DO UPDATE)",
    spaces: "the Spaces' list in one statement each, under a session, under a key and at the edge: the credential, the project's facts and the candidates, each with its name; a bound session's digest read as bound at the edge; an MCP host's token, its host's app read with it (SELECT ... LEFT JOIN)",
    passageSearch: "the search's one statement, under the read rule as the service runs it: the passage the store's step wrote, its words in its Space's partition and its vector beside it, written by this file's SQL, found once, at the first place of each channel (WITH ... SELECT, the lexical channel by the partition's BM25 index); and its form to be answered, the same row with its source, the passage's text and its unit's entries, no brief and no write (WITH ... SELECT, its sub-SELECTs)",
    passageSearchInClear: "the search's one statement in clear, for the subject's key, the passage found once with its writings' namespaces, the material its rendering reads -- the Space's wraps, the project's switches, the key's levels where it holds -- and its audit line written; for an edge credential of each audience, a session and a key no row holds, each withdrawn and no line (WITH ... INSERT ... SELECT)",
    toolReads: "the reads of the search's tools, each with every filter and with none, on the stores' step's rows: the document's table line read beside its first line, and no record of a type of the catalog, which no step wrote yet (SELECT ... WITH)",
    agentReads: "an agent's reads, on the stores' step's rows: its first context -- the document listed with its last page, the one table line counted, no type of the catalog nor name of it, the Space's epoch and no wrap of it, and asked for a chat's turn no agent's document, a key's own aside or not -- and its search's source texts -- the document's passage, read for it and for its table's line, no brief, no record (SELECT ... WITH, its sub-SELECTs)",
    answerInClear: "what an answer in clear reads after its model, in one statement: the passage it shows and rests on, its table's line and the record it rests on, each under the read rule, with their writes' namespaces; the writes its Tier 3 tags name where a row names each as its own; their dictionaries, the wraps, the levels again, and its audit line written (WITH ... INSERT ... SELECT)",
    computeReads: "the computation's reads, on a document of their own written by this file's SQL: its table's line taken as a row with every key and with none, a column no table names counted, and the write its page's namespace names under the read rule with its dictionary and the wraps of its epoch; then the document, its write and its wrap deleted (WITH ... SELECT, SELECT DISTINCT ON ... UNION ALL, DELETE)",
    storeErasure: "the erasure of those stores: a person a document of the subject names erased -- the project's erasure mark moved, the document, its passage, its table's line, the record she shares, whom it names as a place asked of the registry, and a thread's message that names her rewritten, a document naming nobody whose table copies her value rewritten in an attempt that locks it, her form, her participant row and her record alone in flight deleted --; a person in clear erased by her key, the catalog's type that named her renamed and the record with it; every text left read, a row a lot, for a name no key says, and what it found taken, a document, a message, the texts an administrator wrote, each within its most or [REDACTED] whole; then the documents erased, every row of each with it and the type one alone created withdrawn, and a document of no type of its own erased, which withdraws none (INSERT ... ON CONFLICT DO NOTHING, UPDATE ... RETURNING, SELECT ... FOR NO KEY UPDATE, SELECT ... FOR UPDATE, UPDATE, DELETE ... RETURNING)",
    lockedWriteFacts: "a stage's commit's write facts, read again in one statement, each row under a FOR SHARE of its own (SELECT ... FOR SHARE)",
    sessionMint: "the session store mints a session for the subject: the logout clock read, the subject's shared lock, its barrier and its logout epoch read in one statement, the session inserted (SELECT, SELECT pg_advisory_xact_lock_shared, SELECT, INSERT ... RETURNING)",
    sessionRead: 'the session read on its own finds the session live (SELECT)',
    sessionUnderKey: "the session read under the client's key finds it, its keys with it; under another key finds it bound to another; and a logout with another key writes nothing (SELECT, UPDATE)",
    sessionRotate: "the rotation moves the session to the new key in one statement, the old one its previous, and with another key writes nothing (UPDATE)",
    edgeCredential: "an edge credential read by its digest in one statement, a session's child through its mother and an MCP host's token through its family, each for its own audience alone (SELECT ... LEFT JOIN)",
    edgeTokenMint: "a session's child minted in one statement from its live mother, read in it: under another key nothing written, the child read through its mother, from an administrator's session nothing written (WITH ... INSERT ... SELECT ... RETURNING)",
    edgeAdmission: "the edge's admission, its job's read and its credential's read alone, each one statement: a child's digest admitted with its subject's write facts and what a masking carries, a bound session's digest read as bound, the child's job read, its version's later stages where they are asked for, and the child read alone; an MCP host's token admitted and its job read, its host's app read with each (SELECT ... LEFT JOIN)",
    edgeSearchAdmission: "the edge's admission of a search, one statement: a child's digest admitted with its subject's project, the candidates, each with its epoch and the generations of the view's parts, and what the question's masking carries -- the roots, the registry's generation --; a bound session's digest read as bound; an MCP host's token with its host's app and levels of the clear, its apps read once (SELECT ... LEFT JOIN)",
    authorizationServer: "the authorization server's statements: two flows written, each returned and signed in, one denied and one approved with its code minted in the decision's statement; a third's return given back and taken again; the code read and redeemed behind the subject's shared lock, its family, refresh and gbe_ written from it; the refresh read and renewed, then presented again and its family closed in the statement; a code's and a refresh's replays closing their families by id; and every family of the subject closed behind its exclusive lock, its logout epoch raised past the clock and, for a closure's attempt of an order read before, refused (INSERT, UPDATE ... RETURNING, WITH UPDATE ... INSERT ... SELECT, SELECT ... JOIN)",
    administrationCaller: "an administration route's caller read in one statement -- the session with its use, the project, the subject's grant and membership -- and the administrator a write selects from, of the administrator's session alone (SELECT)",
    discovery: "the discovery of the workspaces in one statement: the live session, and a page of the projects its subject owns, holds a live grant in or is a member of through a live Space, each with the grants rebuilt; the page after the last one, empty; under another key, no session (SELECT ... LEFT JOIN LATERAL)",
    apps: "the apps' statements, each one with its caller's read: an app created from the administrator's session with its audit line, its operation named again and read on its own, listed, read, updated at its revision and at any, a host's app approved for the clear with its audit line and asked again, an agent's app none, removed with its keys revoked, removed again (INSERT ... SELECT ... ON CONFLICT DO NOTHING, SELECT, SELECT ... FOR NO KEY UPDATE, UPDATE ... FROM ... RETURNING)",
    projectSettings: "the project's settings: the records' switch set off, then on again, from the administrator's session, each with its audit line, and from the data plane's session nothing written (WITH ... UPDATE ... FROM ... RETURNING, INSERT ... SELECT)",
    auditSweep: "the audit's sweep: a line written past its life, and a release's line its statement wrote, past its term, deleted in one batch, its read a range of each table's ends, and the lines within their year and the policy's changes kept (WITH (SELECT ... ORDER BY ... LIMIT) UNION ALL (SELECT ... ORDER BY ... LIMIT) ORDER BY ... LIMIT, DELETE ... USING ... RETURNING, two tables)",
    signInSweep: "the sign-ins' sweep: a row of each table written past every reading of it, deleted in lots, a family after its token and its credential, the code it was made from with it, and a session after its child; a lot more finding none, and the rows the steps before wrote kept (WITH DELETE ... = ANY (ARRAY(SELECT ... FOR UPDATE SKIP LOCKED)) ... RETURNING, five tables)",
    accountSweep: "the accounts' sweep: one no row names deleted behind the table's lock, and every account the steps before wrote, each named, kept (SELECT, SET LOCAL, LOCK TABLE ... NOWAIT, DELETE)",
    deletions: "the deletions, each with its caller's read: a Space of a project of the subject's marked deleted, the key that writes in it revoked in the same transaction, and asked again; a step of the Space put off on its row, its pause past, and the worker's deletion of the Space in steps, its put-off cleared, its creation's key kept in a receipt, an identity step and its upkeep asked, and none left after; the upkeep's asks claimed, one put off and taken again, each run as the role under its MAINTAIN -- a table vacuumed and analyzed, a Space's words' index rebuilt and its partitions vacuumed, and the indexes that keep an account taken for good, in the round its deletion begins, each rebuilt, what a rebuild cut short left beside one dropped first by the function that may -- and served, and no next one due; a session that holds a table as a vacuum does cut short for a Space's making that waits for it, and the upkeep's turn taken there behind that making; the project marked deleted under its row's lock, and asked again, a step of it put off on its row; its Space and its own rows deleted in steps, then its row; a document of the Space deleted, its Space's counter moved in the statement that reads the administrator, its row then locked FOR UPDATE with its audit line (WITH ... UPDATE ... FROM ... RETURNING, UPDATE ... WHERE ... IN (SELECT ... FOR UPDATE), SELECT ... FOR UPDATE SKIP LOCKED, WITH DELETE ... INSERT ... ON CONFLICT, WITH RECURSIVE ... INSERT ... ON CONFLICT DO UPDATE, UPDATE ... WHERE (...) = (SELECT ... FOR UPDATE SKIP LOCKED), VACUUM (FREEZE, INDEX_CLEANUP ON, ANALYZE), REINDEX INDEX CONCURRENTLY, WITH ... SELECT ... FOR UPDATE)",
    policy: "a project's policy: its exit switches read, two families set from the administrator's session, each with its audit line, one set again and nothing written, one from the data plane's session and nothing written, and both set back on request; the project read FOR KEY SHARE behind the administrator alone (WITH ... SELECT ... FOR KEY SHARE, INSERT ... SELECT ... ON CONFLICT DO UPDATE ... WHERE ... RETURNING, INSERT ... SELECT)",
    people: "the people's statements, each one with its caller's read: an administrator added from the administrator's session with their account and the audit line, added again and read on its own, and a member of the Space the same; who administers the project and the Space's members listed, a page and the next; the member removed, and again; the administrator's grant ended behind their exclusive lock, and again; each write behind its caller's shared lock (WITH ... SELECT pg_advisory_xact_lock_shared, SELECT ... FOR NO KEY UPDATE, SELECT ... FOR SHARE, INSERT ... SELECT ... ON CONFLICT DO NOTHING ... RETURNING, INSERT ... SELECT ... ON CONFLICT DO UPDATE ... RETURNING, UPDATE ... FROM ... RETURNING, SELECT)",
    closingGrants: "the closing grants' statements, each with its caller's read, a write behind its caller's shared lock with its caller read again: a grant of the Space and one of a type, each naming the app and the subject's key by its lineage, with its audit line; the first asked again with its key, nothing written, and its operation read on its own; one naming a key of no lineage of the project, nothing written; the grants listed, a page and the next; each deleted with its audit line, the first again, nothing deleted (WITH ... SELECT pg_advisory_xact_lock_shared, SELECT ... FOR SHARE, INSERT ... SELECT ... ON CONFLICT DO NOTHING ... RETURNING, DELETE ... USING ... RETURNING, SELECT)",
    delegation: "the delegation's statements behind the subject's lock: a key issued from the administrator's session and its operation asked again, the read after zero rows, a rotation that locks and reads the key it replaces first, an adoption that revokes it, the keys listed and read, a key revoked, and the killers -- the common statement on a second administrator's keys in the project, and the revocation of every key a subject holds; and the operator's bar's account of a subject read again (SELECT pg_advisory_xact_lock, INSERT ... SELECT ... ON CONFLICT DO NOTHING, SELECT ... FOR NO KEY UPDATE, UPDATE ... FROM, INSERT ... SELECT DISTINCT)",
    creations: "a project made by the administrator's session with its owner's account and its root's wrap, and a Space of it with its epoch key's wrap, its commit's tables held first as the upkeep holds them and last against their writers, each in a transaction of its own; the operation taken again writing nothing, another key's proof writing nothing; each read again by its operation, its wrap with it (WITH INSERT ... SELECT ... ON CONFLICT DO NOTHING, INSERT, SELECT)",
    apiKeyRead: "the key read on its own finds the key holding: its digest, its client's thumbprint, its holder's grant and barrier, its app; and with another client's thumbprint says so (SELECT)",
    sealedFacts: "the sealed route's first statement: the live session with its keys, the write facts, the roots in service, the wraps of the current epoch, the job of (subject, key), the known names and, of a typed write, its version with the keys its type's records write (SELECT)",
    sealedFactsUnderKey: "the sealed route's first statement under a key: the key holding with its client's key, the Space's write facts with no subject's, the roots, the wraps of the current epoch, the job of (lineage, key), the known names and, of a typed write, its version with the keys its type's records write; naming an end user, her row of the key's app with it, and for an id no row holds, none; under another client's key, says so (SELECT, LEFT JOIN)",
    sessionLogout: 'a logout revokes the session, and the read finds it no more (UPDATE)',
    sessionRevokeSubject: "the revocation of every session of the subject not revoked yet, behind the subject's exclusive lock (SELECT pg_advisory_xact_lock, UPDATE)",
    sessionBar: "the subject barred with its sessions revoked, and a mint after it reads the barrier and inserts nothing (INSERT ... ON CONFLICT DO NOTHING, UPDATE, SELECT)",
    sessionReadmit: 'the barrier lifted, once (DELETE ... RETURNING)',
    queueClaim: "the ingest's queue: an ingest of a subject a kill has ended since its order, refused on its logout epoch's row read FOR SHARE; a write's page held and its version's first stage enqueued with its wake-up, its operation asked again and the same job named, the stage claimed under a lease, read as held, put back, claimed again, handed back, claimed, and finished (INSERT ... ON CONFLICT DO UPDATE ... RETURNING, SELECT pg_notify, UPDATE ... FROM a SELECT ... FOR UPDATE SKIP LOCKED, SELECT, UPDATE)",
    queueReadUnderSession: "the ingest's queue: a job's state under a session, in one statement -- the live session, and the job of its project and of its subject, its version's later stages where they are asked for; none for a job no row holds (SELECT ... LEFT JOIN)",
    queueSucceed: "the ingest's queue: a job's success written in a transaction, under its lease and its project's incarnation, as a stage's fence writes it, and a success with nothing written in one statement under the same condition (UPDATE ... RETURNING, SELECT)",
    queueRecover: "the ingest's queue: a lease past its end taken back, the next instant due read, and the jobs finished past their retention swept (UPDATE, SELECT ... UNION ALL, DELETE)",
    queueUnderApiKey: "the key's write: a job enqueued off the key's own row with its thumbprint and none with another's, a write naming a memory it replaces, read under the key's reader, and the job read under the key, its version's later stages where they are asked for (INSERT ... SELECT ... ON CONFLICT DO UPDATE ... RETURNING, SELECT ... LEFT JOIN)",
    versionOrder: "the receipt: a page of a new version received with the document's row, the version's receipt and the page's count written, the same page again with the receipt read and the page's count written again, another list's at 0, a page sent alone refused while the version is open and admitted naming it closed, its set merged and the closed receipt completed, a connector item's writes its document's versions, each held page carrying its version and its order (INSERT ... ON CONFLICT DO UPDATE ... RETURNING, UPDATE ... FROM)",
    memoryOrder: "a memory written again under its id: two writes of no source under one memory id enqueued, the id's row written and moved on, each job carrying its version and its receipt's ticket, and a page under it refused (GB008) (INSERT ... ON CONFLICT DO UPDATE ... RETURNING)",
    stageOne: "the stages' writer: a document's pages received by the route's statement -- a version of three pages sent whole, one masked before an erasure that has committed since, a write naming another list, and a page sent alone, a version of its own --; the first stage of each claimed and read on one snapshot; the newer's committed in one transaction -- its transition naming the mark, its fingerprint and the Space's publication, the write gate, its passages, its table's lines and its forms, each page's registry, the pages it read ended taken, superseded, of another list and refused, its next stage's job and a second job of that stage --; and the older's transition refused by the guard, its job ended older_version (SELECT ... json_agg, UPDATE ... WHERE ... FOR SHARE, SELECT DISTINCT, INSERT, WITH ... FOR SHARE, UPDATE, SELECT pg_notify)",
    stageTwo: "its second stage, claimed with the stage's second job: read at stage 2 with the dictionaries of the writes its passages name; an erasure committing under it, its transition moving no row and its transaction rolled back; read again and committed -- the brief's derived write registered, its identity claimed and its registry saved, the brief on the document's row, the third stage enqueued --; and the second job's transition finding the stage done, its job ended with nothing written (UPDATE ... WHERE ... FOR SHARE, INSERT, WITH INSERT ... ON CONFLICT DO UPDATE ... RETURNING, UPDATE ... RETURNING)",
    stageThree: "its third stage: read at stage 3 with the project's catalog and the brief, and a key's row looked for; its transition naming the records' mark with its table's coverage, its type brought to the catalog under its writer's lock, a seeding of its name handed back by a read of its own, the records' derived write with an identity proposed twice, a record of the document with its participant and no membership, and the table's values given their subjects; the record read once with its participant, through a graph's traversal from it (SELECT pg_advisory_xact_lock, WITH ... INSERT ... ON CONFLICT DO NOTHING, SELECT, INSERT, UPDATE, WITH ... SELECT)",
    stageReplaced: "a new version replacing the one a reader sees: its first stage deleting the version before -- its passages, its forms, its record -- and retiring the namespaces no row names any more; a version every page of which was masked before an erasure, its pages refused with no transition while the stage's lease holds its job; and a later stage of a replaced version ending with nothing written, under the write gate; and a page held for a version never completed, ended past its document's horizon (SELECT DISTINCT, DELETE ... RETURNING, SELECT ... FOR UPDATE, DELETE ... NOT EXISTS, UPDATE, SELECT ... GROUP BY ... HAVING, UPDATE ... FROM)",
    feed: "what changed in the subject's Space, in one statement each: the window of its changes past no ticket, its version's stages among them, under the read rule, and narrowed to a type none holds, nothing (SELECT ... UNION ALL ... LEFT JOIN)",
    feedFacts: "the feed's first statement, a session's, a key's as its app and as its end user: the credential, the project, the Spaces the gate reads of each and the identity classes' generation (SELECT ... LEFT JOIN, LATERAL)",
    tombstoneSweep: "the tombstones' sweep: one written past its keep deleted, its read a range of their index, then none; one within its keep kept (WITH SELECT ... ORDER BY ... LIMIT, DELETE ... USING ... RETURNING)",
    lockedWriteFactsOfKey: "a stage's commit's facts of a key's job, in one statement: the project, the holder's grant and the Space FOR SHARE, the key's row last (SELECT ... FOR SHARE)",
    wrapsMint: "the masker's wraps: a workspace's root in service and a Space's epoch key, written by the minting's inserts (INSERT)",
    wrapsRotation: "the rotation of K_wrap: the kid's wraps read a page at a time, from the first and after a cursor, written again under a new kid and once more over themselves, and the old kid's rows deleted once their re-wrap is written (SELECT, INSERT ... ON CONFLICT DO NOTHING, DELETE ... RETURNING)",
    registryReads: "the registry's part of a job, read again: the map of an identity and the wraps a reseal goes between (SELECT)",
    identityPublication: "a generation of the project's identities published: its own row and its link in one transaction under the project's lock, the generations past their bound deleted (SELECT pg_advisory_xact_lock, INSERT, DELETE)",
    identityInputs: "the inputs of the project's classes, each write one statement from the administrator's session behind their shared lock, with its audit line: a manual link, a veto replacing it, the link again replacing the veto; and every input read with its identities' types (WITH ... SELECT pg_advisory_xact_lock_shared, DELETE ... USING, INSERT ... SELECT ... ON CONFLICT DO UPDATE ... RETURNING, SELECT)",
    identityClasses: "the writer of the project's classes, a link, an unmerge, the unmerge asked again with its key and the removal of its cut, each one transaction: the project's lock of identities taken in a statement of its own with the transaction's level, every input read with the caller and the outcome its key names, the operation's written with its outcome and the generation published, nothing written asked again (SELECT pg_advisory_xact_lock, current_setting, WITH ... SELECT, INSERT, DELETE)",
    storeClasses: "the tools' reads of a tag's class at the generation the project's classes stand at: the records and their counts, the passages and theirs, the roles, the name pairs both ways, the forms written as one, the places in passages and in records, a graph's traversal with its records' participants and its start's places, each in its one statement with its class read by index; and the classes a model is told, by the search it answers from and by a step's read of their key (WITH ... SELECT ... ARRAY(...), SELECT ... FROM ROWS FROM)",
    identityList: "an administrator's list of the project's identities: masked, the page with each identity's class and its counts by the passages' tags; in clear, the same with the writings of its forms, their wraps, the levels again and the audit line written; a session that no longer holds, refused; and the edge's caller, its credential with its subject's facts of the project (WITH ... SELECT ... LATERAL, WITH ... INSERT ... RETURNING, SELECT ... LEFT JOIN)",
    personErasures: "a person's erasure as an administrator asks it: proposed, its candidates' passages read, confirmed with its audit line, its operation read again and its record's state read, the project's erasures listed and those not finished past it, each one statement (WITH RECURSIVE ... SELECT, INSERT ... ON CONFLICT DO NOTHING, SELECT ... LATERAL)",
    personRequests: "a person's requests: a member's asking, one statement beside her caller's read, the project's erasure mark held FOR SHARE, written and asked again finding it; read by her; an end user's asking under her app's key, read first and written under the key read again, and read by her; the open ones listed, a page and the next; and one closed by an administrator behind their lock, with its audit line (WITH ... SELECT ... FOR SHARE, INSERT ... SELECT ... ON CONFLICT DO NOTHING ... RETURNING, SELECT ... LEFT JOIN, UPDATE ... FROM ... RETURNING)",
    erasureMaterial: "what the masker reads of a person's stores at her erasure: an identity's value, or the one a page held for its version carries, with the wraps of its epoch, or its canonical kept past its Spaces, and the workspace's roots, in one statement; and a write's dictionary held FOR UPDATE with its wraps, then replaced (SELECT ... DISTINCT ON, SELECT ... FOR UPDATE, DELETE, INSERT ... SELECT)",
    identityErasure: "a person's identities erased in one transaction: the mark moved, the project's lock of identities, the stores read for a row still holding her, each class she joined taken from the generations kept, her pairs' audit lines rewritten, her identities deleted with what names them, and the classes published again (UPDATE, SELECT pg_advisory_xact_lock, DELETE ... USING, UPDATE, DELETE, INSERT)",
    erasureRecord: "the record of a person's erasure as its runner takes it: claimed under a lease, each step written under it, sent back from her identities' step to the stores', ended clearing what names her, let go, and the next one due read (UPDATE ... FOR UPDATE SKIP LOCKED, UPDATE ... RETURNING, SELECT min)",
    endUserDeletion: "an app's end user deleted under its key, in two statements: the key read with her row, then her row marked under the key read again with its audit line, marked again writing nothing and read as none; a step of her purge put off on her row and the next instant due read; then each step of it, her claim, what is left of her rows, her requests' asker cleared and her row deleted with its upkeep asked (SELECT ... LEFT JOIN, WITH ... UPDATE ... INSERT, SELECT ... FOR UPDATE SKIP LOCKED, DELETE)",
    accountErasure: "a person's erasure by her account: confirmed alone and beside an identity the project does not hold; her account closed behind its exclusive lock, no live project giving her a right, her sessions and families ended and her epoch raised, and closed again; each part of what she wrote taken by her namespace, a document with its fence, her jobs, her conversation locked with its turn and the write that turn names, a turn she sent in another's conversation with its answer, her memory ids, her requests and the types she created with her id cleared; the instant its attempts are over, and the one her session's key is read until, the rows of her sign-ins deleted and her epoch while it is the one raised; the record's account's columns written under its lease (WITH RECURSIVE ... INSERT, SELECT pg_advisory_xact_lock, SELECT max, UPDATE, WITH DELETE, DELETE ... RETURNING)",
    identityStep: "a project's identity step as its runner takes it: asked, claimed under a lease, its inputs read in one snapshot -- the documents present, their passages, their writes' dictionaries and wraps, the names' values, the inputs, the archives --, a slice past its budget kept and put back, taken again, and one whose rows are kept and its generation published under the mark and the lock of identities, its stale rows deleted, let go after a failure, the next one due read, and the generations from before a deletion's publication deleted (INSERT ... ON CONFLICT DO UPDATE, UPDATE ... FOR UPDATE SKIP LOCKED, SELECT ... JOIN, WITH INSERT ... ON CONFLICT DO NOTHING, WITH DELETE, SELECT min)",
    spaceTypes: "a Space of the project with a document, a record of no document, a member and a name's one value marked deleted, and the worker's deletion of it in steps: its document locked and deleted, the automatic types it may leave with no user read and locked, none here; its record; the value read with its wraps, then deleted, its name kept, under the project's mark held FOR SHARE; its member; its row deleted and its upkeep asked; the name it kept checked again, none of the project's texts keying it, and kept keyless, none owed after (SELECT ... FOR UPDATE, WITH ... SELECT ... FOR UPDATE, WITH DELETE ... RETURNING ..., WITH ... SELECT ... FOR SHARE, DELETE, INSERT ... ON CONFLICT DO NOTHING, WITH ... INSERT ... ON CONFLICT DO UPDATE, WITH ... SELECT ... FOR UPDATE SKIP LOCKED, WITH UPDATE ...)",
    dayBatch: "a day's batch of identities served: a name with its value no row holds, a name kept keyless and an id the registry holds no more, the first's handles asked, each tested, the held ones tested again under the batch's lock and the unknown let go, the two names retired in one erasure of identities that lets them go and asks the upkeep of what it took (SELECT ... FOR UPDATE, WITH UPDATE ... SELECT, WITH UPDATE ... INSERT ... ON CONFLICT DO UPDATE)",
    cleanup: 'the fixtures are deleted, and every table written to is empty again',
} as const;

/** One step of the report: its name, and, when it failed, the SQLSTATE and the server's message, or why it was wrong. */
export type Step = { step: string; ok: boolean; code?: string; message?: string };

/** The report among the process's lines, or undefined when no line holds one. */
export function readReport(out: string): Step[] | undefined {
    for (const line of out.split('\n')) {
        let value: unknown;
        try {
            value = JSON.parse(line);
        } catch {
            continue;
        }
        const steps = (value as Record<string, unknown> | null)?.[REPORT_TAG];
        if (Array.isArray(steps) && steps.every((s) => typeof s === 'object' && s !== null && typeof s.step === 'string' && typeof s.ok === 'boolean')) {
            return steps as Step[];
        }
    }
    return undefined;
}

/** What is wrong with a report as a whole: a step it holds twice, one it does not hold, one it should not hold. */
export function reportFaults(steps: readonly Step[]): string[] {
    const names = steps.map((s) => s.step);
    const want = Object.values(STEP) as string[];
    return [
        ...want.filter((n) => !names.includes(n)).map((n) => `the run did not report the step "${n}"`),
        ...names.filter((n, i) => names.indexOf(n) !== i).map((n) => `the run reported the step "${n}" twice`),
        ...names.filter((n) => !want.includes(n)).map((n) => `the run reported a step it has no name for, "${n}"`),
    ];
}

/**
 * A control: what the installing role applies before a run and undoes after it; the steps that run must find red, each with its
 * SQLSTATE or null for a step red by its own reading, every other green; under `unrun`, the only functions of the census in which
 * the run leaves some place unreached (tools/db/sql-census.ts). tools/db/check.test.ts judges each.
 */
export type ServiceRoleControl = {
    id: string;
    apply: (database: string) => string[];
    restore: (database: string) => string[];
    red: Readonly<Record<string, string | null>>;
    unrun?: readonly string[];
};

const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

/**
 * Operators and functions of exact types in pgvector's schema, each answering wrong. Under the database's path, `pg_catalog, extensions,
 * pg_temp`, each stands for the catalog's polymorphic or coerced candidate whatever the path's order: && and @> on text[] answering false
 * empty the entity-anchor lookup, a -> of two jsonb takes every -> of a literal. The client's path, the catalog's, takes none.
 */
const HOMONYMS: readonly string[] = [
    "CREATE FUNCTION extensions.gate_homonym_no(text[], text[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT false'",
    'CREATE OPERATOR extensions.&& (LEFTARG = text[], RIGHTARG = text[], FUNCTION = extensions.gate_homonym_no)',
    'CREATE OPERATOR extensions.@> (LEFTARG = text[], RIGHTARG = text[], FUNCTION = extensions.gate_homonym_no)',
    "CREATE FUNCTION extensions.gate_homonym_arrow(jsonb, jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS 'SELECT NULL::pg_catalog.jsonb'",
    'CREATE OPERATOR extensions.-> (LEFTARG = jsonb, RIGHTARG = jsonb, FUNCTION = extensions.gate_homonym_arrow)',
    "CREATE FUNCTION extensions.gate_homonym_arrow_text(jsonb, jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT NULL::pg_catalog.text'",
    'CREATE OPERATOR extensions.->> (LEFTARG = jsonb, RIGHTARG = jsonb, FUNCTION = extensions.gate_homonym_arrow_text)',
    "CREATE FUNCTION extensions.gate_homonym_false(float8, int4) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT false'",
    'CREATE OPERATOR extensions.= (LEFTARG = float8, RIGHTARG = int4, FUNCTION = extensions.gate_homonym_false)',
    'CREATE OPERATOR extensions.> (LEFTARG = float8, RIGHTARG = int4, FUNCTION = extensions.gate_homonym_false)',
    "CREATE FUNCTION extensions.gate_homonym_zero(float8, int4) RETURNS float8 LANGUAGE sql IMMUTABLE AS 'SELECT 0::pg_catalog.float8'",
    'CREATE OPERATOR extensions.+ (LEFTARG = float8, RIGHTARG = int4, FUNCTION = extensions.gate_homonym_zero)',
    "CREATE FUNCTION extensions.to_jsonb(text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS 'SELECT ''null''::pg_catalog.jsonb'",
    "CREATE FUNCTION extensions.unnest(text[]) RETURNS SETOF text LANGUAGE sql IMMUTABLE AS 'SELECT NULL::pg_catalog.text WHERE false'",
    "CREATE FUNCTION extensions.unnest(date[]) RETURNS SETOF date LANGUAGE sql IMMUTABLE AS 'SELECT NULL::pg_catalog.date WHERE false'",
    "CREATE FUNCTION extensions.jsonb_path_query_array(jsonb, text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS 'SELECT ''[]''::pg_catalog.jsonb'",
    "CREATE FUNCTION extensions.convert_to(text, text) RETURNS bytea LANGUAGE sql IMMUTABLE AS 'SELECT ''''::pg_catalog.bytea'",
    "CREATE FUNCTION extensions.hashtextextended(text, int4) RETURNS int8 LANGUAGE sql IMMUTABLE AS 'SELECT 0::pg_catalog.int8'",
];

/** What undoes HOMONYMS: each operator, then each function. */
const HOMONYMS_DROPPED: readonly string[] = [
    'DROP OPERATOR extensions.&& (text[], text[])', 'DROP OPERATOR extensions.@> (text[], text[])',
    'DROP OPERATOR extensions.-> (jsonb, jsonb)', 'DROP OPERATOR extensions.->> (jsonb, jsonb)',
    'DROP OPERATOR extensions.= (float8, int4)', 'DROP OPERATOR extensions.> (float8, int4)', 'DROP OPERATOR extensions.+ (float8, int4)',
    'DROP FUNCTION extensions.gate_homonym_no(text[], text[])', 'DROP FUNCTION extensions.gate_homonym_arrow(jsonb, jsonb)',
    'DROP FUNCTION extensions.gate_homonym_arrow_text(jsonb, jsonb)', 'DROP FUNCTION extensions.gate_homonym_false(float8, int4)',
    'DROP FUNCTION extensions.gate_homonym_zero(float8, int4)', 'DROP FUNCTION extensions.to_jsonb(text)',
    'DROP FUNCTION extensions.unnest(text[])', 'DROP FUNCTION extensions.unnest(date[])',
    'DROP FUNCTION extensions.jsonb_path_query_array(jsonb, text)', 'DROP FUNCTION extensions.convert_to(text, text)',
    'DROP FUNCTION extensions.hashtextextended(text, int4)',
];

/** The five statements the role must be refused, each a step. */
const REFUSALS: readonly string[] = [STEP.dropTable, STEP.createTable, STEP.alterTable, STEP.truncate, STEP.dropSchema];

/**
 * The steps that read the memories, and what follows from the first refused: a statement is refused when it starts. A first stage reads the
 * namespaces of the records of the version it replaces, even of none: refused there, its later stages are never enqueued, their steps and the
 * feed's, reading no change, red by their reading. A Space's purge reads whether it holds a record, its records' types; a search, what displaces its rows;
 * a typed write, the keys that its type's records write.
 */
const READS_MEMORIES: Readonly<Record<string, string | null>> = {
    [STEP.storeReads]: '42501', [STEP.toolReads]: '42501', [STEP.agentReads]: '42501', [STEP.answerInClear]: '42501', [STEP.computeReads]: '42501', [STEP.storeErasure]: '42501',
    [STEP.passageSearch]: '42501', [STEP.passageSearchInClear]: '42501',
    [STEP.storeClasses]: '42501', [STEP.identityErasure]: '42501', [STEP.dayBatch]: '42501', [STEP.endUserDeletion]: '42501', [STEP.accountErasure]: '42501', [STEP.turns]: '42501',
    [STEP.chatDeletions]: '42501',
    [STEP.stageOne]: '42501', [STEP.stageTwo]: null, [STEP.stageThree]: null, [STEP.stageReplaced]: '42501', [STEP.feed]: null,
    [STEP.spaceTypes]: '42501', [STEP.deletions]: '42501', [STEP.cleanup]: '42501', [STEP.projectSettings]: '42501',
    [STEP.sealedFacts]: '42501', [STEP.sealedFactsUnderKey]: '42501',
};

/** A control that takes one table privilege from the role, and gives it back. */
const without = (privilege: string, table: string, red: Readonly<Record<string, string | null>>, unrun?: readonly string[]): ServiceRoleControl => ({
    id: `a table privilege taken from the role: ${privilege} on core.${table}`,
    apply: () => [`REVOKE ${privilege} ON core.${table} FROM ${q(SERVICE_ROLE)}`],
    restore: () => [`GRANT ${privilege} ON core.${table} TO ${q(SERVICE_ROLE)}`],
    red,
    ...(unrun === undefined ? {} : { unrun }),
});

export const SERVICE_ROLE_CONTROLS: readonly ServiceRoleControl[] = [
    // Two statements of the service name pgvector's types and its operator, the search's (passageSearch.ts) and the tools' nearest
    // records (storeReads.ts), each with its schema (packages/db/src/index.ts says why): with that schema closed both are refused
    // in each step that runs one, and every other step is green.
    {
        id: "the schema pgvector lives in, closed to the role",
        apply: () => [`REVOKE USAGE ON SCHEMA "extensions" FROM ${q(SERVICE_ROLE)}`],
        restore: () => [`GRANT USAGE ON SCHEMA "extensions" TO ${q(SERVICE_ROLE)}`],
        red: { [STEP.passageSearch]: '42501', [STEP.passageSearchInClear]: '42501', [STEP.toolReads]: '42501', [STEP.storeClasses]: '42501' },
    },
    // The four table privileges the service's statements use, each taken away in turn: every one of
    // them carries a step, and a step that stopped using it would otherwise stay green unnoticed. The service
    // updates the memories where an erasure rewrites a record, and where a change of the masking profile withholds one.
    without('UPDATE', 'memories', { [STEP.storeErasure]: '42501', [STEP.projectSettings]: '42501' }),
    without('SELECT', 'memories', READS_MEMORIES),
    // Without INSERT the stores' record is never written, and its participant is refused by its record's key (23503), so its read never runs; the erasure's
    // record and the purged Space's are refused, so the erasure's functions, a document's deletion at a request, the Space's steps, with the change rows they
    // delete beside its documents, and the upkeep's ask beside its change rows are never called, but for the upkeep its Spaces ask, a writer's documents deleted
    // all the same, each with its tombstone; the third stage's record is refused at insertRecords' first statement, so its participants, units and passages'
    // values are never written: the census names those places and no other. The stages after it still run, for the version that replaces it replaces one with no record.
    without('INSERT', 'memories', { [STEP.write]: '42501', [STEP.storeReads]: '23503', [STEP.answerInClear]: null,
        [STEP.storeErasure]: '42501', [STEP.stageThree]: '42501', [STEP.spaceTypes]: '42501' }, [
        'passagesLot', 'briefsLot', 'recordsLot', 'messagesLot', 'heldPagesLot', 'administeredRows', 'erasePersonRows', 'administeredAfter', 'unitRewritten', 'typeRows', 'typesLocked', 'othersInClear', 'documentsHolding', 'documentsRead', 'lockDocuments', 'herRows', 'subjectsAsPlaces', 'herMessages', 'rewritePassage', 'spansCleared', 'copiesOf', 'copiesTaken', 'keepersOf', 'givenAgain', 'changesRewritten', 'askUpkeep', 'walkHeld', 'derivedWrites', 'eraseDocument', 'bindingsTaken', 'spaceStep', 'clearRecordVectors',
        'changesGone', 'documentsDeleted', 'StageTransaction.insertRecords', 'StageTransaction.recordsVocabulary', 'StageTransaction.attributePassages']),
    // A document's first stage deletes the records of the version it replaces, even of none, as a document's deletion does its own: refused there, its later stages and the feed are red by
    // their reading, as where the role may not read the table, and so is a Space's purge, whose document no step took.
    without('DELETE', 'memories', { [STEP.storeErasure]: '42501', [STEP.accountErasure]: '42501', [STEP.deletions]: '42501', [STEP.chatDeletions]: '42501',
        [STEP.stageOne]: '42501', [STEP.stageTwo]: null, [STEP.stageThree]: null, [STEP.stageReplaced]: '42501', [STEP.feed]: null, [STEP.spaceTypes]: null }),
    // A server that refuses the connection answers every statement 42501, the refusals' own code:
    // each step is red, and the five refusals by their own reading, since no session connected.
    {
        id: 'the database closed to the role: CONNECT taken from PUBLIC',
        apply: (database) => [`REVOKE CONNECT ON DATABASE ${q(database)} FROM PUBLIC`],
        restore: (database) => [`GRANT CONNECT ON DATABASE ${q(database)} TO PUBLIC`],
        red: Object.fromEntries(Object.values(STEP).map((step) => [step, REFUSALS.includes(step) ? null : '42501'])),
    },
    // The owner of a schema may drop or create anything in it, whoever owns what is there; ALTER and
    // TRUNCATE ask for the table's owner and a privilege of its own, and stay refused. Changing the
    // owner folds the role's USAGE into the owner's entry, so undoing it grants USAGE again.
    {
        id: "the schema's ownership given back to the role",
        apply: () => [`ALTER SCHEMA core OWNER TO ${q(SERVICE_ROLE)}`],
        restore: () => [`ALTER SCHEMA core OWNER TO ${q(SERVICE_OWNER)}`, `GRANT USAGE ON SCHEMA core TO ${q(SERVICE_ROLE)}`],
        red: { [STEP.dropTable]: null, [STEP.createTable]: null, [STEP.dropSchema]: null },
    },
    // Every step green: no homonym is taken under the client's own path.
    {
        id: 'operators and functions of exact types made in the schema pgvector lives in',
        apply: () => [...HOMONYMS],
        restore: () => [...HOMONYMS_DROPPED],
        red: {},
    },
    // Last: nothing runs after it but the teardown, which drops the database it leaves. Every step green: the client
    // starts each connection under its own path, and reads none of the database's.
    {
        id: "the search path taken from the database",
        apply: (database) => [`ALTER DATABASE ${q(database)} RESET search_path`],
        restore: () => [],
        red: {},
    },
];

/** How a control's run differs from what it declares: a step red that should be green, green that should be red, or red with another SQLSTATE. */
export function controlFaults(control: ServiceRoleControl, steps: readonly Step[]): string[] {
    const faults: string[] = [];
    for (const s of steps) {
        const declared = Object.hasOwn(control.red, s.step);
        if (!declared && !s.ok) faults.push(`"${s.step}" is red, where the control declares it green: ${[s.code, s.message].filter(Boolean).join(' ')}`);
        if (declared && s.ok) faults.push(`"${s.step}" is green, where the control declares it red`);
        const code = control.red[s.step];
        if (declared && !s.ok && code !== null && s.code !== code) faults.push(`"${s.step}" is red with ${s.code ?? 'no SQLSTATE'}, where the control declares ${code}`);
    }
    return faults;
}
