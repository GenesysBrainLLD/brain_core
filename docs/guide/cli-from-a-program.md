# Calling the CLI from a program

This page covers how a program written in a language with no GenesysBrain SDK uses the product through the installed `gb`: what `gb`
says of itself, what it prints and how a refusal reads, its exit statuses, a job's stream, where it finds the credential, what it never
prints, what a call costs, and where there is no way in. [The CLI](cli.md) covers the commands themselves, its profiles and its sign-in.

## The way in

The program calls `gb` as a process, one process a call, with an API key already issued for it -- bound to a client key that only it
holds -- and reads what `gb` prints. The CLI signs every call that takes a credential and seals every call the masker opens -- an ingest,
a search, a turn, a tool's call, a history read in clear --; the reads of the core's own document (`gb describe`) and of the masker's
certificates take no credential. The program never holds a bearer, a key or a token. This is no other way into the platform: it is the
CLI, with the contracts below.

The repository holds such a program, POSIX sh: `tools/clients/testing/bridge.sh`. Its lessons run it against a real core and a real
masker: it reads every class of exit status off a run that must end in it, follows a job's stream to its end, and holds every standard
output it reads to no secret's form.

## What `gb` says of itself

- `gb --version` prints `{"name":"gb","version":"<version>"}`, its version the CLI's release, `1.0.3`. A program reads it first, and calls
  no command its version lacks. The release the installation runs is `info.version` of what `gb describe` prints; 1.0.0's says `2026-10-25`.
- Help is JSON to a program: where the standard output is no terminal, or with `--format json`. Under a pseudo-terminal, which an agent's
  host may give `gb`, help with no format asked prints for a person, and `--format json` asks the JSON; a command's answer is JSON there
  too.
- `gb --help` prints every command, with no profile and no request: the core's each with its summary, its next step and the session it
  wants, and the CLI's own each with the line it reads and its next step, and the global flags. After words that begin commands,
  `gb keys --help`, it prints those commands alone. `gb init --help` says the line it reads:
  `gb init --project <projectId> [--app <appId>] [--space <spaceId>]... [--spaces <spaceId>,...] [--force]`.
- `gb describe <command>` prints the command as the CLI was built with it, with no request: its operation, its next step, its arguments as
  JSON Schema with the flag of each, its flags and the global ones, the outputs it declares, and every error code it may answer with that
  code's action and next step. `gb <command> --help` prints the same. `gb describe` with no command prints the document the core serves. A
  command's next step (`nextStep`) is its operation's.
