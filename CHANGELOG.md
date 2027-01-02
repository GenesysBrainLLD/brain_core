# Changelog

Every change of brain_core that whoever installs, calls or runs it would notice, release by release. The form is [Keep a Changelog
1.1.0](https://keepachangelog.com/en/1.1.0/)'s, the numbers [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html)'s. What a
release may change, how to upgrade and how to go back is [Releases, compatibility and upgrades](docs/guide/releases.md).

## [Unreleased]

### Upgrade notes

- **`gb --admin` keeps the administrator's session in the system's keychain for the 15 minutes the core gives it**, and signs in once. For
  those minutes whoever runs as you, a coding agent among them, can act as the administrator, and nothing opens. To keep none, as before:
  `--no-keep` on the line, or your profile's `gb profile add` line again with `--no-keep --force`.
- **Unset `GB_API_KEY` and `GB_CLIENT_KEY` where you do not use them.** One set and empty, as a CI leaves a secret it was not given, now
  stops every command that asks the core for anything, and the local MCP server: some went on with a session, as somebody else.
- **A program that reads `gb`'s help under a pseudo-terminal asks for `--format json`**: with no format asked, help is now a person's text
  there. Any other answer stays JSON at a terminal as well.
- **Where a person was erased, or a project or an app's end user deleted, under 1.0.x, the worker rebuilds the indexes that may still hold
  an account's or an end user's identifier**, once, after its first start, while everybody goes on reading and writing: the making of a
  Space alone waits, for the index under way (below). Keep free one and a half times as much disk as the largest of those indexes, for as
  long as it lasts, some half a minute for each on ten million rows: [the installation's
  guide](deploy/README.md#9-what-an-installation-holds-and-its-copies) prints their sizes.
- **Read `gb`'s exit status, never a line of its standard error, to know whether a command failed**: commands that succeed now say there
  what they did.
- **Make the copy before you upgrade, and keep it: it is the one way back.** The schema moves, so 1.0.3 and older no longer start on the
  data once this release has. The guides make that copy at every upgrade, and put it back: [on a
  server](deploy/README.md#6-an-upgrade-and-the-schemas-evolution), [on a Mac](docs/guide/install-mac.md#11-upgrading). What is written after
  it is not in it, and what is deleted, erased or revoked after it is there again. The move is an index of the documents, what the clearing
  up after a deletion needs, a column of the types and two acts more that the audit log may hold. It is made at the first start: a fraction
  of a second for 200,000 documents and as many lines of the audit, and a second for every million end users of your apps. No row changes,
  and nothing is masked, read or embedded again.
- **Look at your model account's limits of a minute where your documents are dense.** One whose sections state fewer than 25 facts each asks
  for its records as before, a call a section. What a section states past them is asked for in calls of its own: of eight sections of some
  fifty facts, 24 calls and three times the input in the place of 8. On an account of a million tokens a minute an import of twenty such
  documents ends when it did, and one of twenty whose sections state some thirty facts a fifth later. An account of three requests a minute
  or fewer leaves parts of one unread, and the records tool says so.
- **While the model provider is away, `laterStages` says `queued`, where it said `failed` within seconds**: `--wait-all`, and a program that
  polls it, may wait for as long, a week at the most, unless you bound the wait. The worker's lines say `deferred` of it, `NOTICE`, and not
  `failed`, `ERROR`: an alarm on failures alone stays silent. A document left with no brief or no records by an outage before is sent again.

### Added

- **A type that typed writes alone fill.** An administrator who declares a type may leave it to typed writes: `gb --admin types declare …
  --typed-writes-only`, or `typedWritesOnly` in `declareType`. No text, a document or a memory, then gives a record of it, so a type that an
  app keeps its tickets in says where each stands by what was written under it alone. A note that says `[LB-1042] is waiting` is stored,
  searched and cited as any, and what it states is recorded under another type, such as an event. Who says nothing has what they had: texts
  fill the type too. `gb --admin types state <typeId> --typed-writes-only`, or `--no-typed-writes-only`, and `closeType` with
  `typedWritesOnly`, change it later: of a type that nobody declared `closeType` refuses it, `type_not_declared`, and of a built-in one
  `type_not_declarable`. The guide says [who fills a type](docs/guide/agents-together.md#who-fills-a-type).
- `gb --admin auth logout`, which was refused, ends the administrator's session that the keychain keeps, at the core and in the keychain.
  `gb auth logout` ends it with the data plane's, and so does `gb auth login --close-compromise`; a `gb auth login` of another person, kept
  in the keychain, ends the one of whoever was there before. A logout that could not end all says what may be left and what to run, its exit
  status not 0, or 0 where it ended a file's session beside a keychain that says nothing of what it keeps; and a command, or a shell,
  administers as one person to its end.
- **A profile that keeps no administrator's session**: `gb profile add … --no-keep` writes one under which each `gb --admin` signs in and
  ends its session with it, as `--no-keep` has it do on one line. `gb auth status` says so.
- **Help a person can read.** At a terminal, and with `--format text` anywhere, `gb --help` lists the commands by their groups, a line each
  within the terminal's width, and `gb <command> --help` prints its line, what it does, each flag it takes with what it is for and whether
  it is required, and an example from the guide. `gb --help --format text | less` reads the list page by page. Piped, or with `--format
  json`, help is JSON as before.
- A command's help in JSON names the flags every command takes too, `globalFlags`.
- **A document sent whole from the command line**, `gb memories ingest --document <path> --whole`: its pages are one version, which takes
  the document's place once all of it is written; pages that the file no longer has go. Cut short, the same line completes it within a
  week, with the same key. Refused whole as it is written (below), `--wait` and `--wait-all` say so, and the same line sends it again.
- **A write followed to its end.** `--wait-all`, on `gb memories ingest` and on `gb jobs get`, goes on past the write's job, whose end is
  its first stage's, until its brief and its records are written, minutes later on a long document. Its exit status says how the last stage
  ended: 0 where it succeeded, 2 where it was refused, 1 where it failed or was abandoned. It is 0 too where a later version of the document
  took the write's place: a program looks at the outcome before it reads the records. In NDJSON it prints the job at each state a stage is
  seen in, which may be fewer than it had, and on the standard error a line as each ends. Before a core of 1.0.x, which does not say how far
  they are, it says so and waits as `--wait` does.
- `getJob` and `edgeGetJob`, and so `gb jobs get`, the SDKs' `getJob` and `get_job` and the tool `genesysbrain_get_job`, answer how far a
  write's version has come past the job's own end: `laterStages`, a member for its brief and one for its records, each with its state, and
  its end and its outcome once it has ended. They answer it to whoever asks, `fields` `state,outcome,laterStages`, and to nobody else: a
  read that names no `fields` is answered as in 1.0.3.
- **A command says what it did.** Each command whose answer is empty -- the deletions, `gb keys revoke`, `gb auth logout` and `gb auth
  rotate-key` -- says it in a line on the standard error, by the id of the thing and of its Space, or its project. And `gb memories ingest`,
  `gb chat new` and `gb chat send`, where their line names no Space and the folder's manifest names several, say which one the write went
  to, the first. The local MCP server's ingest says it in its result, in a text after its answer's.
- **Lists on a line.** A flag whose value is a list of single values, such as `--unit-key`, `--operations` or `--spaces`, takes one JSON
  list too, `--unit-key '["berth","pilot"]'`, beside values parted by commas, which it takes as before. A value that begins with `[` is so
  read as JSON, and refused by `gb` where it is no such list; a name of `--clear` may still begin so. `--subject` takes a list a flag, its
  fields parted by commas, `--subject berth --subject pilot`, beside its one JSON value. `gb jobs get` takes `--fields` more than once, its
  lists joined, as other commands do. The refusal of a list of `gb types declare` that is no JSON, or is off its schema, shows a right one.
- **The erasures of a project, listed.** `gb erasures list`, `listErasures`, gives a project's administrators its persons' erasures, the first
  confirmed first: each by its id, its state and its instants, as `getErasure` says them, and never whom it is of. `--state` takes one state
  or several: `--state confirmed,erasing` lists those not finished, which the guide says to let end before you go back to an older release.
- A page of a list in NDJSON, which prints the list's items alone, says on the standard error that the list goes on, by the flag that asks
  for the next page, `--cursor`.
- `gb auth rotate-key` rotates a session kept in a file too, the one `GB_CREDENTIALS` names, into a new file, `--out <path>`. No file is
  written over: the one that kept the session is left to you to delete, and its key proves the session no more.
- **A sealed request that is off its form says where.** The core answered `envelope_invalid`, seal it again, whichever member was wrong. Its
  `issues` name that member now, and the form that stands there, as the edge says it of a request in clear; a name of the request's own, such
  as a field's under `where`, by its place, `position`. Nothing of what was sent is in the answer or in the log. The SDKs refuse in the same
  words what they hold before they seal. Their error's `problem` holds those issues then, and its `status`, null as before, says that the core
  answered nothing.
- **A type refused for a word says which.** A common word may be read as a name, such as `helpdesk` as an organization's, and
  `type_holds_data` gave the path of the whole text. Each issue says now where in it the words stand and what they were read as, and of the
  names which one. `gb types declare` prints the words beside it, from what it sent: the answer and the log never hold them.
- **A program can read why a tool refused its call.** Beside `error`, its words for a model, the reply's `data` holds a `code` --
  `document_not_found`, `type_not_found`, `record_not_found`, or `invalid_request` for a call to be written otherwise -- and a `nextStep`.
  It is still an answer, 200, and `gb tools` exits 0: it says the refusal on the standard error too.
- **Every answer names its request.** The core and the edge write `GB-Request-Id` on each, a success too, and by it whoever runs the
  installation [finds the request's line in the
  log](https://github.com/GenesysBrainLLD/brain_core/blob/main/deploy/README.md#7-what-the-processes-ask-of-the-deployment). Both SDKs give it
  as `requestId`, `gb` prints it with a refusal, and a refusal at an MCP server holds it. A failure of `gb`'s own, or of its MCP server's,
  which no request's id names, has you report what it says.
- **A write whose answer never came can be made again as the same write.** The SDKs' refusal holds in `write` what it was sent under, given by
  the call or made by the client: its Idempotency-Key, the memory's or the message's id, the zone. Made again soon with them it is the same
  write; much later, look first at what is there: an ingest's key is forgotten a day after its job ends. `gb` says the flags to add to the
  line. Of an API key, whose secret went with the answer, it says how to know it in the list, and the line that ends it and stores another in
  its place. A write refused before it was sent says that it was not made.
- **A set of records says what was not read for it.** A long document's last sections may be left unread, and a section read in part: the
  facts they state are in no record, and a count or a list came short with nobody told. The records tool, for an agent as for the one that
  answers, now says it on a set's first page and on its last, of any type that texts fill: under `documents_not_read_whole`, how many
  documents in the read's reach were read only in part, or not at all since a type proposed for them was refused, with their sections and the
  first five by their ids, and under `unread_note` that nobody knows whether anything of the type is missing, and where to look. Of more than
  a thousand it says that they are that many at the least, and names none; a reply that its rows fill has the counts alone. Documents that a
  1.0 release read are told of too. One that nothing was read of for another reason, as a short memory for which no type was chosen or a
  document whose records are still to come, is not. Where there is none to tell of, a reply is as it was, and costs nothing more.
- **The worker's line says why the provider refused.** `job_attempt_ended` holds `outcome.provider`, the outcome, the status and the
  provider's code, one of a closed set, as a search's line does: of each attempt that an answer of the provider's ended, one put off for a
  quota or for a provider that is away among them. It said `unlisted` of a key refused. Of a document whose text was not read whole for its
  records it says how many sections were left, too. The command of the deploy guide that counts the causes counts the worker's.

### Changed

- **The same call of the hosted MCP's ingest is the same write for five minutes.** A host that lost an answer and called
  `genesysbrain_ingest` again wrote the memory twice. The same call, by the same host for the same person and with the same arguments, is now
  answered with the first's job, `repeated` true, and writes nothing more; ten minutes on it is another write, and between the two either.
  The refusal of a write that may have been made says to call again, and to look for it first past the five minutes. So two notes alike that
  are meant as two are one within them, and two such calls under way at once may each be given a job, of the one memory. The tool's
  `idempotentHint` is true, as the local server's.
- **Both MCP servers say what an earlier call's job is worth.** A call of `genesysbrain_ingest` given the job of the same call made before it
  says in its result's text, once that job has ended, how it ended, that a memory it wrote may have been deleted since, to look for it, and
  when the same call writes again: ten minutes after the first at the hosted server, five at the local one.
- `--wait` ends where it did, with the job, exit 0, and now says on the standard error that the write's brief and its records may go on.
- **Pages sent one after another have one brief, asked for after the last**, or five minutes after a page that no other follows. `gb
  memories ingest --document` and the SDKs' `ingestDocument` say that others follow; a program of several calls says it with `pagesFollow`,
  `pages_follow` in Python, or the header `GB-Pages-Follow: true`. Nothing changes for a page by itself, a document sent whole or a client
  of 1.0.x.
- **A document sent whole is written whole or not at all.** Every page waits for the last, and one is refused where its key has ended by
  then, or where a person was erased, a veto came or the masking profile began to mask more since it was masked. A reader then got the other
  pages of the new edition beside that page of the one before, or a document with a page missing. Now the edition before stays, whole, and
  every page's job ends `refused`, by that page's reason: send the whole file again. Where a newer edition is written first, a page refused
  already keeps its reason and the others end with nothing written, `unchanged` `older_version`: so follow every page's job, and send that
  file again only where it is still the edition to be read. A page sent alone is refused alone, as before.
- An empty `GB_CREDENTIALS` still names no file, and the command goes on with the credential that comes next: the standard error now says
  so, with which, and to unset it or have it name a file.
- The next step of a core's refusal is cut at 500 characters by `gb` and by its MCP server, as the rest of what a core writes in one is.
  Every step that this project's core says is shorter.
- With no format asked, `gb`'s help at a terminal, a pseudo-terminal among them, is a person's text, where it was JSON.
- The help of `gb auth login` lists what its line reads alone. `--nonce-salt`, `--provider-token` and `--use`, which it named and never read,
  since the command makes each by itself, are still taken, and the standard error says that they do nothing.

### Fixed

- **A dense document is not left without its records.** Each section was asked of the model in one answer of up to 60 records: one that took
  more than 300 seconds to write was cut and asked again, each time paid and lost, until the document had no record at all; and what a section
  stated past the 60 was in none, with nobody told. A section is now asked for 25 records, and what it states past them in parts, at once: so
  each answer comes well within that time, at half the speed too, and a dense section is read on to its end, up to 480 records a document. A
  call that is cut is asked again in smaller parts, and a part that the provider refuses for good is left: the records of the others are
  written, where the whole document was lost. A fact that the model itself leaves out of an answer is still told by nobody: check a total that
  matters against the text. Documents written before keep the records they have: send one again to have it read anew.
- **A document whose model provider goes away gets its brief and its records all the same.** Where the provider could not be reached, was
  overloaded or past a rate, they were tried three times in some four seconds and given up until the document was sent again. They wait now as
  for a spent quota, a week at the most, at a pause that doubles from a second to an hour, and go on by themselves within an hour or so of its
  return. A `500` or a dropped connection, which may be the text's own doing, is waited for from half a day to a day. A write whose first
  stage fails meanwhile is still sent again.
- **A version that is closed takes no record of a document that was being read as it closed.** `closeType` said so, and the records of a
  document whose types had been chosen before were written all the same. They are left out now, or, where the type has a later version open,
  read under that one.
- **A record goes under the type that its text was read under.** Where a deletion took away a type that a write had created, and its name was
  given to another type while a text was still being read under it, the text's records went under the new one, and could lack a field that it
  requires. The text is now read again, with the types that are there.
- **A reference that a text writes in brackets or quotation marks is of the unit an app holds.** A document that wrote `[LB-1042]`, or
  `"LB-1042"`, or ended a sentence with it, gave a record of another unit than an app's `LB-1042`, with a value of its own in front. Where the
  project holds the app's unit, and none under the text's own writing, the record is now the app's unit's, in every script. What a project
  holds under `[LB-1042]` already goes on under it; and a number, a letter, a word or a sum alone is never joined: a paragraph `(2)` is not
  article `2`.
- **The erasure of a person takes a value that one reading of a page gave her and another did not.** Where another document made the same type
  at the same moment, a document was read a second time, and whose the values of its pages are was taken from one of the two readings alone: a
  sum that the other gave her could stay in the page.
- **An empty `GB_API_KEY` or `GB_CLIENT_KEY` never makes a command act as somebody else.** Every command that asks the core for anything
  refuses it by its name, before any request, in the environment and in a credentials file. Until now a command that takes a session alone,
  as `gb keys list` or `gb auth logout`, went on with the session it found next, and one that takes a key refused it without naming it.
- A session's item in the keychain that is for neither `data` nor `admin`, which no sign-in writes, is refused, `keychain_failed`.
- `gb profile add` refuses as its `--client-id` the guide's own word for an id, between `<` and `>`, which made a profile no one could sign in
  with.
- `gb mcp serve` ends at a `SIGTERM`, a `SIGINT` or a `SIGHUP` though its host leaves its input open: it waited for the next line. And a
  `gb` sent one at a terminal that is open and reads nothing ends a second later: it waited for as long as the terminal was there.
- **The local MCP server answers the writes under way as it ends.** Where its host closed its input it gave them up, and the host never
  learned the id of a write that was made. It now waits three seconds at the most for them and answers each: one with no answer of its own
  by then says that it may have been made, and to look before writing it again.
- A sign-in that a signal or a closing terminal stops is refused as an interrupted one at each of its steps: as it began it printed a trace,
  and at the core's own answer it was told as a failure of the CLI.
- On Linux, where the keychain's tool fails, `gb auth logout` and `gb auth rotate-key` say so, `keychain_failed`: they said that there was
  no session.
- On a Mac, a `gb` whose terminal closed as it opened it never ended.
- `./tools/up` says of the identity provider and of the models which one holds, yours or the double: the line of yours named the double too.
- The declared command line (`packages/surface/emitted/cli.json`) names no keychain on Windows any more, which `gb` has never had.
- On Linux, where the keychain's tool failed at once, `gb mcp serve` gave its host the list of tools to keep for five minutes, as where
  there is no key: the host may now ask for it again at once.
- A name is counted once whichever of its tags a row writes. Since 1.0.3 a shop first read on a card's line keeps a place's tag there, and
  takes a company's in the contract that comes after. These reads took it for two: sums and filters on a table's lines, by a column or a
  unit; the values of a fact and its history; paths among records; an identity's roles and forms; who takes part in a record; and equal
  passages in a search. Of the two tags a read gives the one by which its reader is shown the name in clear. Nothing stored changes, and
  nothing has to be done.
- **A page sent again and refused takes nothing from the write before it.** Where a page was sent alone twice before the core had written
  either, and the second was refused -- its key had ended, a veto had come, or the masking profile had begun to mask more --, the first was
  lost if the job of another page of the document ran first: it ended `older_version`, with nothing written, and a reader kept the page from
  before both. The first is now written, whichever job runs first. Where the document's writes ask it to be published in two ways, the order
  of their jobs decides, as before.
- **No index keeps for good whom a deletion took.** An index copies some of its keys where no clean-up of the database reaches, so the
  identifier of an erased account, or of a deleted end user, could stay there until somebody rebuilt that index by hand. The worker now
  rebuilds each index that may hold one, by itself, while everybody goes on writing: at once after the first such deletion, and then once a
  day at the most, for every one that has come by then. [How long one may stay](docs/guide/limits.md#deletion-and-erasure) is in the limits.
- The database's own statistics hold no identifier of an end user any more. They kept some of each table's, a deleted one's too, until that
  table was sampled again, and one left with no row never is.
- **A record that a person shared with a company stays when the person is erased, though it writes the company as a place**, as one read off
  a card's line does: it loses the person alone, `[REDACTED]` where they stood. It went whole, unlike the same record with the company's own
  tag. A person written so keeps it too. What an earlier erasure took does not come back.
- Making a Space while the database clears up after a deletion no longer holds every other write of the installation until the clearing ends.
  It alone waits, for what is being cleared at that moment and for nothing after it. Where that one thing outlasts its request, as the rebuild
  of an index of more than some seven million memories may, it is refused, `503`, as before: send it again.
- Making a Space while documents are written and people search no longer meets them in a deadlock. It locked the tables that they share in
  another order than theirs, and everybody waited until Postgres ended one of the two, a second later or more: the Space was refused, or the
  document's work begun again.
- Beside a long search or a backup, making a Space stops who comes after it for two seconds at the most, and not until either ends. It is
  refused, `503`, where that outlasts its request, or where searches longer than two seconds come one upon another with no moment between.
- The erasure of a person proposes what stands beside her on a card's line too, an e-mail or a telephone, where the line wrote her name as a
  company's or a place's; and it shows the passage that names her so. It reads those passages alone, not the rest of their page. Another
  contact's may stand in one, so check each before you confirm: nothing is erased that is not confirmed.
- A rare name is asked by its tag. The masker was told which kind of name each of the 2,048 most shown is, and asked any other by its word,
  which no row that hides it holds. It is told every one's now, up to the 65,536 tags that it is told at all. A question, a turn of the
  chat, a tool's words, a participant, a role and a field's whole value take the tag; a new turn keeps the name under it, and the turns
  stored before stay as they are. Where a text is looked for inside another the name is asked by its letters, as in 1.0.3, so that `pay`
  finds `payment` beside a firm called Pay: `contains`, `contains_any`, a `cell`'s text, and the same in a computation. A call that writes
  one name both ways asks it by its letters in both.
- A filter by a part of a value, `contains`, looks for it in what a row shows. It read the letters of a tag too, so that `698`, or `ada`, met
  the digits of `[IDENTIFIER_0a698ada…]`, and rows came back that show no such thing. A card is still found by its last digits, and a part that
  holds a tag looks for that tag, as before. A program that asked `AMOUNT` or `PERSON` for whatever row hides one finds none that way: it reads
  the type's records and looks at their tags.
- The last prompt of an answer, where a request marks a name to be shown to its model in clear, no longer says which other tag is that name.
  It left out the question's tags, but kept what the agent's own steps had read. What ties the two goes: a step may stand there shortened,
  with a mark where a part of it is left out, or be left out whole. Its rows, how many there are and what a read left out stay. A row's or a
  page's own words may still say both names.
- `not_output` is told as it is, in the API's description and in the guide: a level keeps the value's family masked, or, of a name, that of the
  kind of name that its project holds it under, where a row writes another.
- The `records` tool says that a filter asks its value one way, by the word or by its tag, so that a count that must be whole reads the type's
  records without it.
- **A document sent whole by an SDK lost pages in silence where it was resumed after a week, or beside a newer edition.** The pages of a
  version that is over are now taken into none, and each answer says `version` 0: look at it after a resumption.
- `gb memories ingest --document`, refused for a version that is open, names a line that it takes, and how many pages it sends again.
- `--wait`, ended by a page that another key sent, says that the document was sent, and which key follows it.
- **A wait that cannot read a job to its end says first what it knows**: of a document, each page that is not written, with why, which pages
  are not known, and the line that follows the first; of one memory, the line that follows its job. The failure and its exit status come
  after, as they were. A signal that comes as a job is read ends the wait as one that comes between two reads, `interrupted`: it was told as
  a failure of the CLI, whose step was to run the line again, which sends a document twice.
- A refusal whose step says to wait for its `Retry-After` carries one, at the core and at the edge: `space_rekeying` had none, and the edge's
  `deadline_exceeded` neither. The clients wait the five seconds it says before they ask again.
- `gb` says on the standard error where each issue of a refusal stands, whatever its status: of a `413` or a `422` it told none.
- **A type of which more than 16 texts name somebody or hold a value is refused as one of fewer**, `422 type_holds_data`, by the first of
  them, and `gb types declare` exits 2. It was answered `500 internal`, exit 1.
- The Python SDK takes a whole number written with its point, `2.0`, wherever it takes one, as the TypeScript SDK does: it refused a
  document's stop handed back so.
- `./tools/up` ends in one line that says what to do where it may not read a file of its folder, or the disk fills as it writes one: it
  ended in a trace. Ports it cannot read are not drawn anew, which left `gb`'s profile on the old ones. Where another run holds the folder, it
  says how to tell whose that run is; and of the processes that a killed one left, it does so by their numbers alone: the command it gave
  printed the whole environment of each.
- The command that recovers an API key its store did not take, `credential_not_stored`, or an adoption's answered once already, keeps the name
  the key was asked with and its end, an adopted key's the old one's: the key it put in its place had no name, and ended 90 days later.
- The API's description says what is so. Of `deleteMessage`, that every later answer of the thread is retired, whether it read the turn or
  not, and of other threads those that rest on a version of the catalog that goes with it. Of the `records` tool, that a filter's value is
  masked as its rows write it, and not as a question. Of `records_invalid`, what to do where an issue is `crossed`, the datum that runs over
  two values written whole in one, and the bounds of a record past one, `key_too_long` and `subjects_past_bound`.

## [1.0.3] - 2026-12-30

### Upgrade notes

- **Make the copy before you upgrade, and keep it: it is the one way back.** The schema moves, so 1.0.2 and older no longer start on the
  data once this release has. The guides make that copy at every upgrade, and put it back: [on a
  server](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/deploy/README.md#6-an-upgrade-and-the-schemas-evolution), [on a
  Mac](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/docs/guide/install-mac.md#11-upgrading). What is written after it is not in
  it, and what is deleted, erased or revoked after it is there again.
- **The first start takes longer, once**: it rebuilds the index of every Space's words, by itself, and nothing answers meanwhile: for every
  100,000 passages, some nineteen seconds on a server of eight processors and six on a Mac of fifteen cores (65 s for 1,122,000), by one
  process, however many processors the host has. Cut short, it is undone whole or done whole: start again either way.
- **On a Postgres of your own**, bring pg_textsearch from 1.5.1 to 1.7.0, by `tools/db/textsearch.sh` of this release or by that server's
  own means, and start the server again, before the product starts: on an older one the start stops, says so, and changes nothing. To go
  back, bring 1.5.1 back first, then the copy.
- For that rebuild no document has to be sent again, and no model is called: it reads the words that the database holds of each passage,
  and nothing is masked or embedded again. No setting is new, required or renamed.
- **k3s may stay as it is**: this release asks for none newer, and the guide installs 1.37.4 on a new host. To raise it all the same, follow
  [k3s's own page](https://docs.k3s.io/installation/airgap#3-upgrading), one minor release at a time; [the
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/deploy/README.md#2-a-single-host) has 1.37.4's three files, their sha256
  and the install command. After that command type `systemctl restart k3s`, without which the node stays on the version it had. The pods go
  on running.
- **What the masker reads better than before, below under Fixed, holds for what is written from this release on.** A text masked before
  stays as it was masked, and stays a source: nothing masks it again by itself. To have one read again, its writer sends it again, as a
  new version of the same document and with an Idempotency-Key of its own, which the CLI and the SDKs make by themselves; under the first
  one's key the first job is answered, and nothing is read. The query below names each document by its `source_doc`:
  - `pdf_…`, a document of pages: all of them, under that id, which is the `sourceDoc` of the CLI's document file and of the SDKs'
    `ingestDocument`. Sent without it, they make a second document beside the first;
  - `mem_…`, a memory: under its own id, what follows `mem_`. Where that id begins with a digit from `8` to `f`, it is a fact the chat
    remembered: such a fact, as a turn of the chat, can only be deleted.

  This query lists the documents and the turns masked by an earlier release. It only reads, and cannot say what was hidden or left wrongly
  in them. Give it to the product's database with the `psql` line by which the guide rebuilds the indexes, [on a
  server](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/deploy/README.md#6-an-upgrade-and-the-schemas-evolution) or [on a
  Mac](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/docs/guide/install-mac.md#11-upgrading):

  ```sql
  SELECT DISTINCT t.kind, w.project_id, w.cluster_id, t.id, d.source_doc
  FROM core.tier3_namespaces w JOIN (
      SELECT 'document' AS kind, project_id, document_id AS id, tier3_ns AS ns FROM core.passages
      UNION ALL SELECT 'document', project_id, document_id, brief_ns FROM core.documents
      UNION ALL SELECT 'document', project_id, document_id, tier3_ns FROM core.memories
      UNION ALL SELECT 'turn', project_id, conversation_id || ' ' || position, tier3_ns FROM core.conversation_messages
  ) t ON t.project_id = w.project_id AND t.ns = w.ns
  LEFT JOIN core.documents d ON d.project_id = t.project_id AND t.kind = 'document' AND d.document_id = t.id
  WHERE w.masked_by::jsonb ->> 'pipeline' <> 'pipeline/12' ORDER BY 1, 2, 3, 4;
  ```
- **The keys of typed records need nothing done**, and none stored changes: two units that 1.0.2 made of one thing stay two, but where the
  judge makes their names one (below). A new key that one record of its write hides is hidden in all of them (below), so that a program that
  reads the `records` tool masked may find a tag there where it found a word. It names the key in clear in `where`, as it did, and finds its
  unit; a part of a key, in `contains`, finds none that stands under a tag: write the key whole.
- **The names of each project are judged again**, by the installation's own judge, once the worker starts on this release: which names are
  one person's or one body's. It does so by itself, and costs nothing at a model provider. The time goes by the questions that the judge is
  asked: one at the most for each page that names two or more, and two for each pair of names that are alike, or four where their writing
  alone may part them (below). A question takes about a third of a second on a Mac mini with an M6 and from a tenth to a sixth on an NVIDIA
  L4, where a project of 185 names on 200 pages took 80 seconds; projects of some 450 names took from 20 seconds to 11 minutes on the Mac.
  Until its own are done, a project keeps the identities it had.

### Changed

- The engines of the masker's two models are newer: `transformers` 5.27.1 for both, `torch` 2.15.0 and `gliner2` 2.2.0 for the one that
  reads names, `mlx` 0.32.5 for the judge. The models are the same, and so is what they read: on 2,598 texts no tag moves. On a server the
  upgrade builds the two images anew; the driver asked of the GPU is as before, 580 or later.

### Fixed

- A bank's or a company's name at the head of a statement or a letter, which could be read as an IBAN or an account number, takes an
  organization's tag, the one it has in the rest of the text. It had two.
- The words the model is asked for a value by -- IBAN, account number, username and the like --, in a question or in an empty form, are not
  hidden as if they were one.
- A type an administrator declared takes its records whatever its name and its fields' names are. Where one of them read as a person, a
  place or a sum -- a type `cad`, a field `skipper` --, the write could be refused, `400 records_invalid`, with nothing said of which
  value or why. Those words are nobody's data, and stay as they are. A write that splits a datum between two values, a card's number say,
  may be refused still, `crossed`, by the path of each: where no tag can stand for a part of it.
- An answer that names a document, a type, a Space or a record by its id gives the id whole. In about one document in 3,700 the digits of
  the id make a card's number by chance: they were hidden as a card's, the answer was asked of the model again, and could end with none.
- The masking profile's description says which names a call is handed, and keeps hidden: a page, the names its document's pages proposed
  first, then the project's newest, 2,048 in all; a question, those of the Spaces its asker reads. It said the project's newest for any.
- One thing that agents write in several typed records makes one unit more often. The masker read each value of a record's key with the ones
  beside it, so that `rose`, or a code, stayed a word in one record and stood under a tag in the next, and the memory held two things, each
  with a value of its own in front. A new key is now written one way in every record and in every Space: under the tag that the type's
  records hold of it, else under the one by which a record of its write hides the whole of it, and as a word where none does. One that they
  show as a word stays as each record reads it, as before, and a filter by it finds no fewer of the records in which agents spell it so. Of
  357 keys of things written in eight records each, 296 make one unit, where 252 did; of 206 of persons, 174, where 172 did. What can still
  make two units of one thing is told in
  [Limits](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/docs/guide/limits.md#identities-one-for-two-and-two-for-one); where the
  rows of a reply of the `records` tool may hold such a case, the reply says so once, by the field's name. What a key hides is hidden with
  it wherever else the write's words say it: a note that repeats a lift's code.
- A question meets more of the rows that hold its words under a tag. A name or a code that the records hide could be read in the question
  as nothing, or as another kind of thing: it was asked in clear, or by a tag that no row holds, and none of its rows was found by it. A
  writing of one to three words that the stores hold under a tag, and show nowhere in clear, is now asked by that tag, in a question, in a
  turn of the chat and in the words of a tool; a number alone, and a few words more that may be the question's own, stay as written. Of
  2,820 plain questions on 940 keys, beside 116 pages of documents, 566 meet no row of theirs, where 727 did. What still misses is told in
  [Limits](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/docs/guide/limits.md#search-answers-and-days).
- The name of a shop or of a town in the line of a card payment, `CARD PURCHASE ZORVANE`, is masked more often. The model could take it for
  a card, which holds no number there, and the name stayed in clear. Those words are read again by themselves, and a name that is read there
  is hidden: 143 more in 878 invented texts, and two words that are nobody's.
- Two writings of one name are taken for one more often. The judge that says which names are one body's or one person's could leave apart
  `Varnholt S.r.l.` and `VARNHOLT SRL`, or `Varnholt` and `Varnholt Ltd`, where their texts tie nothing: two things, in a search as in a
  record's unit. Where it does not take two names for one, and they differ in capitals, punctuation or accents alone, an organization's or a
  place's in spaces too, or an organization's has words more at an end, it is now asked again and told so, but of two that one passage shows
  side by side. It still decides by the passages. Of 656 invented pairs, in eight languages, it takes for one 146 of the 266 that are one
  thing, where it took 59, and none of the 390 that are two.
- An answer takes one thing that its rows write in two ways for one. The model that answers was not told which names the identity step had
  joined: of a deed with `Acme S.r.l.` and `ACME SRL` it could say that two firms had signed. It is now told, by the tags alone, which of
  them are one thing; not where a request marks a name to be shown to it in clear, whose last prompt no longer lists the question's tags.
- The word `self` in a record's key, by which its writer names itself, stays in clear. The masker could take it for a name or a user's
  handle, and then what two writers said of themselves was one unit. Records stored so stay as they are.
- A filter of the `records` tool in clear, by a field or by a table's cell, asks the value as the rows write it, where they write it one
  way. It was masked as a question of that value alone, so that a code that every record shows could be read as a driving licence's number,
  and the filter found none of them.
- A link is read alike whatever its host is: a name in it is masked as on a public domain, and it comes back in clear as it was written. On
  a host of one's own network -- `https://intranet/staff/jane-doe`, an IP address, `localhost:8080`, a name under `.internal`, `.local` or
  `.example` --, a name in small letters stayed in clear beside the same name hidden, stored so and sent to the model provider; and one with
  capitals could come back as another writing of that name, so that an answer gave a command that did not run.
- A turn of the chat asked in clear that was written, and that the masker could then not show, answers `503 unavailable`, whose next step is
  the true one: sent again as it was, under the same Idempotency-Key, it is the same turn. It answered `masker_unavailable`, by which
  nothing was written: whoever asked anew had two turns. The next step of every `unavailable` says "as it was", where it named the key
  alone: a turn has its message's id too.
- The list of a project's identities answers a request signed by a clock a little behind with `401 client_proof_stale` and the server's
  time, by which the CLI and the SDKs sign again by themselves. It could answer `500 internal`.
- What `not_held` means is told as it is: no writing that the value can come from holds it, for a row its own and for a name any of its
  Space's. And a key whose read cone its issuer did not give the clear reads any tag of what others wrote as `not_held`, held or not, so
  that it does not learn which; it reads its own level in `gb auth status`, `readClear`.
- On a Mac, where the keychain refuses a credential, the next step is a line that the CLI takes: the profile's whole `gb profile add` line
  again, its `--keychain` that file, and `--force`. It had a second `--keychain` added to a line that has one, which the CLI refuses.
- A fact whose statements correct and replace one another in a ring is read. Three ordinary writes could make one: a document that sets a
  value right, a later memory that sets it right again, calling the first value wrong, and one dated before both that replaces that memory
  as wrong. Every read of the fact was then refused, `503`, after 20 seconds: a list of its type's records, its history, and any search or
  turn of the chat that found one of its statements. None of such statements proves another wrong, so each value stands beside the others,
  undecided, as those of two sources that disagree do, and what any other statement proves wrong or closes no longer holds ([What holds
  now](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/docs/guide/what-holds-now.md#the-rule)). Every other fact is read as it
  was.
- The search by words gives in their right order the passages written a short while before, and those of a Space whose index was rebuilt
  after a deletion or an erasure and written in since, with pg_textsearch 1.7.0 in the place of 1.5.1. One could stand before another that
  holds the question's words better, and the last of the forty that each Space's search by words gives could be left out for a worse one.
  The upgrade rebuilds the indexes that are there.
- A search among the words just written in many Spaces no longer stops the database of a server. Where they filled the 64 MB of shared
  memory that a container has, Postgres ended every connection and started again. The database's pod now has 512 MiB of it, and
  pg_textsearch a limit on what it keeps there: 300 Spaces so written were asked by 80 connections at once, and no search was refused for
  want of room. On a server nobody has to do anything: the upgrade's own apply gives both, and [the server's
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.3/deploy/README.md#7-what-the-processes-ask-of-the-deployment) says how to
  give more.
- Four things that the API's document and the refusals say are put right. With a row, a turn proposes forgotten the same writer's copies of
  its words that the search found, not every one (`memory.forget`); it may propose, or count past its bound (`memory.forgetLeftOut`), a
  document that states what holds now in the place of a row's value; and it may propose a document of pages, which `forgetFacts` answers
  `not_found`. With a deleted conversation, or with facts forgotten, go the answers whose model was shown something of them, and those that
  rest on a version of the catalog that goes with them or loses its texts (`deleteConversation`, `forgetFacts`). A name in clear that a
  row's own write does not hold comes from another write of the same Space; in an answer, from a brief or a record as well as from a page,
  and an amount from the question too (`values`, `briefValues`, `nowValues`, `besideValues`). And the anchor is your installation's, which
  each client is given, never a release's (`getMaskerCertificates`, `gb profile add`): the next step of `anchor_missing` is now a line that
  the CLI takes. Only the words change: what the API takes, does and answers there is the same.
- On a Mac, `./tools/renew-certificates` says what to do next in the order that works: start the product, replace each copy of the anchor,
  then start again each program that has read the one before. It had the programs started again first, on copies not yet replaced and
  while the product was off: a program that starts on an old copy is refused.

### Security

- A server's front runs on HAProxy 3.4.11, which corrects [six faults](https://www.mail-archive.com/haproxy@formilux.org/msg47941.html) by
  each of which a client could crash HAProxy from outside. The front as this product sets it meets none of them: it speaks HTTP/1.1 alone,
  and its rules read no body. An installation whose own `front.cfg` opens HTTP/2 or QUIC, or has rules that read a body (`req.body`), meets
  them until it upgrades.
- `transformers` 5.27.1 corrects its `serve` command
  ([CVE-2026-145808](https://github.com/advisories/GHSA-p9cj-vqc4-6qf6)), which nothing of this product runs.

## [1.0.2] - 2026-12-27

### Upgrade notes

- **Where people sign in at a Keycloak of 26.8.2 or later**, out since 5 November 2026, the core's client there needs one client scope more,
  `kc-admin-api`: from that version on Keycloak's admin interface answers 401 to a client without it, and the realms made by 1.0.0 and 1.0.1
  do not give it. So no MCP host signs in to the hosted MCP or renews what it signed in with: it is answered 503, and the core's log says
  why, `state_unavailable`. And `gb auth login --close-compromise` ends the product's sessions and leaves Keycloak's, `provider_not_ended`.
  `gb` goes on signing people in, so nothing else shows it. Where the guide's command made the realm ([Keycloak, as
  code](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#1-what-the-installation-needs)), type it again from this
  release's source: it gives that scope, and says `kept` of every other part. Whoever raises an older Keycloak types it right after: only
  then has the realm that scope. By hand it is given in Keycloak's console: the realm, **Clients**, the core's client, **Client scopes**,
  **Add client scope**; tick `kc-admin-api`, then **Add**, **Default**. That is the way in a realm made by hand, where the command would
  make clients of its own; to stay on 1.0.0 or 1.0.1, whose client is `genesysbrain-core`; and for a client that you made for [the
  rehearsal](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#8-the-rehearsal), in any release, since the guide's
  command does not make that one. Nothing is started again.
- **`gb --admin documents delete`, `gb chat delete`, `gb chat forget`, `gb --admin members add` and `gb --admin members remove` ask for the
  Space where the folder's manifest names several**: write `--space <spaceId>` in a line that names none: the Space the document or the
  conversation is in, or the one a member is added to or removed from. Such a line acted in the manifest's first Space, with no word of
  which that was: a deletion took what it found there, and a person was let into it, or taken out of it. It is refused now, `usage`, exit
  status 2, before anything is asked. If you have run such a line for a member, `gb --admin members list --space <spaceId>` says who is in
  each Space. Where the manifest names one Space, nothing changes.
- **A line that gives `--space` one Space and `--space-id` another** is refused now, `usage`; the last of the two was taken. So is one that
  names a project, an app, a key or a job by its two flags, with two values.
- **On a Mac, stop the product in every terminal before you upgrade it.** Where its last run was killed, a start of 1.0.0 or 1.0.1 may take
  the folder at the same moment as one of this release.
- **Where a local MCP server reads its key in the keychain** -- its folder's manifest names an app, and neither a variable nor a file gives
  the key --, unlock that keychain before the MCP host starts: the server now reads the key when the host asks for its tools too
  ([MCP](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/mcp.md#what-a-key-lets-them-do)).
- **An installation on a Mac stops 90 days after its first start**, when its masker's certificates end, and starts no more until they are
  renewed: one made on the day 1.0.0 came out stops on 22 March 2027. Before that day or after it, [upgrade
  it](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#11-upgrading), then [renew
  them](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#renewing-its-certificates): nothing of what it
  holds is lost, and the upgrade alone does not renew them. [The Mac's
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#its-certificates-last-90-days) has the line
  that prints the day; from this release on, each start says it.
- **After a renewal**, first replace each copy you made of the anchor, `masker/test-anchor.json`, then start again each program of yours on
  the SDKs that was running: started before its copy is replaced, a program goes on with the old anchor. `gb` and its local MCP server need
  nothing done. Where such a program was refused a reply, `reply_signing_key_unknown`, the core has done what the call asked: [look at what
  is there](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#renewing-its-certificates) before you send a
  write again.
- **On a server** there is no certificate to renew so: its keys and certificates come from its owner's ceremony. A trial on TEST material
  still ends 90 days after [its material was
  made](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#4-the-installations-own-folder).
- **On a Mac, going back to 1.0.0 or 1.0.1** gives the certificates of the copy again, and those releases cannot renew them: where they have
  ended, or soon will, [renew them in the
  copy](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#going-back) before the clone goes back; the same
  section says how to renew them once it has.
- **On a server, 1.0.1 and 1.0.0 start again on the data as this release leaves it**, and nothing is lost. An answer of the chat that this
  release wrote may there give in clear a name of which this release says `not_held`, always of a document its reader may read, or not give
  a name or a row that this release gives; masked it reads the same, and on this release again each reads as it did. And a person's erasure
  that 1.0.1 or 1.0.0 ends may leave in the chat an answer drawn from an earlier version of a document that names the person, which this
  release retires: let this one end each erasure before you go back, as [the server's
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#6-an-upgrade-and-the-schemas-evolution) says under
  "Going back".
- **A program that takes a `500`, or exit status 1 of `gb`, for a model provider that refuses the installation's key**: read
  `503 model_provider_refused` in its place, and exit status 4 (below, under Fixed).
- **An answer of the chat kept by 1.0.0 or 1.0.1 goes with the sources it was kept with** (below, under Fixed): its agent may have been
  shown more, and the deletion of that may leave the answer in its conversation. This query lists each answer that rests on a record, or
  cites a computation, and kept nothing of its document: those that may stay, not those that will, since an answer goes too with an earlier
  one of its conversation. It only reads. Give it to the product's database with the `psql` line by which the guide rebuilds the indexes,
  [on a server](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#6-an-upgrade-and-the-schemas-evolution) or [on a
  Mac](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#11-upgrading):

  ```sql
  SELECT a.project_id, a.cluster_id AS space_id, a.conversation_id, t.family_id AS message_id, a.created_at,
    string_agg(coalesce(n.document_id, 'record ' || n.record_id || ', gone'), ', ' ORDER BY n.document_id, n.record_id) AS shown
  FROM core.conversation_messages a
  JOIN core.conversation_messages t ON t.project_id = a.project_id AND t.cluster_id = a.cluster_id
    AND t.conversation_id = a.conversation_id AND t.position = a.position - 1
  CROSS JOIN LATERAL (
    SELECT coalesce(e ->> 'documentId', r.document_id) AS document_id,
      CASE WHEN r.document_id IS NULL THEN coalesce(e ->> 'recordId', e ->> 'memoryId') END AS record_id
    FROM jsonb_path_query(
      jsonb_build_array(a.answer #> '{member,restsOn}', a.answer #> '{member,released,restsOn}', a.answer -> 'restedOn'),
      'strict $.** ? (exists (@.documentId) || exists (@.recordId) || exists (@.memoryId))') e
    LEFT JOIN core.memories r ON r.project_id = a.project_id AND r.cluster_id = coalesce(e ->> 'spaceId', e ->> 'clusterId')
      AND r.memory_id = coalesce(e ->> 'recordId', e ->> 'memoryId')
    UNION
    SELECT d ->> 0, NULL FROM jsonb_path_query(a.results, 'strict $[*].documents[*]') d
  ) n
  WHERE a.role = 'answer'
    AND NOT EXISTS (SELECT 1 FROM unnest(a.source_versions) v WHERE split_part(v, ':', 1) = n.document_id)
    AND NOT EXISTS (SELECT 1 FROM core.memories m WHERE m.project_id = a.project_id AND m.document_id = n.document_id
      AND m.tier3_ns = ANY (a.source_writes))
    AND NOT EXISTS (SELECT 1 FROM core.passages p WHERE p.project_id = a.project_id AND p.document_id = n.document_id
      AND p.tier3_ns = ANY (a.source_writes))
  GROUP BY 1, 2, 3, 4, 5
  ORDER BY 1, 2, 5;
  ```

  Each line is an answer, by the id of its turn, `message_id`. `shown` names those documents, or a record that is no longer there: its
  document was deleted, or sent again since. Where one is to be deleted, give the query again after the deletion: an answer it lists no more
  went with an earlier one of its conversation. Of those it still lists, delete the turn of each that names a document that was deleted, or
  a record that is gone unless its document was only sent again, as the conversation's author or as an administrator of the project: `gb
  chat delete --project <project_id> --space <space_id> --conversation-id <conversation_id> --message <message_id>`. The later answers of
  the conversation are retired with it. An answer that gives what it does not rest on, as a role read off an identity's summary, is not
  listed: what it kept does not say where that came from.
- The schema does not move, and no setting is new, required or renamed.

### Added

- Both SDKs are among the files of each release from this one on, each a package, `genesysbrain`, which one command adds to a program, with
  no clone of the repository: `npm install` of the TypeScript one's address, on Node 24 or 26, and `pip install` or `uv add` of the Python
  one's, on CPython 3.11 to 3.15, beside any `cryptography` from 45.0.1 on; from that address or from the file fetched there, never by the
  name alone. A program that uses an SDK from a clone goes on so, to the end of 1.x ([The two
  SDKs](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/sdks.md#installing-them)).
- The guide says where a program reads what each operation takes and answers, in either SDK: `OPERATIONS` and `SCHEMAS` ([The two
  SDKs](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/sdks.md#what-each-operation-takes-and-answers)).
- Both MCP servers take the hosts that open with `initialize`, as most do today: the revisions `2025-11-25`, `2025-06-18`, `2025-03-26` and
  `2024-11-05`, beside `2026-07-28`, whose hosts are answered as before, but for what is told under Fixed. `server/discover` and the refusal
  of a version list the five. Two things an older revision alone has are not served: a list of requests in one message, of `2025-03-26`, and
  the HTTP+SSE transport of `2024-11-05` ([MCP](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/mcp.md#the-protocol)).
- The guide says what a search already admitted reads again, and what it does not, when its reader's rights, the project or the Space change
  before the reply ([Limits](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/limits.md#access)); and that the edge's
  limits per address come before any tool of the hosted MCP, whose hosts all have one address behind the installation's front
  ([MCP](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/mcp.md#the-hosted-server)).
- `./tools/renew-certificates <folder>`, beside `./tools/up`: with the product stopped, it certifies the masker's keys of a Mac's
  installation for 90 days from the day it is run, before their certificates end or after it, as many times as you like. The keys, the
  documents and all that is built of them stay as they are. Cut short, by a full disk or by the power, it loses nothing: run it again.
- [The Mac's guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#7-the-model-providers-key) says what
  a model key that the provider refuses looks like on a Mac: what a search answers, where the start's terminal says why, what to put right,
  and that the product reads it at its next start.

### Changed

- Each start of `./tools/up` says until when the masker's certificates hold, and the command that renews them; from two weeks before, it
  warns of it, and a product that is on prints the warning again once a day. A start after their end is refused before any process of the
  product comes up, and names the command. Where they end while the product runs, the last line of `./tools/up` says the same. Before, the
  masker's own line, `masker_certificates_failed` or `masker_key_uncertified`, was all there was to read.
- The next step of three refusals the clients make themselves says what cures each: the anchor's file as it is now, or the operator's new
  one, and a client made anew from it, for `anchor_root_unknown` and `anchor_root_revoked`, and for `reply_signing_key_unknown` too, which
  met a rendering signed by a key the client's certificates do not name. Of this last it said to ask again, whatever the call was: the core
  has done what the call asked, so it says now, as those below do, to ask a read again, and how a write that may have been made is sent
  again.
- The next step of every other refusal the clients make of an answer that came, or of none, says that a write may have been made: to send it
  again under the Idempotency-Key and the ids it had, where its caller holds them, or to look first at what is there, where a memory not
  found may still be waiting to be indexed. Where it says to ask again, it says so of a read alone. Most said to ask again whatever the call
  was, and a write sent again under another Idempotency-Key is made twice. They are `reply_malformed`, `reply_not_for_request`,
  `reply_unauthentic`, `reply_not_for_result`, `reply_signature_invalid`, `reply_alg_unsupported`, `response_invalid`, `unexpected_answer`
  and `transport_failed`; `unavailable`, where a proxy's page came in the place of the core's answer; and the CLI's `output_too_deep` and
  `projection_invalid`. The codes and their actions are the same ([The two
  SDKs](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/sdks.md#what-a-call-does)).
- The builds of the pooler's and the database's images, and of pg_textsearch on a Mac, try a download again for some two minutes after a
  connection refused, cut or reset, where the first one ended them, and after one on which the server says nothing for thirty seconds, where
  they waited as long as it did. A line that is slow, and still brings something, is not cut.
- `./tools/up` with no model of yours answers a turn of the chat too, as it does a search: with the passage nearest to the question, after
  words that say that a double answers, not a model ([the Mac's
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#7-the-model-providers-key)). A turn that asked
  for an answer was refused, `answer_unavailable`, and a search's answer was the passage alone, with nothing to tell it from what a model
  makes of one. And of each section of a document sent there it writes a record for each person named too, beside the invented event that
  was all it wrote; each record says the section's words.
- The next step of `internal`, a failure of the core's own, says of a write what that of `unavailable` says: that under the same
  Idempotency-Key it is the same write.

### Fixed

- With a Keycloak of 26.8.2 or later, MCP hosts sign in to the hosted MCP and renew what they signed in with, and `gb auth login
  --close-compromise` ends the person's sessions at Keycloak too, once the core's client in the realm has the scope `kc-admin-api`, which
  Keycloak's admin interface asks of its callers from that version on: the first of the Upgrade notes, above, says how it is given. The
  guide's command for the realm gives it now. On an older Keycloak, which has no such scope, nothing changes, and the command says to type
  it again once that is raised.
- The model that writes an answer is told which values of what it reads no longer hold. Where a later statement moved one value of a fact
  and left another standing -- a loan returned, its borrower the same --, it read the older statement as one that held whole: a direct
  answer could count a returned book among those on loan, or give two prices for one article. Each row now tells it which of its values no
  longer hold and what holds now in their place, or the day they ended, by the rule that already decides it for the records tool; and so do
  the agent's own searches and lists of records. What changes is what the model is told: what it writes of it is still its own. If you asked
  for a reasoned answer, or read the rows yourself, only to avoid this, try an answer again; a program that must have a field's current
  value takes it from the records tool, as before. The rows and the tools' replies that a client reads are as they were ([What holds
  now](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/what-holds-now.md#what-a-reader-is-shown)); a turn of the chat
  that is asked to forget something may now propose the memory that says what holds now too.
- An answer goes with what its agent read beside a record. Where it gave another writer's value, a challenge or what closed the record, off
  a list of records, or the day a value ended or is to end, off the records tool, it stayed in its turn and in its conversation's history
  once the statement that said so was deleted, or its writer erased. It is retired with that statement now.
- An answer of the chat goes with every document whose words its model was shown, whichever tool of its agent showed them and however many.
  [The guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/deletion.md#a-document) says that an answer goes with
  what it rested on; but one read off a long page of records, a value of a past period, a unit's history, the day a value holds since, a
  role, another form of a name, a table's first line, or a masked answer's computation on tables' lines, could stay in its turn and in its
  conversation's history once the document that said so was deleted, or a person it names erased. It is retired now, with the later answers
  of its conversation, whether or not its text uses what it was shown. So is an answer read off a version of a document that was sent again
  since, once a person the document names is erased, or the masking profile withholds it. A count of tables' lines goes with the documents
  of the lines it counted, masked or in clear, and not with a person named on a line it only counted, whose words it does not hold. How many
  records a list holds still ties an answer to none of them. None of this changes what a client reads or what a turn may forget, nor which
  document a fact that the model remembers may replace, except one whose rows were all cut from the replies, which it may replace no longer.
- An answer no longer goes with what its model was not shown: a table's line, a passage or a page that a tool read and cut from its reply
  for want of room, and a tool's reply that no step of the agent followed, its time run out. The deletion of their documents took the
  answer, with the later ones of its conversation.
- A question in clear whose answer counts the lines of tables of hundreds of thousands of documents is answered, and the history of its
  conversation is given in clear after it. From about 300,000 on its turn could run out of its time, `503`, and so did that history; at
  600,000 the turn failed, `500 internal`. Asked masked, it was answered.
- A fact that the chat's model remembers after it was shown an agent's words is kept to its asker wherever a reply showed them, as [the
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/agents-together.md#what-an-agents-text-does-to-the-chats-memory)
  says. What closed a record of another's or stands beside it, the end of a value, a value of a past period, or the greatest or the least of
  a table's plain numbers could be an agent's without the turn knowing it, and the fact was published to the Space. It touches a member, or
  another app's key, who asks the chat in a Space where an agent writes: the asker still publishes such a fact by naming it in a later turn.
  A fact published before stays published.
- A deletion, or a change of the masking profile, that takes about a thousand versions of documents or more finds the answers that rest on
  them by their index, whatever their number. It held every answer of the project against the whole list, and among tens of thousands of
  answers ran out of its time and took nothing.
- An answer in clear gives by its value a name that another writer wrote beside a row, and a name or an amount of the words that displace
  one. Where the search was narrowed to writers, or to a source, each came back `not_held`, and a row displaced by a statement out of the
  filter was left out, with what the answer rested on it for. So did a name that an agent read beside a record of a list, whether or not
  the search was narrowed.
- Where the model provider refuses the installation's key or its account, or its address sends the calls elsewhere, a search, a chat's turn
  and the agents' `record_search` tool, each of which needs the vector of its question, say so. They were answered `500 internal`, to be
  asked again later, and they are refused `503 model_provider_refused`, at every door: its action is `ask_admin`, no client sends it again,
  and its next step is to stop and tell whoever runs the installation. `gb` exits with 4. Where it is the model that writes an answer that
  is refused, the answer is `503 answer_unavailable`, as before. A refusal that lasts for another reason, a model or a path the provider
  does not serve among them, stays `503 unavailable`, and its `detail` now says that asking again may not end it.
- The core's log says why a question had no vector: its `http_answered` line names what the provider's answer came to, its status and its
  own code, in `outcome.provider` ([`deploy/README.md`, section
  7](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#7-what-the-processes-ask-of-the-deployment)).
- The next step of a job's read, in `gb jobs get --help`, `gb describe` and both servers' `genesysbrain_get_job`, says what a write whose
  job failed with `ModelCallMisconfigured` or `ModelCallStopped` asks: to stop, to tell whoever runs the installation, and once the provider
  takes the calls again to send the write under a new idempotency key, since the same key gives the failed job back.
- From the simple REST and the hosted MCP a write copies 64 tags of masked reads, as [the
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/masking.md) says. Past 56, or 53 on a connector's page, or
  some 15 where the Space's key turned while the request was open, it was refused with no reason given. A 65th is still refused,
  `body_too_large`, and its `detail` now says the bound and what to do with the others.
- The hosted MCP answers a request under the id its host wrote, as the local server does. An integer past 2^53, such as a time in
  nanoseconds, came back as another number, and the host waited for an answer that never came, its request done.
- The Python SDK takes, at its next connection, an authority that the program or the system came to trust once the SDK was imported, such as
  one `SSL_CERT_FILE` names, and no longer trusts one that was taken away, on every Python: from 3.12 on it went on refusing the first and
  trusting the second until the program was started again.
- A write whose answer was lost no longer ends as one that was never made. The SDKs and the CLI send a write again themselves, under its
  key; where one try's answer was lost, could not be taken, or was the core's `deadline_exceeded` or `unavailable`, which do not say whether
  the write was made, and the tries after it were refused, they gave the last refusal's next step alone, which may say that nothing was
  written, or to ask again: whoever did so, in a call of its own, wrote twice. That step says now too that the write may have been made, and
  how it is sent again. The code, its action and its status are the last refusal's, as before ([The two
  SDKs](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/sdks.md#what-a-call-does)). Not so for a chat's turn asked in
  clear and refused `masker_unavailable`: it may be written, and the step still says that nothing was ([A 503 to be sent
  again](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/promises.md#a-503-to-be-sent-again)).
- The hosted MCP says what is known of a write it cannot confirm. Its refusals sent a host to ask again under the same Idempotency-Key,
  which no host of its holds: the call made again was another write. Where the write may have been made, its answer lost or its deadline
  passed, the next step now is to wait a minute and look for it with `genesysbrain_search`: found, it need not be written again; not found,
  it may still be waiting to be indexed, so to look again later, or to stop and tell the host's person. Where nothing reached the queue, it
  says that nothing was written. A call to make again, one past its rate among them, says after how many seconds, since a tool's result has
  no `Retry-After`, or once the Space's rekeying ends. The codes and their actions are the same
  ([MCP](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/mcp.md#the-hosted-server)).
- The local MCP server says its next steps in its own terms. They named an Idempotency-Key, a message's id, `Retry-After`, the masker's
  certificates or a client to make anew, none of which its host holds. They say now which tool to call again, and when; and of
  `genesysbrain_ingest`, the one tool that writes, that nothing was written, where that is known, and otherwise that the same call within
  five minutes of the first, with the same arguments and while the server goes on running, is the same write. Any other, once the server is
  started again among them, is another write: a caller that may search looks for the first with `genesysbrain_search`, and does not write
  again because it finds nothing, since the write may still be waiting to be indexed; one that may not search tells its person
  ([MCP](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/mcp.md#the-local-server)).
- A deletion asks which Space it is of, before any request, where the folder's manifest names several, and so do a member added and one
  removed: `gb --admin documents delete`, `gb chat delete` and `gb chat forget` looked in the first, and answered `document_not_found` or
  `conversation_not_found` with no word of which Space that was; `gb --admin members add` and `members remove` acted there. [The
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/cli.md#the-working-folders-manifest) said that a deletion
  takes nothing from the manifest: it takes the project, and the Space where the manifest names one alone; and `gb init` says so in its next
  step.
- A line that names a project, a Space, an app, a key or a job by its two flags, as `--space` and `--space-id`, and gives them two values is
  refused before anything is asked. The last was taken, and `gb chat delete` deleted the conversation it found there.
- The masker's two runtimes end within a couple of seconds of being told to, with status 0, as soon as their program has begun: starting,
  loading their weights, at rest or answering. On a server the NER's was seen to go on for more than forty seconds, and the masker's pod to
  take up to the whole of its grace, 120 s, at each upgrade. That pod still takes up to its grace, but only as long as what its edge is
  answering asks. The upgrade that leaves 1.0.0 or 1.0.1 may still wait up to those 120 s: the pod that ends is that release's.
- On a server that makes copies, their sidecar ends when it is told to: it held the database's pod up to the whole of its grace, 30 s, each
  time that pod ended. Told in the middle of a whole copy, it gives that copy up first, and another is made at its next start; told at its
  very end, it finishes it, and no other is made until one is due. A bucket that does not answer is waited for 10 s at most, and a folder
  whose disk does not answer still up to that grace; a bucket that refuses to give the upload up keeps its parts until its own rule takes
  them ([What it
  leaves](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#7-what-the-processes-ask-of-the-deployment)). The
  upgrade that leaves 1.0.0 or 1.0.1 may still wait up to that grace, as up to the masker's.
- On a server, the database's image says the version given to its build, `--build-arg GENESYSBRAIN_VERSION`, as [section
  3](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#3-the-images) gives it, and none where none is given,
  whatever image was built before it. Where `buildah` or Podman had built the same files with another version, the new image said that one:
  the watch's `copies.<name>.folder` then stayed red though the folder had been copied ([The
  watch](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/deploy/README.md#11-the-watch-and-its-alerts)). No release so far leaves
  that image's files as the one before had them, so an upgrade from one to the next has not met it.
- The local MCP server lists the tools its credential may call. A key of `search` alone was offered `genesysbrain_ingest`, which the core
  refuses it, and a key of `ingest` alone nine tools that read. Where no key calls, every tool is listed and nobody is asked, since a person
  may call them all; so is every tool where what a key may call is not known within two seconds, and that list may be asked again at once. A
  host of `2026-07-28` may keep the list five minutes, for that credential alone, where it was told an hour, for anyone. The list reads the
  key where a tool's call does, in the keychain too: the Upgrade notes, above, say what that asks
  ([MCP](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/mcp.md#what-a-key-lets-them-do)).
- `gb` ends as soon as its command does, and `gb mcp serve` once its input closes. A connection to the core still being made, for a request
  interrupted or given up, held the process up to ten seconds.
- `./tools/up` makes no new keys beside a database its folder already has. Where the folder's `material` was gone it made some, which opened
  nothing of what the database held wrapped, and wrote on under them. It refuses now, and says to put `material` back from the latest copy
  of the folder; so it does where `material` lacks one of the files a start cannot do without, naming it.
- A folder that has never opened a database, given by `GENESYSBRAIN_UP_DATABASE` the name of one that another folder's keys have wrapped
  something of, came up on it under keys of its own, which open nothing of what was there. `./tools/up` refuses it now, and the database is
  as it was; a new folder keeps the TEST material made in it before the check.
- A folder that had lost its file `database` alone came up on a new and empty database, and wrote over the address of the one it had. It
  finds that one by its address now, and writes its name again.
- Two starts of this release, or a start and a renewal, asked at once on a folder whose last run was killed no longer both take it. A start
  of 1.0.0 or 1.0.1 at the same moment still may (the Upgrade notes, above).
- [The Mac's guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#11-upgrading): where the folder's
  file `database` could not be read, the block that upgrades on a server of one's own copied the server's default database in the place of
  the product's, and went on. It stops now before it copies. A copy already made so says which database it is of, on the line `dbname:` of
  `pg_restore -l "$B/database"`, and going back stops at it before it touches anything in use. The packages follow only a server that has
  started, and going back or forward moves nothing unless `pg_ctl` says that no server runs on the data. Where a checkout leaves the clone
  with files of two releases, as after the power went or on a full disk, the upgrade, going back and going forward stop, and a block puts
  the clone right.
- The line of [the Mac's
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/install-mac.md#4-postgres-17-with-pgvector-and-pg_textsearch)
  that builds pg_textsearch, `cd "$GB/genesysbrain" && sh tools/db/textsearch.sh prefix "$GB/postgres/bin/pg_config"`, no longer says that
  it is installed where its compilation failed. It ended well, and the server then did not start: `could not access file "pg_textsearch"`,
  in its log. It ends with status 1 now, after the compiler's last words; so does the build of the database's image, which ended there with
  no word of why. If your server stops so, give that line again, `$GB` set as the guide sets it and the clone at this release, put right
  what it says, and start the server.

### Security

- On a server, the pooler's image takes Debian's correction of c-ares, by which PgBouncer looks the database's name up: a reply from another
  server than the one it asked, or from another of its ports, could be taken for the answer, and other flaws end the process that uses it
  ([DLA-5010-1](https://lists.debian.org/debian-lts-announce/2026/12/msg00053.html)). The upgrade brings it, since it builds the images
  anew, from Debian's archive as it was at the end of 24 December 2026; of what they take from there, nothing else has changed.

## [1.0.1] - 2026-12-24

### Upgrade notes

- **Bring your programs to 1.0.1 before any installation goes to 1.1.0 or later.** An SDK, a CLI or a local MCP server of 1.0.0 may stop at
  an answer a later release adds something to: in most places it refuses the whole answer, after the write is done. From 1.0.1 on they take
  it. No 1.0.x release sends such an answer, so nothing stops today; the core's log now says with which client, and of which release, each
  API key calls (below).
- **Give each choice on a value a default.** A program that branches on a job's `state`, a row's `writer` or a refusal's `action` may meet,
  from 1.1.0 on, a value it has no branch for. Where you wait for a job until one of four states, wait instead while it is `queued` or
  `running`, and in a state you do not know only while the answer carries `Retry-After`: the two programs of [the SDKs'
  guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/docs/guide/sdks.md) do.
- **A client you generated from `/v1/openapi.json`** with a generator that refuses what the document does not name: tell the generator to
  ignore it.
- **On a server, type the guide's block of the node ports again, on each host**, as root: the last of [section
  2](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/deploy/README.md#2-a-single-host). The rules that 1.0.0's guide made there
  drop some of the answers your pods wait for (below, under Fixed): the block takes them away and leaves the new ones, and the core may go
  on running.
- **The images are tagged by release.** `TAG=$(git describe --tags --always --abbrev=12 --match 'v[0-9]*.[0-9]*.[0-9]*')` gives `v1.0.1` at
  the release's tag, where `git rev-parse` gave the commit's digits. Build under it and set it in your kustomization, as at any upgrade. A
  tag of your own takes no part in it, unless the pattern takes it for a release's -- a `v`, then three parts with a point between them,
  each begun by a digit --: keep such a one out of the clone you build from. Copies of the installation's folder made before keep their
  names, and [a restore](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/deploy/README.md#10-the-restore) checks out either; it
  builds the images under the version its copy names.
- Nothing to do for data or settings: the schema does not move, and no setting is new, required or renamed.

### Added

- The guide says what a release may change, how to upgrade and go back, and how to learn of a fix: [Releases, compatibility and
  upgrades](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/docs/guide/releases.md).
  [SECURITY.md](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/SECURITY.md) says how to report a vulnerability, what we answer
  and when, and until when 1.x gets fixes.

### Changed

- Every operation the core and the edge serve is marked `stable` in their documents (`x-gb-stability`): 83 were marked `preview`, and 1.0.0
  promised the same of both. From now on `preview` marks a new operation alone, which a minor release may still change or take away.
- The SDKs and the CLI name themselves and their release in the standard `User-Agent`, as `genesysbrain-python/1.0.1`: nothing of the
  system, the runtime or the person. It stays in the log of whoever runs the installation; nothing is sent to us.
- The core's log line of a request, `http_answered`, says in `caller` which of these clients sent it, of which release, and the id of the
  API key it called with. A person's line names no one: it says the client alone, and not even that beside an id that leads to a person,
  such as the job of a write. [`deploy/README.md`, section
  7](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/deploy/README.md#7-what-the-processes-ask-of-the-deployment), gives the
  command that lists each key by the client and the release its requests named, or alone where they named none, as those of a client of
  1.0.0 do.
- On a server, [the
  upgrade](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/deploy/README.md#6-an-upgrade-and-the-schemas-evolution) starts from a
  copy, with a way to make one by hand, stops at the first command that fails, says what to do then, and how to go back.
- On a Mac, [the upgrade](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/docs/guide/install-mac.md#11-upgrading) makes its copy
  only once no server runs on the data. [Going
  back](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.1/docs/guide/install-mac.md#going-back) is now a block of commands too: it
  keeps what the newer release left until you remove it, and the page says how to go on, or to give up, wherever it stops. The core's ticket
  key is then made anew, as on a server: whoever follows the feed is refused once, and reads it again from the start. On a Postgres of yours
  the page gives the commands that copy the database and put it back, its comment with it, without which the product refuses to start.

### Removed

- `x-gb-unit` from the served documents: a name of the project's own work, which no program reads.

### Fixed

- On a server, the rules that keep Kubernetes's node ports from the outside let in what answers a pod. The host sends a pod's connections and
  DNS questions out from ports it takes at random, one in 23 of them a node port, and what came back to one was dropped: one connection in 23
  that a pod opened to the outside, a call to the model provider among them, waited until its time ran out, and one DNS question in 23 had no
  answer.
- On a server, the images start whatever the umask their source was checked out under. The guide makes an installation's secrets under
  `umask 077`: a source moved to another release in that same shell gave images whose processes could not read their own files, and the core
  ended at its start with `permission denied`.
- The watch's sidecar beside the database ends when its pod is told to: it went on until the pod's grace was over. With the watch on and no
  copies, the database is back up to half a minute sooner whenever its pod starts again; with the copies on, their own sidecar still holds
  that pod for the whole of its grace, 30 s. The sidecar beside the masker ends too, but that pod still takes its whole grace, 120 s, for one
  of its own runtimes.
- The rehearsal runs against a model provider whose certificate is of an authority of your own: its counter trusts what the core and the
  masker trust, where each such run ended at its first call. And it runs on Linux: the CLI is given the session's bus, without which it
  found no keychain there.
- Both SDKs take what a later release adds to an answer -- a member, a value, a form, a longer text -- and hand it to the program as it
  came, where in most places they refused the whole answer. They still refuse an answer that lacks a member it must have, or holds one of
  another type or an id of another form.
- Both SDKs, the CLI and the local MCP server read a refusal the same way: one member more, or a list longer than the document says, no
  longer hides its `code`, and an action they do not know reads as `none`. The CLI ends 7 on such a refusal where it is `retryable`, so that
  a program still knows to ask again.
- The CLI's commands that make or adopt a credential (`gb auth login`, `gb auth edge-token`, `gb keys create`, `gb keys adopt`) print the
  members they know, and say how many they left out, never which: what they do not know may be a secret.
- A `genesysbrain.json` that holds a member the CLI does not know no longer stops every command in its folder: the CLI says the member by
  its place, and what to do of it, and goes on by the others.
- `gb memories ingest --document` refuses a plan of its own that holds a member it does not know, which it followed as though the member
  were not there. A document 1.0.0's CLI left half sent is resumed all the same.
- `gb jobs get --wait` and `gb memories ingest --wait` no longer wait for ever on a job that ended in a state they do not know.
- On a Mac, `gb` no longer ends now and then with `internal`, `write failed: ENOTCONN`, as it reads or writes the keychain: the system's
  tool had answered already, and `gb` takes its answer.
- The MCP tools' output schemas, of the local server and of the hosted one, take what a later release adds, for a host that holds an answer
  to them. They still list every value and form this release answers.
- The product says one release everywhere: `info.version` of the served documents, `gb --version`, both MCP servers, both SDKs (`RELEASE`)
  and the Python project. The documents gave a date, `2026-10-25`, by which an installation of 1.0.0 is known.

## [1.0.0] - 2026-12-22

The first public release of GenesysBrain, a memory for agents and people that you install and run yourself.

A program or a person writes a text into a Space of a project. The masker, a service of its own, reads it first and hides the names and
personal values it finds behind tags. From the masked text the core builds the passages a search finds, the answers a model writes from
them, and the typed records the text states. Agents share that memory through typed writes and a feed of changes, and people talk with it
in a chat that remembers what they said.

Before you install: an installation calls a model provider, OpenAI's API or a gateway compatible with it, with a key of yours; one on a
Mac [stops 90 days after its first
start](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/install-mac.md#it-stops-90-days-after-its-first-start), and
does not start again. [Limits](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/limits.md) says what the product does
not do, or does only in part.

Version 1.x gets security fixes until December 2031 at the least, as [our support policy](https://genesysbrain.com/support.html) says. The
software bills of materials of this release (CycloneDX) are in [its notes on
GitHub](https://github.com/GenesysBrainLLD/brain_core/releases/tag/v1.0.0).

### Added

- The server: the core, and the masker with its two local models, on Postgres with pgvector and pg_textsearch, with OpenID Connect for
  identity.
- The clients: the command line `gb`, the TypeScript and Python SDKs, and two MCP servers, one that runs on your machine and one that the
  installation hosts.
- Two ways to install it: [on a Mac](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/install-mac.md) with Apple
  silicon, for personal use and evaluation; [on a Linux
  host](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/deploy/README.md) with an NVIDIA GPU, for organisations. [Start
  here](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/start-here.md) goes from an empty machine to a first answer.

The repository opened on 21 December 2026, and this release holds what was fixed the day after. Whoever installed from a clone older than
commit `ec20c66c` follows the guide's upgrade, [on a
server](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/deploy/README.md#6-an-upgrade-and-the-schemas-evolution) or [on a
Mac](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/install-mac.md#11-upgrading), and the upgrade notes of
[#2](https://github.com/GenesysBrainLLD/brain_core/pull/2) and [#3](https://github.com/GenesysBrainLLD/brain_core/pull/3). The database's
schema, the API, the SDKs and the command line are the same in both.

### Fixed

- Postgres goes to 17.12. Earlier releases could, rarely, lose a row from a GIN index, and the product finds the rows of a person's
  erasure by such an index: the upgrade rebuilds these indexes.

### Security

- Node, HAProxy, the base images, `drizzle-orm`, `filelock` and `zod` go to releases that fix known vulnerabilities.
- A server's monitoring verifies the certificate of each address it asks, and of its mail server. If your certificates come from an
  authority of your own, [give it that authority
  too](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/deploy/README.md#11-the-watch-and-its-alerts), or its checks turn red.

[Unreleased]: https://github.com/GenesysBrainLLD/brain_core/compare/v1.0.3...HEAD
[1.0.3]: https://github.com/GenesysBrainLLD/brain_core/releases/tag/v1.0.3
[1.0.2]: https://github.com/GenesysBrainLLD/brain_core/releases/tag/v1.0.2
[1.0.1]: https://github.com/GenesysBrainLLD/brain_core/releases/tag/v1.0.1
[1.0.0]: https://github.com/GenesysBrainLLD/brain_core/releases/tag/v1.0.0