- A refusal says the next step of its cause, in JSON and in text: a core's code, the step the core's answer carries, else the one the
  CLI's table holds for it, and of a write that one of its tries may have made, after that step or in its place, that it may have been
  made and how it is sent again ([The two SDKs](sdks.md#what-a-call-does)); of a page refused while a version of its document is open
  (`version_open`), the line to run, in the place of the core's step; no profile, the `gb profile add` line that adds one; a line it does
  not read or an argument off its form, the command's `--help`. A file a command names that does not open or read is `file_unreadable`,
  exit 2, named by its flag and the system's code, never by its path. A file of the CLI's own it cannot write -- its configuration, the
  working folder's manifest, a state file -- is `file_unwritable`, exit 1, named by its place and the system's code, its step to make its
  folder writable. A sign-in that does not finish is `restart_login`, exit 3, by its cause, never the provider's words. The local MCP's
  tool says the step of the same cause, its arguments given again by its input schema, and a call that may be made again in the server's
  own words ([The local server](mcp.md#the-local-server)).
- A flag gives the argument the help names it for: a text or a number as written; a boolean, `--common-order` or `--no-common-order`; a list
  of single values, the flag repeated, its values parted by commas or one JSON list, `--unit-key berth,pilot` or `--unit-key
  '["berth","pilot"]'`, an empty one `--unit-key=` or `--unit-key '[]'`, so that a value that begins with `[` and is no such list is
  refused, but for a name of `--clear`, which may begin so; an object, one JSON value; a list of objects, one JSON value too, the whole
  list; a list of lists, one JSON value, `--subject '[["berth"],["pilot"]]'`, or a list a flag, its values parted by commas, `--subject
  berth --subject pilot`, an empty one `--subject '[]'`. A flag left out gives nothing. A list of objects or of lists is held to the
  argument's schema before any request, and refused by its flag and the place in it, never by what it holds, with a right one (`--fields[0]:
  lacks description; a right one: --fields '[{"name":"depot", ...}]'`), exit 2.
- The global flags are taken first wherever they stand on the line, so an argument whose name one of them holds has a flag of another
  name: a type's version is `--type-version`, `--version` is the CLI's own.

## What it prints

- `--format json`, the default even on a terminal: one JSON value and a newline on the standard output, of the schema the declaration gives
  the answer; nothing where the answer is empty, a 204 -- a deletion, a revocation, a logout --, exit 0. `--format ndjson`: a list's items,
  or the states of a wait, one a line. `--format text` is for a person.
- An installation of a later release may answer more than this CLI's schemas say: a member, a value of a list, a form of a union. From
  1.0.1 on the CLI takes it, held to its members' types, the ones it requires, and the form of its ids, days and tags ([What a later
  release may answer](sdks.md#what-a-later-release-may-answer)), and in JSON prints it as it came. In NDJSON the lists whose items it prints
  alone -- `gb spaces list`, and those [The CLI](cli.md#what-it-prints) names --, and `--all` in every format, leave out what stands beside
  the items, as they do a page's cursor. A CLI of 1.0.0 may refuse the whole answer, `response_invalid`. So the program ignores a member it
  does not know, and gives each choice it makes on a value -- a job's `state`, a refusal's `action`, a row's `writer` -- a default.
- The standard output carries the data. The standard error carries diagnostics for a person -- what a command whose answer is empty did, and
  which of the manifest's Spaces a write whose line names none went to, among them --, and the banner GENESYSBRAIN where a person reads the
  help or a shell's start in text at a terminal (never in JSON or NDJSON, nor at `gb mcp serve`): never something to parse.
- A command run alone -- at a terminal, or under a pseudo-terminal, which an agent's host gives it as well -- and JSON or NDJSON anywhere
  read a reply masked unless it asks `--consent clear`, a bare word. So an agent running `gb` reads no clear it did not ask, nor hands one
  to its model. A person's shell whose text a terminal reads is the exception ([What it prints](cli.md#what-it-prints)). Each request
  served in clear writes its audit line.
- A credential whose level forbids the clear is answered masked, never refused. In text the standard error says why and, for each level
  that forbids, its next step: the project's switch, `gb --admin policy set --families`; a key's level, another key issued
  `--clear on_request`; an app's, `gb --admin apps update <app> --clear on_request`; an MCP host's, `--approval approved`.
- Rendered, each value stands beside its tag: `values`, `briefValues`, `nowValues` beside what displaces a row, `besideValues` beside the
  values that stand beside its statement, an answer's `values`, a plan's handles' in `data.values`. In what `gb search`, `gb chat send` and
  `gb tools` print, `--format text` writes each in its tag's place, and a tag whose value no writing it can come from holds, `not_held`, as
  `<tag> (not available in this search)`.
- Every value the CLI and the local MCP print is held to 64 lists and objects deep, its own the first (`PRINTED_DEPTH_MAX` in
  `apps/cli/src/output.ts`), as deep as the SDK reads an answer of the core's: an answer past that is `response_invalid` already, and a
  value handed the printers deeper is `output_too_deep`, exit 1, nothing of it printed -- the MCP's tool result `isError` --, never
  `internal`.

### A search and its answer

- `gb search` reads its question with `--file <path>` or `--file -` alone. In NDJSON its rows are one a line, then a last line holding the
  answer's other members, `partial` and its `presentation`: each family's exit -- on request, or forbidden by the project's switch, the
  key, its app or an MCP host not approved -- and, asked in clear, whether the reply was rendered for its reader or stays masked, and why.
- `--want answer` asks for an answer from the rows or, where the memory does not hold it, from what the model knows; `--want reason` for the
  agent's answer from its first step; `rows`, the default, for the rows alone. The answer is the reply's member `answer`: `want`, `text`,
  `stated`, `complete`, `partialReads`, `reasoned`, `steps`, `restsOn`, `handles`; `from` where an answer came, where its model says it
  comes from (`memory`, `knowledge`, `unknown`); `unitsStatedTwice` where a computation it rests on named a unit stated twice, with
  `unitsStatedTwiceTotal` where those computations count more units than they show; `noAnswer` where no answer came; and `marksUnused`
  where the search marks names (`--clear`), how many no step showed the model. It is masked as the rows are, a value a computation made
  written as its handle (`[RESULT_<namespace>_<n>]`), and asked in clear with its `values` beside its tags and handles.
- In JSON the answer is a member of the one value. In NDJSON it stands on a line of its own, `{"answer": {...}}`, after the rows and
  before the last line. In text the answer's text comes first, under `answer`, under `answer, from what the model knows` or `answer, the
  model does not know` where its `from` is `knowledge` or `unknown`, under `answer, from <from>` where a later release says another, or
  under `no answer (<cause>, <action>)` where none came; then its handles, the rows it rests on, whether its reads make it complete, the
  partial reads by step, tool and why, each unit stated twice that a computation it rests on read and took none of; then, as it came, each
  member of the answer this CLI does not know, or whose shape it does not know, as a later release may give one; then the rest. A `noAnswer`
  of such a shape, but null, puts the text under `no answer` alone; a `from` of one, under `answer, from a source this CLI does not know`.
- `complete` is never the model's word. It is true where every read the answer rests on read its set whole -- a list whose reply says
  `complete` from its first page, a graph whose reply says so, an identity's summary that cuts no list, a computation whose reply shows its
  rows whole --, and false for an answer that rests on no read, a direct answer, which rests on the first search, and an answer not from
  the memory.
- `stated` is never read off the text. It is true where the model said the answer comes from the memory and the rows or handles it rests on
  are ones the search showed, and false otherwise: the text is then the model's, from what it knows from its training or that it does not
  know it, resting on no row.
- Where the search ends with no answer, `noAnswer` says why and what to do next, `{cause, action}`, its cause the one check that ended it:
  `model_declined`, the model declined the question, its action `fix_request`, the question asked in other words; `time_ran_out`;
  `no_usable_step`, the model's last step held no answer that could be read; `no_supported_answer`, the model said its answer came from the
  memory and nothing the search showed held it up; `unheld_forms`, its answer wrote a tag or a handle nothing it read or computed holds;
  each of these four with the action `retry`. The rows the search found stand beside it, and the command exits 0.
- An answer whose model is not configured or is stopped, or that a check between the core and the masker refuses, is `answer_unavailable`,
  503, its action `ask_rows` and not retryable, exit 1: the rows alone (`--want rows`) are answered meanwhile. A model held back by a quota
  or a failure another attempt may pass is `unavailable`, 503, retryable once its wait passes.
- Whatever a search, a turn or `gb tools record-search` asks for, the rows alone among it, it needs the vector of its question. Where the
  model provider refuses the installation's calls -- its key, its account, or an address that sends them elsewhere --, it is
  `model_provider_refused`, 503, its action `ask_admin` and not retryable, exit 4: the program stops, and tells its person that whoever runs
  the installation has something to put right ([What an operation promises](promises.md#a-503-to-be-sent-again)).
- `gb search --clear <name>` marks a name for the answer's model: a person's, an organization's or a place's, as the documents write it, a
  flag a name, each whole, never split on its commas. [The release](masking.md#the-release-names-shown-to-a-model) says what the masker
  then shows and to whom. It holds for `--want answer` and `--want reason` asked in clear, where the installation configures the model it is
  shown to and the project releases a name's family (`gb --admin policy set --release '{"PERSON":"on_request"}'`). Otherwise, and for a
  name the detectors read as a card, an amount or another value of fixed form, it is `clear_refused`, 400, its issue why (`unconfigured`;
  `unreleased` where the project releases no name's family), exit 2. A name whose own family the project does not release is not refused:
  no step shows it, and `marksUnused` counts it. `gb auth status` says for a key, and `gb spaces list` beside each Space, which names'
  families the project releases (`release`), before a name is marked.
- A released answer never answers `answer_unavailable` of its destination: where that destination fails, refuses, does not serve its model
  or is held back, the search reads on, masked, to its end -- its answer, or its `noAnswer` --, exit 0.

### The agent's tools, a conversation, the changes and the identities

- `gb tools <tool>` calls one of the agent's tools opened to outside agents -- `records`, `unit-history`, `entity`, `read`,
  `record-search`, `private` --, its call the tool's as the agent writes it, one JSON object read with `--file <path>` or `--file -` alone,
  its Spaces `--spaces` or the manifest's. Names and words go in clear where the memory holds them masked: an identity as one name or the
  tag a reply wrote, a role, a filter's values, a question. An identity's name the masker takes for no one whole tag reaches the tool as no
  text, which it refuses.
- A document's id, a type's or a field's name, a number, a day and a cursor are held to their forms (`docs/architecture/formats/client.md`):
  a name written in one is refused before the call is sealed, `invalid_request` naming the member, and what the published forms cannot say
  -- a cursor's Space the call does not name -- by the masker, `envelope_invalid`, naming it in the same words, exit 2 either way. A type's,
  a field's or a filter's name of its form the catalog does not hold goes no further than the masker: the reply's `{ error }` names the
  member it stands in and lists the catalog, never the name.
- A Space of the call that the reader may not read refuses it: `not_a_member` (exit 4), or `space_not_found` (exit 5) for the project's
  owner or an administrator, and for a Space of one of a key's cones that is gone; the problem's `spacePositions` names its position in the
  call's Spaces, from 0, never the Space.
- The reply is `{ data, presentation }`, `data` the tool's reply masked as stored, or `{ error, code, nextStep }`, the call refused by the
  tool, with exit 0: the call was answered. `error` names what it cannot read, in a sentence for a model; `code` is a program's:
  `document_not_found`, `type_not_found` and `record_not_found` for what is not there or the key may not read, `invalid_request` for a call
  to be written otherwise. The standard error says the refusal too, `gb: the tool refused the call: <code>: <error>`, and its next step. A
  core of 1.0.x answers `{ error }` alone. In JSON the reply whole; in NDJSON the items of the reply's list -- its rows, records, passages or
  candidates -- a line each, then its other members beside the presentation on a last line, where `data`'s keep their names: one a later
  release puts beside `data` under a name `data` holds is not on that line, but in JSON and in text; in text its members a line each. A
  page's `next_cursor` goes back as the call's `cursor`.
- `gb tools private` takes one plan, `{ "steps": [...] }`, its steps the agent's computation, an earlier step's result named
  `{"step": n}`; its reply a step each, a handle with its kind and size where the step depends on a value, a value or rows in clear where
  it is public; no handle names a result of another call. Asked in clear, each handle's value or why it stays a handle stands beside it.
- `gb chat send <conversationId> --file - --want rows|answer|reason` reads the turn's text with `--file <path>` or `--file -` alone; the
  reply is printed as `gb search` prints its own, with `conversationId` and `message`, the turn's own id, beside `partial` and
  `presentation` on NDJSON's last line. `gb chat history <conversationId>` prints a page of `--limit` messages (25 unless given) from
  `--cursor`, `--all` every page; in NDJSON a message a line, then `nextCursor`, and `presentation` where it was asked in clear, on a last
  line. A turn that asks something forgotten deletes nothing: its reply's `memory.forget` proposes what its model names, at most 6,090
  (`FORGET_MOST`), and `memory.forgetLeftOut` says how many it left out of the documents beside its rows, or that say what holds now in
  their place, and the next step, which `--format text` prints on lines of their own (`forget left out:` and `next step:`). [The
  chat](chat.md) says what `gb chat forget` then confirms.
- `gb changes` reads the feed of changes since `--cursor`, the cursor the last call printed, none from the start; `--type-ids`, `--writers`
  and `--source` narrow it. `nextPollMs` says when to call again, 0 while more is past the cursor. `truncated` says the cursor could not be
  read on, and the page is read from the start; `narrowed`, fewer Spaces followed; `reread`, the project's identities moved.
  [The feed](agents-together.md#the-feed) says what an item holds.
- `gb identities list` lists the project's identities for its administrator: a page of `--limit` of them (25 unless given) from
  `--cursor`, each with its type, its tag, its class at the project's current `generation` (`root`, `members`) and how many documents,
  passages and writings name it. Asked in clear, each identity's forms stand beside its tag (`values`). Asked with pairs (`--pairs N`, 0 to
  100), it adds the pairs the judge is unsure of, `unsure`, each `{ identity, other, score, threshold, values }`, and how many it is unsure
  of in all, `unsureOf`: `gb --admin identities link <identity> <other>` confirms a pair, `gb --admin identities veto <identity> <other>`
  discards it. Where no pair is read, both are left out: pairs not read are never a total of none. In NDJSON the identities one a line,
  then `{"unsure", "unsureOf"}` on a line of its own where the pairs are read, then a last line holding `generation`, `nextCursor`, `pairs`
  and `presentation`. `--all` beside `--pairs` past 0 is refused as a usage error before any request: the pairs are the project's, not a
  page's.
- `gb erasures list` lists the project's erasures for its administrator, the first confirmed first: a page of `--limit` of them (25 unless
  given) from `--cursor`, each `{ erasureId, state, confirmedAt, finishedAt }`, `finishedAt` null until its state is `erased`, and never whom
  it is of. `--state` takes one state or several, `--state confirmed,erasing` those not finished: read with `--all`, a list of none says that
  the project waits for no erasure.
- Every command whose operation answers a page -- `data` and `nextCursor` -- takes `--all`, and no other: `gb administrators list`, `apps
  list`, `chat history`, `closing-grants list`, `erasures list`, `identities list`, `keys list`, `members list`, `projects list`, `requests
  list` and `types list`. A walk is no snapshot: each page is read as the core holds it when it is asked. No format of a walk prints a
  page's presentation: where its pages were asked in clear and came masked by a level, the standard error says so once, with each level's
  next step.

### A refusal

- A refusal is the command's structured result. On the standard output, the problem as one JSON value with `code`, `action`, `retryable`,
  `status` (the core's; null for a refusal of the CLI's own, made before any request or after one, as `transport_failed`, `response_invalid`
  and `credential_not_stored` are), `title`, and `detail`, `requestId` and `exhausted` (the CLI spent its retries on it) when it has them,
  and `nextStep`, its cause's. On the standard error, a line `gb: <code>: <detail>` first; then, whatever the status, a line for each of its
  issues, `gb: issue: body <path>: <code>: <message>` or `gb: issue: <in> <name>: <code>: <message>`, a message where the issue has one, and
  after it, of a type refused for the words of its texts ([Agents working together](agents-together.md#the-types-they-share)), the very
  words, `"…"`, which the command sent and the problem does not hold; `gb: to report it, this request's id: <requestId>` where an answer
  named it, as every answer of a core of 1.1 or later does; `gb: to recover: <command>` where a store did not take or did not confirm a
  credential, or `gb: to recover, <path> a new file of yours: <template>` where only a template can be given; and last `gb: next step:
  <step>`. And the exit status of its class.
- **A write whose answer was lost**, or refused by the client, may have been made. Its refusal then holds in `write` what it was sent under
  -- `idempotencyKey`, a memory's `memoryId` or a turn's `message`, the speaker's `zone` --, and its next step says the flags that the line
  lacks: `give the same line again soon with --idempotency-key … --memory-id … --zone …, and it is the same write; much later, look first
  at what is there`. A memory's key is forgotten a day after its job ended, and the line then writes its next version ([A request sent
  twice](promises.md#a-request-sent-twice)). Four have no `write`:
  - a deletion, which takes no key: look first at what is there;
  - the making of an API key, `gb keys create` and `gb keys adopt`: each run makes the client's key anew, so that the same line is another
    request, and the secret went with the answer. Its next step is one: wait, list the keys, and look for the `clientKeyThumbprint` it says.
    Where a key has it, the line it gives ends that key and stores another in its place, with all that the command asked for; where none
    has, the key was not made, and the line may be given again; where the list does not tell, stop;
  - a write that a signal cuts, told as a failure of the CLI's own, `internal`, which may have been made too: look first at what is there;
  - a write refused before it was sent, as where the masker's certificates could not be read: its next step says that it was not made.
- The core's problem is read only when it holds what its declared schema asks: one that lacks its `code`, its `action`, its `status` or
  another it requires, or holds one of another type, is the CLI's own `response_invalid` (exit 1), none of its members carried. A later
  release's is read: its `code` as it came; an `action` this CLI does not know as `none`, the exit status then 7 where it is `retryable`, 5
  for a 404 and 1 otherwise; a member more of an issue with its issue; and a member more of the problem's own left out.
- No credential the CLI knows is ever in a refusal: a value of one is printed `[redacted]`. A member a peer could have written is cut at 500
  characters, its `nextStep` among them, which is longer where the CLI's own words follow the core's: that a write may have been made, and
  how it is sent again; a list or an object is cut at its first 64 items, the cut said by a last item `… N more`. On the standard error and
  in the text format a character a terminal acts on is written as its `\uXXXX` escape.
- A refusal of the command line names what it does not read by its place on the line, from 0, the global flags counted -- `the argument at
  place 3, from 0, is no flag of this command` -- never as written: a value pasted after a flag the command does not take is printed
  nowhere.
- A credential the core made and its store did not take or did not confirm -- the destination taken, a disk full, a keychain gone, a
  keychain's tool past its bound, `--out`'s file moved once written -- is `credential_not_stored` (exit 1), a session `gb auth rotate-key`
  bound to a new key among them. Its problem names the credential made (`credential`), the key it replaced and that key's state
  (`replaced`), the store (`store`: its kind, its place, the code and title of its refusal, and `held`) and the command that recovers
  (`recovery`), which the standard error also prints whole, `gb: to recover: <command>`. `held` is `none` where no store took the secret,
  and `unconfirmed` where a keychain was handed it and did not confirm the store, or where `--out`'s file, the secret written through it,
  was moved by another process: either may then hold it. Where a keychain did not confirm it, the detail says what the CLI knows: for a
  sign-in's session, that `gb auth status` shows the session the keychain holds, this one only if it ends as the detail says, and that `gb
  auth logout` ends that one; for a session bound to a new key, that `gb auth status` says which key the keychain holds -- each run under
  the same profile outside an app's folder, with `GB_CREDENTIALS`, `GB_API_KEY` and `GB_CLIENT_KEY` unset, as those commands read the
  keychain's session there alone --; for an API key, that its recovery ends it either way. For an edge credential, the detail says its
  expiry.
- A program checks the store first where the detail says how, and recovers only where the store does not hold the credential: it runs the
  recovery as printed, or its template with `<path>` given, where the detail's condition holds -- it names one where a keychain did not
  confirm a session, signed in or bound to a new key --, once what failed the store is resolved -- a destination taken freed first --, never
  the same command again, which would make another credential. The recovery of a sign-in, and of a session bound to a new key, signs in
  again, and an edge credential's mints another, into a new file the CLI chose in its state folder, reserved from nothing when the recovery
  runs, as `--out` reserves any; an API key's rotates it with no overlap under the same profile and project, which ends it whether a store
  took it or not, into the same destination or, a key it replaced still holding the keychain's item, into a new file the CLI chose. A
  recovery keeps the command's `--allow-working-tree`, and one that signs in its `--no-browser`. Each member is what the command sent, or of
  the answer what holds its grammar; where a member the recovery is made of holds none, the key's id among them, `recovery` is null, the
  standard error has no `gb: to recover:` line, and the detail says why. Where the CLI's state folder cannot take the file -- a folder above
  it writable by its group or by others, as a umask of 002 can leave `~/.local`, among the causes the detail names --, `recovery` is null
  and `recoveryTemplate` is the command with `<path>` a parameter, a new file in a folder of the user's alone, printed as such, never as a
  command to run; filled, it runs under a recovery's condition. A sign-in on macOS can use a keychain file of the profile's own:
  the profile's whole `gb profile add` line given again, its `--keychain` that file, and `--force`.

## The exit statuses

A program decides what to do from the exit status and from `action`, never from a message's text. 1 to 7 are the CLI's (`EXIT` and
`exitStatusOf` in `apps/cli/src/output.ts`); 126, 127 and the statuses above 128 are the shell's, a run ended by SIGINT, SIGTERM or SIGHUP
among them (128 and the signal's number).

| Status | When | For example |
|---|---|---|
| 0 | It succeeded. | An ingest accepted; the same operation asked again. |
| 1 | A refusal no class below names: among them the CLI's own `response_invalid`, `credential_not_stored`, `document_plan_invalid`, `document_incomplete`, `file_unwritable` and `output_too_deep`; or, with `--wait-all`, a write or a stage that ended `failed` or `abandoned`. | `memory_id_taken`: a memory id the family of another write holds. |
| 2 | The command line is not one the CLI reads, or the action is `fix_request`; or, with `--wait-all`, a write or a stage that ended `refused`. | A flag the command does not take (`usage`). |
| 3 | `reauthenticate`, `restart_login`, `sign_request`, `seal_request`, `use_edge`, `use_admin_session`, `use_data_session`. | No credential (`credential_missing`); a revoked key (`unauthorized`); a sign-in that does not finish (`restart_login`). |
| 4 | `ask_admin`. | The key on a Space it does not hold, or writing in one it only reads (`not_a_member`, the `detail` its next step). The model provider refusing the installation's calls (`model_provider_refused`): whoever runs it is told. |
| 5 | Not found. | A job that does not exist (`job_not_found`). |
| 6 | `use_new_idempotency_key`; `reseal` or `refresh_certificates` left after the retries. | One `--idempotency-key` for two different requests (`idempotency_key_reused`). |
| 7 | A retryable refusal left after the retries, or `gb profile add` beside another that writes the configuration (`config_busy`). | The masker down, with `--no-retry` (`masker_unavailable`). |

## A job's stream

`gb jobs get <jobId> --wait --format ndjson` follows a job: a line for each state the CLI sees it in, which may be fewer than it had, since
it reads the job again after the core's Retry-After; each line the job as `gb jobs get` prints it. The last line is the job's end --
`succeeded`, `refused`, `failed` or `abandoned` -- and the process then exits 0, whichever it was: a script reads that line's `state` and
`outcome`, or asks `--wait-all`, whose exit status says it. `gb memories ingest --wait --format ndjson` prints the ingest's answer first,
then the same lines. Once a write's job has succeeded, its brief and its records may still be to come: the standard error then says so.

`--wait-all`, on the same two commands, goes on to the end of the last stage. The job says how far they have come where it is asked, `gb
jobs get <jobId> --fields state,outcome,laterStages`, and nowhere else: `laterStages` holds a member for each stage after its own, 2 the
brief and 3 the records, with its `state`, and its `outcome` and `finishedAt` once it has ended. `--wait-all` asks it by itself: the stream
holds the job again at each state one of them is seen in, and the standard error a line as each ends. One that waits for the model provider,
away or its quota spent, is `queued` meanwhile, for a week at the most ([Limits](limits.md#writes)): a program that stops waiting loses
nothing, and may ask again by the job's id for a day after the write's own end. The process exits by how the last one ended: 0 where it
succeeded, 2 where it was refused, 1 where it failed or was abandoned, and by the job's own end in the same way where no stage follows it. A
write that a later version of its document overtook or took in, or that changed nothing, has no stage of its own to wait for, and ends 0 all
the same: so a program looks at the outcome before it reads the write's records, which are there where the last of `laterStages` is 3,
`succeeded`, its `outcome` with no `unchanged`. With `--fields`, `gb jobs get --wait-all` prints `outcome` and `laterStages` beside the
fields named. A core of 1.0.x does not say how far a version's stages have come: `--wait-all` says so, and waits as `--wait` does.

Of a document's pages `--wait-all` follows each page's job, then the version that holds them all: theirs with `--whole`, else the last
page's, or, where that page's job ended otherwise than `succeeded`, the version of the last page that was taken. Where that version's last
stage succeeded, or there is none to follow, the exit is that of the first page whose job did not. The brief of a page that others follow
is `queued` until the next page's version takes its place, or for five minutes where none comes ([How it
works](how-it-works.md#the-ingest-a-write-then-three-stages)).

A page's job is shown to whoever sent the page, the same key, its heir or the same person. Without `--whole`, where the pages before a stop
were sent under another key of the app, the run that sends the rest has sent the whole document, and its wait ends `job_not_found`, exit 5:
`nextStep` says so, under which id, and that the key that sent them follows their jobs. Sent again, the file would make a second document.

Where a job cannot be read to its end -- the core away, a session ended, a signal --, the wait ends with that failure and its exit status,
and the standard error first says what is known. Of a document: each page that is not written, by its number, with why; which pages are not
known; and the line that follows the first of them, the ids of the others being in `pages` of the ingest's answer. Of one memory: the line
that follows its job. The jobs go on meanwhile: a program reads each by its id before it sends anything again.

A job that failed with `ModelCallMisconfigured` or `ModelCallStopped` in its `outcome.failure` met a model provider that refuses the
installation's calls: the program stops, tells its person that whoever runs the installation has something to put right, and once the
provider takes the calls again sends the write under a new `--idempotency-key`, since the same key gives the failed job back.

A state this CLI does not know, a later release's, is waited on like the others while the core asks for another read, its Retry-After. Once
the core asks for none, that state is the job's end: the last line, exit 0, and the standard error says that the CLI does not know it and
which release to bring it to. So the program reads the last line's `state`, and takes one it does not know for an end it cannot name.

A stream that ends without that last line is incomplete, whatever it held before: the process was ended (128 and the signal's number), or
a refusal came in the job's place (its problem on the last line, its class's status). What the program showed of it is marked incomplete,
and it asks again with `gb jobs get <jobId>`: the job's id is the handle, and the only state kept between calls.

## The credential, which the CLI reads

The program never reads a credential. The CLI does, in the order [Which credential a command calls
with](cli.md#which-credential-a-command-calls-with) gives; for a program:

1. `GB_API_KEY` and `GB_CLIENT_KEY`, a CI's variables: the API key, and the PKCS#8 of the client key it is bound to, base64 or PEM. One
   without the other is refused (exit 2). One set and empty is refused by its name before any request, by every command that asks the core
   for anything, whichever credential it takes: `usage`, exit 2, where the other is not set, `credential_invalid`, exit 3, where it is.
   `GB_APP` beside them, the key's app's id, names the writer a document's plan is bound to, so that the key's heir resumes a document the
   key stopped; without it a document is refused before any request (`usage`, exit 2): a plan is never a token's. A `GB_APP` that is no
   app's id is refused (exit 2). The CLI cannot tie `GB_APP` to the key without a request: a `GB_APP` of another app resumes that app's
   plan, and the line of a resumption on the standard error names whose plan it follows.
2. `GB_CREDENTIALS`: a file of the user's at 0600, as `--out` writes one, read through one open: a regular file, the user's, at 0600 or
   tighter, and on macOS with no ACL entry that lets another read it; a link is followed, every check made of the file it reaches. A file
   others can read is refused (`credential_file_exposed`, exit 2), and one that does not open or read, or is no regular file, by its setting
   and the system's code alone (`file_unreadable`, exit 2). A key's file names its app (`GB_APP`), a session's who signed in (`GB_PERSON`):
   what a document's plan is bound to. A session's file with no `GB_PERSON` sends no document (`usage`, exit 2). A file that holds an empty
   `GB_API_KEY` or `GB_CLIENT_KEY` is refused by that name (`credential_invalid`, exit 3). The variable set and empty names no file: the
   command goes on with what comes next here, and the standard error says with which, and to unset it or have it name a file.
3. The system's keychain -- macOS's Keychain, Linux's Secret Service --: the item of the manifest's project and app, where `gb keys create`
   put the key. A profile's keychain file (`--keychain` of `gb profile add`) is refused unless it is a keychain's file (exit 2), before
   `security` is run: given another file, `security` would write into the login keychain.
4. The session of `gb auth login`.

The keychain is reached through its tool, `security` on macOS and `secret-tool` on Linux, each run of it held to the bound [The
CLI](cli.md#signing-in-and-the-administrators-session) gives: where a keychain asks a person to unlock it and no one does, the program is
given its credential in a file, `GB_CREDENTIALS`, which is then read in the keychain's place. Past the bound, before the command's
request, the command is refused `keychain_unavailable` (exit 2), nothing changed; once the core has answered, a store is said not
confirmed, `credential_not_stored` ([A refusal](#a-refusal)), and `gb auth logout` exits 0, its keychain item perhaps left.

No secret is ever an argument of a command line, which `ps` shows to every user of the machine: a program passes none, and the CLI takes
none.

A program never runs `gb --admin`: the administrator's session is a person's. It stays in that person's keychain for its 15 minutes, and for
those minutes a program that runs as them can use it, and nothing opens. Give a program a user of its own and an app's key; or have the
person keep no such session, with `gb --admin --no-keep` on a line or a profile made with `--no-keep`. It is then in the process's memory
alone, closed with a logout when the process ends, at a signal and when its standard output's reader goes away. A SIGKILL, which no handler
sees, closes nothing: that session lives until its expiry, 15 minutes after its exchange, of no use to anyone, its key gone with the
process.

## No secret on the standard output

`gb` prints no bearer, no key and no token its release knows, on the standard output or the standard error, a terminal's included. The
commands whose answer carries a secret -- `gb auth login`, `gb keys create`, `gb keys adopt` and `gb auth edge-token` -- put it in the
keychain, or in a new file at 0600 with `--out <path>`, the name reserved before the request and its descriptor held to the end, and print
the projection their output declares: the members it names, none of them the secret, and `stored`, where it went. A member a later release
adds to that answer may be a secret: it is left out, at any depth, and the standard error says how many were, never a name nor a value, and
to bring the CLI to the installation's release. No other command keeps a secret back so: it may print what a later release adds to its
answer, a secret too, which it has no way to tell from the rest. A store that fails says its cause by a code of its own: a write the
system refused (`out_unwritable`), a mode its file system does not keep (`out_mode_not_kept`), the name another process took
(`out_replaced`), an ACL (`out_unverified`). A program is given no secret to keep by an answer of this CLI's own release.

`gb auth edge-token` is a person's, for a `curl` of their own to the edge: the core encrypts its answer for a reply key the CLI makes for
the request and holds in memory alone, and the CLI opens it. Its file is one line, `Authorization: Bearer gbe_...`, for `curl -H @<path>`,
so that the token is never an argument `ps` shows; its keychain item is its own, `<profile>/edge-token`, never the session's. It is refused
under `gb --admin`, whose session mints no edge credential. No `gbe_` is minted for a program's operation: the program calls with its key.

## What a call costs

- **A process.** Node starts, and reads the profile, the manifest, the credential and the profile's anchor state
  (`$XDG_STATE_HOME/genesysbrain/`).
- **The certificates.** A call that seals verifies the masker's certificates with the profile's anchor before it seals anything. The CLI
  keeps in its state folder the certificates the anchor admits, and verifies them again at each run. An ingest reads them from the core
  only the first time, after the anchor refused the kept ones (expired, revoked, rolled back, or signed by a root it does not pin), and on
  `refresh_certificates`. Two runs at once each keep theirs, and a run seals to the key the core served last.
- **The retries.** They are the CLI's. A safe operation, one with an Idempotency-Key, or a write declared repeatable (`x-gb-repeatable`: a
  key's revocation, an app's removal, the logout among them) is sent again on a retryable refusal or a lost answer at most three more
  times, after the core's Retry-After (60 s at most: a longer one ends the run) or a backoff with jitter from 0.5 s to 10 s, always with the
  same Idempotency-Key. An envelope the core answers `reseal` is sealed again, and the certificates are read again once on
  `refresh_certificates`. `--no-retry` gives the retry to the program: the first retryable refusal ends the run, exit 7. A marked search
  (`--clear`) retried is sealed again as a new request, so that its names may be shown to the release's destination again, each release
  with its own audit line; `--no-retry` sends it once.
- **An Idempotency-Key.** `--idempotency-key` takes a random UUIDv4 in lowercase, as the clients mint one (`uuidgen | tr A-F a-f`), bare:
  any other form, a quote in it among them, is refused before anything is sent, `malformed_idempotency_key`, exit 2.
- **A retry across two runs.** It is the program's: the same `--idempotency-key` and the same content make the second run the same
  operation, answered with the job of the first (`"repeated": true`). The CLI makes the memory id of a write named by its key from the key
  and the content, under a secret of the machine's, one for every profile, so the retry is the same request on the machine that ran the
  first; another content under the same key is another request, refused `idempotency_key_reused`, exit 6. A `--memory-id` the program names
  is taken as it is. A turn named by its key (`gb chat send --idempotency-key`) has its own id made so, of its project, Space, conversation,
  key, text and the fact it publishes: a run again is the same turn, answered as stored, and another text under the key is refused the same
  way; a `--message` the program names is taken as it is. A turn's consent is part of its request: a turn first read in clear by a shell's
  default and sent again by a script, masked, is refused the same way, its next step to send the first request again with every input it was
  sent with, its consent among them, or this one under a new key.
- **A document's pages** (`gb memories ingest --document <file>`). They are sent by a plan the CLI keeps in its state folder before the
  first page, bound to the writer -- a session's person, a key's app --: the same writer runs it again after a refusal, a signal or a kill,
  signed in again or under a key's heir, and each page is written once, none known admitted sent again. Where the pages that had gone would
  not be read, a run sends every page of the file again: after `version_open` and where their version has ended, as `nextStep` said, and
  where another key had begun it (below). A plan that does not hold together, that another hand edited -- the plan holds a MAC, under the
  machine's secret, of all it holds -- or that holds a member the CLI does not know, a later release's, is refused before any page
  (`document_plan_invalid`, exit 1), and a run ends 0 only when every page was taken: whether they were published, their jobs say. A run's
  end touches its own plan alone. `--publish` publishes the document, every page asking it; `--speaker` and `--source` declare who spoke its
  pages and what they are, every page alike; `--whole` sends them as one version. The plan holds these choices, and a run that asks another
  than its plan's is refused before any page, exit 2.
- **Which way to send a document.** With `--whole` its pages are one version, which takes the place of the whole document: a reader reads
  the version before until all of the new one is written, and then the pages that the file does not have are gone. Without it each page is a
  version of its own, read once it is written, and the pages past the end of a shorter file stay. So a program sends with `--whole` a
  document that it has whole, and without it pages that come over time. It keeps the `sourceDoc` that the first ingest printed, and puts it
  beside `pages` in the file of each later edition: without it the pages are a new document's, and nothing gives it back later.
- **A version left open.** A run with `--whole` that is cut short may leave its version open, and the same line completes it, with the same
  key or for the same person: its stderr says how many pages are confirmed, unless the run was killed. With another key of the app the line
  sends every page again, as a newer version, and says so: each page waits for the last under the key that sent it, and the version would be
  refused whole if that one had ended. Until the version is whole, a page of the document sent alone is refused, `version_open`, exit 1, and `nextStep` is
  the line to run. A newer version of the document ends the open one, and so does a week with no new page. A run that goes on with a version
  that has ended, or whose document was deleted since, stops at the first page that nobody will read, `document_incomplete`, exit 1, with
  nothing sent after it, and the same line, run once more, sends every page as the newest version. A core of 1.0.x does not say that a
  version has ended: with one, a run that goes on after a week, or beside a newer version, ends 0 all the same.
- **A version refused whole.** A run with `--whole` whose every page was taken ends 0, and its version may yet be refused as it is written:
  the key of a page ended, or a person was erased, a veto came or the masking profile began to mask more since the page was masked. Nothing of
  it is written then, and the version before stays. With `--wait` or `--wait-all` the stderr says so, once, with why, and the same line, run
  again, sends the whole file as a newer version of the same document, whether or not the file names it; `--wait` ends 0 all the same, and
  `--wait-all` ends 2. Without them, `gb jobs get` of each page's job says it, and the file is to hold the `sourceDoc`. Where the key that
  ended is the one that waits, the wait itself is refused, exit 3: the same line with a live key sends the file again. A core of 1.0.x
  writes the other pages, and each refused one is said by its number. So is one refused before a newer edition was written, which ends the
  other pages with nothing written, `older_version`: the file is then sent again only where it is still the edition to be read.
- **A typed write** (`gb memories ingest --type <typ_…@version> --records <file>`, `-` for the standard input). It names a declared version
  of the catalog by its id and number, as `gb types list` gives them, and carries records alone, a JSON list of objects of the type's
  fields. [Agents working together](agents-together.md) says how the masker holds them to the type.
- **Who wrote a row.** Every row of `gb search` says who wrote it and when, whatever `--fields` asks: `writtenAt`, its version's receipt --
  the instant to the microsecond on your own row (`mine`), its day in UTC on another's --; `order`, its place among that day's rows of the
  read, the same on every page; `source`, `document` or `said`; `speaker`, `person` or `agent`, as its credential could declare it; an
  agent's `app`; `host`, six hex digits of the MCP host that wrote it for a person; and its `version`. A row of `gb search`
  also says its `day`, the one its document states, or its receipt's, a bound (`dayIs`); what displaces it for you (`displaced`), or null;
  and the other passages its writer wrote its very words in, of those the search found (`alsoSaid`), each with its day, one row for them all. A
  key alone writes as its app's agent, `person` refused (`speaker_undeclarable`). `gb search --writers mine,<app id> --source said` reads
  only the rows of the writers and the source it names; `gb tools` takes `writers` and `source` in its call's file, and writes the same
  members, `written_at` for `writtenAt`, on the writing they belong to: its row's, or a page's, a table's, or a record's in a unit's
  `said_by`.
- **A replacement.** `gb memories ingest --replaces '{"document": "doc_...", "because": "changed"}'` writes a memory that replaces another
  its writer reads ([The memory](memory.md)); the 202's `replacement` says whether it was bound. It replaces the whole memory: a fact of it
  that still holds is written again.
- **The speaker's zone.** `gb memories ingest` and `gb chat send` send the machine's offset from UTC at the call, in whole minutes east of
  UTC, unless `--zone` gives another (-720 to 840, else `invalid_request`, exit 2, before any request): the day a statement attests, on
  which its relative times are placed, is its date in that zone; with none, its date in UTC.
- **What the arguments show.** `ps` shows every user of the machine a command's arguments while it runs. A memory's text given with
  `--content` is there: for anything that is not public, give it with `--file <path>` or `--file -`, which no other user reads. A search's
  question and a turn's text have no flag that takes them: `gb search` and `gb chat send` read them with `--file` alone, and `gb tools` reads
  the call whole off `--file`. A name `gb search --clear` marks does stand in the arguments. A file a command reads, `--file`'s or
  `--document`'s, that an editor saved with a byte-order mark reads whole, the mark read past.
- **An opened tool's call.** It costs one call of the masker, which opens it and masks its clear words, and the tool's statements: no
  model's call, but `record-search`'s vector; `private` one call of the masker more, where a step depends on a value. Under a key it wants
  the key's `search` operation, and takes the search's limit.
- **An answer.** It costs model calls the rows do not: `--want answer` one completion, which the masker sends the chat model and masks
  before the core reads a word of it, and the agent's where the rows do not state it, one a step; `--want reason` the agent's steps, ten at
  the most. Where a name `--clear` marks ties, the answer's last step is instead one call of the release's destination. The two share one
  limit, an answer's, beside the search's (429 `rate_limited` past it, exit 7 once the retries are spent), and work within the core's
  longer deadline, 90 s, which a program's own timeout leaves room for.

## Where there is no way in

Where there is no `gb` -- no Node, no process to start: a browser, a function with no binaries -- and no JOSE primitives with which to seal
by oneself, following the public format (`docs/architecture/formats/client.md`) and the clients' common vectors, there is no way in: the edge takes
the requests of a person whose client is already bound, and the product has no flow for machines.
