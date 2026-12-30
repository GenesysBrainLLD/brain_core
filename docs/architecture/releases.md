# What a release may change

This page is for whoever changes the code. It says what a patch, a minor and a major may hold, what a change brings with it, how something
is taken away, what becomes of what an installation has stored, the cases a change is likely to be, what the gate that compares the tree
with the last release says and asks, and what is done [before a release](#before-a-release) and to make one. For whoever installs the
product or calls it, the same rules are [Releases, compatibility and upgrades](../guide/releases.md).

Four words have one meaning here. The **server** is an installation's core and masker, of one release. A **program** is whatever calls it:
an SDK, the CLI, an MCP host, a client of somebody's own. An answer **grows** when its body, a success's or a refusal's, holds a member, a
value, a form or a length that the release before never sent; a refusal's new code does not count, since its `action` says what to do with
it. A release is a **patch** (1.0.1), a **minor** (1.1) or a **major** (2.0).

## What is promised

The promise is what the documents of 1.0.0 say, and it binds from 1.0.0 to the end of 1.x. What no row names is not promised.

| What | An addition | A break | Never promised |
| --- | --- | --- | --- |
| **The operations**, the core's and the edge's | An operation; an optional input; a wider bound or a value more in a request; an answer that grows, a new form keeping what every form has | An operation, an input or a member gone; an input required; a narrower bound in a request; another type, default or form of an id; a member newly required in an answer, which a newer SDK misses on an older server; a secret more in an answer that exists, which an older CLI would print | The words, but a sentence an answer declares as a constant; the order of members; `x-gb-round-trips` |
| **The refusals** | A code, a member; a refusal of its own where there was a 500 | Another status, action or `retryable` of a code; another code for a case that had one, but for `internal` | `title`, `detail`, the messages; which of two faults is said first |
| **The SDKs** | A method, an option; a value more in a type, though a TypeScript `switch` written to cover every value stops compiling until it names the new one; a Node, a Python or a `cryptography` more | What [the guide's page](../guide/sdks.md) names, gone, a package's name, its file's or its address among it; a call that worked, refused; a package that brings another, or, except in a minor, that takes a `cryptography`, a TypeScript or a `@types/node` less; a version of Node or of Python dropped before its own end of life | The rest of what they export; where a package holds each module |
| **The CLI** | A command, a flag, a member of its JSON | Any of them gone; another exit status for the same refusal; another default | `--format text`, the standard error, the help's words |
| **The MCP tools** | A tool, an optional argument, a revision of the protocol | Any of them gone | The descriptions; one that may move a model's choice is told in the changelog |
| **What a client keeps**: the CLI's configuration, a folder's manifest, the credentials file, the keychain's item | A member or a line, from 1.1 on | An older one no longer read; a line of the credentials file renamed or gone | What the CLI keeps in its state folder |
| **The formats of the wire** ([the formats](formats.md)) | A number beside the old one, answered only to who asks for it | An old number no longer taken; any change within a number, since every reader refuses what it does not know | |
| **An installation**: its settings, the names of the base it patches, what it runs on | A setting whose default keeps what is done today | A setting required, renamed or gone; another default; another major of Postgres; more hardware | The log's lines |
| **The copies of an installation** | | One that its own release can no longer restore, and then upgrade | Their inner form |
| **The database, read directly** | | | All of it: tables and columns change in any release |

**An addition is what a program can ignore and still be right.** A value a program waits for is therefore a break: a job ends in
`succeeded`, `refused`, `failed` or `abandoned`, and on a fifth end `gb jobs get --wait`, and every program written from the guide's
example, would wait for ever.

**`preview` promises less.** Every operation served today is `stable`. `preview` is for a new operation alone: a minor may change it or take
it away, with its command and its tool, and the changelog says so; a patch may not.

## Which release a change goes in

- **A patch** fixes. It adds only where that is the fix itself: a refusal in place of a 500, an optional input, an operation with its
  command and its tool. In a 1.0.x no answer grows, not even where its schema leaves its object open, but for who asks for it with a new
  input: an SDK or the CLI of 1.0.0 refuses most of what would be new there, and a client of somebody's own may refuse the rest.
- **A minor** adds, says what 2.0 will take away, or raises a major of what the images hold, or the oldest `cryptography`, TypeScript or
  `@types/node` that an SDK's package takes, which the changelog tells.
- **A major** breaks.

A **fix** makes the product do what its documents say, or stop failing. A script may have come to rely on the fault: the fix still goes in a
patch where it is loud, a refusal that says its next step, and then stands first in the notes; or where it takes away only what was refused
anyway. A vulnerability whose fix has to break a promise goes out at once, as a minor marked **Breaking**, with what to do: as a 2.0 it
would leave every 1.x without it.

One number is the server's, the SDKs', the CLI's and the MCP servers'. `version` in `package.json` names the release the tree is on its way
to, with `-dev`: `1.0.1-dev` after 1.0.0. Every part of the product says it (`tools/clients/release.test.ts`):
`npm version <number> --no-git-tag-version` writes it in `package.json` and the lock, then `./tools/emit-surface` in the documents, then
`./tools/emit-clients` in the SDKs' tables and the Python project.

## What a change brings with it

| A change of | Comes with |
| --- | --- |
| A setting, or an optional input | A default that does what is done today |
| An answer that would grow | In a 1.0.x, a new input that asks for it, so that who does not ask is answered as before, where its schema leaves its object open too. From 1.1 on, nothing: the programs of 1.0.1 and later take what they do not know |
| A refusal | A code of its own in `packages/surface/src/problems.ts`, with one of the actions there are and its next step |
| The database's schema | A step from the schema before ([a change of the schema](data.md#a-change-of-the-schema)). The release before no longer starts on a database a step has moved, so the notes of the one that brings the step say `Way back: a copy alone`: a step that can wait goes with one that cannot, and `ddl.sql` never changes for a comment alone, which moves the schema's mark too |
| What the masker computes again to compare ([below](#what-is-already-stored)) | A bridge from the stored form, and a lesson on rows the release before wrote |
| A format of the wire | A number beside the old one, sent only to who asks for it |
| What a masking masks | Its version, raised by hand ([the rules of the code](../../CONTRIBUTING.md#the-rules-of-the-code)) |
| Anything whoever uses the product would notice | A line of [the changelog](../../CONTRIBUTING.md#the-changelog), and where they have something to do, one of its Upgrade notes too, and of the pull request's |

## Taking something away

Nothing promised goes within 1.x, but for what the fix of a vulnerability has to break. It goes in 2.0, twelve months at the least after it
was said, in this order:

1. in the changelog, under Deprecated: the release that will remove it, and what to use in its place;
2. in the documents, `deprecated: true`, and so in the help, in `gb describe` and in the tool's description;
3. for a whole operation, on its answers: `Deprecation: @<unix seconds>` (RFC 9745) and, once the day is fixed, `Sunset: <HTTP date>` (RFC
   8594).

Until then it works, and keeps its lessons. Nothing is deprecated today: the code that shows a deprecation in the help and sends the two
headers is written with the first. A name never promised goes at once, with one line of the changelog.

## What is already stored

No code masks a stored text again, nor summarises it, reads its records or embeds it again: a text sent again is a new version, done whole.
So what a change does to what is stored depends on what it touches.

| The change touches | What is stored |
| --- | --- |
| What is found and masked in a text | Stays as it was masked, until its writer sends the document again, or writes the memory again under its id; a chat's turn, and a fact the chat remembered, cannot be sent again, only deleted |
| The summaries and the records: what the model is told, its contract | Stay as they were read, until a new version of the document |
| The judge's model or runtime | Each project's identities are judged again, on the installation's GPU, once the worker meets it: at its start, or a minute after it last read the runtime (`identityRunner.ts`) |
| A rule of the identities written in code | Nothing asks for it again, unless the change moves the judge's fingerprint too |
| The embeddings' model | The vectors of another model are left out of a search, and nothing says so: not in 1.x, without a step that embeds again |
| What the masker computes again to compare: a name's canonical form, a text's entries, a record's digest | It is a stored form: changed with no bridge, it gives a name a second identity, or has the stored rows refused as sources (`source_unauthentic`) |
| A built-in type | A project keeps the one it holds; one that holds none of that name yet gets the new one |

The changelog says three things of such a change: what holds for new texts alone; how to list the texts done before it, by a query that only
reads, and that cannot say what was missed in them; and what is done again by itself. For a masking, the query reads the stamp `masked_by`
([the stamp](formats.md#the-stamp-masked_by)) of the write each text names, here for every pipeline but `pipeline/12`:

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

A memory is stored as a document. `source_doc` is the id its writer gave it: `pdf_…` for a document, `mem_` and its `memoryId` for a memory.
A memory whose id begins with a digit from `8` to `f` is a fact a chat remembered, under an id of the core's own: nobody writes it again.

## The cases

| The change | Its release | What it asks |
| --- | --- | --- |
| Other words in a refusal, a description, the help | Patch | Nothing |
| A refusal in place of a 500 | Patch | One of the actions there are; the changelog says the code, and the CLI's exit status where it changes |
| A fault a script may have relied on, now a refusal | Patch | The first line of the notes, with what to write in its place |
| A list that shows less, where what it no longer shows was refused | Patch | A line under Fixed |
| An operation, an optional input, a tool, a command, a flag | Minor; a patch where it is the fix itself | A line under Added |
| A member, a value, a form or a length more in an answer; a member more in a folder's manifest | Minor; in a 1.0.x an answer's only for [who asks for it](#which-release-a-change-goes-in) | A line under Added; the notes of 1.1 say it in their head: every program of 1.0.0 goes to 1.0.1 or later first |
| A bound of a request raised | Minor | A line under Added |
| A bound of a request lowered | Major | [Taking something away](#taking-something-away) |
| A length counted another way | Patch | It goes towards the wider of the two counts: what was taken still is |
| A fix of the masking, or of how the records are read | Patch | The three things of [What is already stored](#what-is-already-stored) |
| A fix of a rule of the identities; another runtime of the judge or of the names' model | Patch where it fixes, else minor | The measures before and after, and the time the judging takes |
| A column or a table gone, or any other change of the schema that can wait | With one that moves the schema anyway | Its step, and `Way back: a copy alone` |
| Node, Postgres or a package at a patched version | Patch | A line under Security where it closes a vulnerability; the guides' steps, where it has any |
| A major of Node, or of the images' Debian | Minor | A line under Changed |
| A name never promised, gone from the documents | Any | A line under Removed |
| An operation gone, an old number of a format no longer taken | Major | [Taking something away](#taking-something-away) |
| A vulnerability whose fix breaks a promise | Minor, at once | The notes' head says it first, and its line under Security is marked **Breaking**; its entry in `tools/compare/accepted.json` |

## The gate

Gate 17, `./tools/check-compare`, holds the tree to these rules where a document can say it. It has two halves (`tools/compare/gate.ts`).
The first compares the four public documents of the tree, in `packages/surface/emitted/`, with those of the last release: the core's
`openapi-served.json`, the edge's `openapi-edge-served.json`, `cli.json` and `mcp.json`, the sealed requests and the encrypted answers among
them, and with them what each refusal's code answers. The second has the last release's own SDKs, in TypeScript and in Python, read every
kind of answer that the tree's core may give them.

The last release is the highest number tagged behind the head, `vX.Y.Z`, read from git; the one being made is `version`'s. A clone that is
shallow, or lacks the tag, is refused with the command that fetches it; so is a branch that does not hold the last release its own changelog
tells, with what to merge, and one whose changelog tells already the number that `version` still names with `-dev`. A tag of somebody's own,
written as a release's is, looks like one of ours, and has to take another name: at `version`'s number or past it, it is refused, with how
to tell ours; between the last release's and that, it is taken for the last release, which the first line the gate prints names.

Every difference has a verdict (`tools/compare/rules.ts` holds each rule):

| Verdict | What it means | What it asks |
| --- | --- | --- |
| `break` | A program right by the last release's documents, or an SDK of ours, stops working | Refused in every 1.x: do what the gate says instead |
| `grows` | An answer, what a command prints or what a tool answers holds what a program has to ignore. An SDK or the CLI of 1.0.0 refuses it, but where its schema left room for it or no SDK reads it: a reader of somebody's own may refuse it there, and the gate says which of the two, by the schema alone | Refused in a 1.0.x: send it only to who asks for it with a new input, or hold it for a minor. From 1.1 on it passes, told in the changelog |
| `person` | Only a person can say whom it breaks: another form of a text, another requirement of an operation, a value an answer no longer gives, two forms that nothing tells apart | Refused until a person has read who meets it and accepted it |
| `adds` | An addition by which no answer grows: an operation, an optional input, a wider bound of a request, a refusal's code, a header or a media type of an answer, a mark of `deprecated`, a command, a flag, a tool | It passes, told in the changelog, in a patch too: whether it waits for a minor is the reviewer's to say |
| `gone` | A name never promised, gone | It passes, told in the changelog |
| `declared` | An answer declared tighter, or what a command prints and a tool answers declared otherwise: nothing new is sent | It passes: an SDK of 1.0.1 or later holds an answer to its types, its required members and the form of its texts alone, so it takes what an older server sends |
| `unpromised` | A name never promised, new or changed | It passes |
| `words` | What a person reads | It passes: whether it is still true is the reviewer's to read |
| `number` | The documents' own number | It passes |

What a command prints and what a tool answers are read after the operations' own answers, for what they alone say otherwise: with nothing
new in them they pass, `declared`; a member or a value more `grows`; the rest is judged as an operation's answer is. Four answers the CLI
prints without their secret, those of `gb auth login`, `gb auth edge-token`, `gb keys create` and `gb keys adopt`: the CLI of 1.0.0 refuses
each whole with anything new in it, the session or the key made by then, whatever a later one prints of it.

In a minor, a `break` or a `person` that `preview` operations alone meet passes too, told in the changelog: in their documents, their
commands and their tools.

What the gate refuses is one problem after the other, each opening with a word:

- **`REFUSED`**: a `break`, a `grows` in a 1.0.x or a `person` that nobody accepted. It says where, what changed, which operations meet it,
  whom it breaks and what to do instead.
- **`UNTOLD`**: a change the changelog says nothing of. A line under Unreleased tells it -- in the commit that makes a release, under that
  release's own number -- by naming it in a code span: the member, the operation, the command, the value. One line may tell several.
- **`ACCEPTED`**: an entry of `accepted.json` that answers no refused change. It is taken out: so the first commit after a release empties
  the file.
- **`READERS`**: the two halves say different things of an answer, or the two SDKs do, or no SDK has read one, which the gate could not
  write or does not know how to ask for. No entry accepts it. Where the two halves differ one of them is wrong: find which before anything
  else.

**A change that has to go out all the same** has an entry in `tools/compare/accepted.json`, a list: `change`, the line the gate prints
after `REFUSED`; `reason`, why it goes out; and `changelog`, words of the changelog that tell it. The line holds what a part was and what
it is, so an entry lets that one change of it through, and no other; of a part that is new it holds the name alone, so that an entry lets
through whatever the part becomes before the release. The entry is part of the pull request, and whoever reviews it accepts the change or
does not. A `grows` sent only to who asks for it with a new input has one too: the documents do not say who asked.

**What the gate does not see** is what no document says: another code for a case that had one, a 500 become a refusal, an exit status, what
an SDK exports, a setting, what a client keeps, a stored form, the log. Nor does it see how the CLI makes its flags of an operation's
inputs, whether a text still says the truth, how the new server takes the requests of an older SDK, or what the masker renders beside an
encrypted answer, of which an SDK of 1.0.0 refuses a part it does not know. The first half alone compares the answers of the edge and those
of the sign-in's five operations, which no SDK reads. The author says all these in the pull request's Upgrade notes, and whoever reviews it
looks for them.

## Before a release

In this order. Run each command at the root of a whole clone, its tags fetched and `npm ci` run, with [what a local run
needs](building-and-checking.md#what-a-local-run-needs). Write the last release, which the first line of `./tools/check-compare` names, in
the place of `v1.0.1`, and the one being made in that of `1.0.2`. The block that publishes, the last of all, wants GitHub's own `gh` as
well, [installed](https://cli.github.com) and signed in (`gh auth login`) as somebody who may write to the repository.

### What is behind

`./tools/current` asks each thing's own project what the product, its CI and its guides are pinned to that is behind ([what is pinned, and
looked at](building-and-checking.md#what-is-pinned-and-looked-at)). The repository's open issue says the same, as it was on Monday. What
[the section on what the product runs on](#what-the-product-runs-on) asks to be raised now goes to `main` first, each thing in a commit of
its own; what stays behind, the pull request of the release says, with why. Where a source was not read, or answered in a form that is not
read, open its page yourself: what it would have said is not known until you have.

### The commit that makes it

On a branch from `main`, whose own run is green, the number loses its `-dev`:

```sh
npm version 1.0.2 --no-git-tag-version
./tools/emit-surface && ./tools/emit-clients && ./tools/codemap-generate
```

In `CHANGELOG.md`, Unreleased takes the number and the day, `## [1.0.2] - 2026-12-30`, and the file's end the number's link,
`[1.0.2]: https://github.com/GenesysBrainLLD/brain_core/releases/tag/v1.0.2`, in the place of Unreleased's. The relative links of that
section turn to the release's own tag, `https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/` before each path, since its notes are
read away from the repository. All of it is one commit, `chore(release): make 1.0.2`. The branch is pushed and its pull request opened:
its run on GitHub is the first of the checks.

### The checks

On that commit, those of every push and those that a release alone is worth:

| Check | What it catches that the others do not | When it is due | What it takes |
| --- | --- | --- | --- |
| The pull request's run: `./tools/ci`, and two jobs besides, `real-model` and `idp-live` | A rule of the code, a lesson, and by [the gate](#the-gate) whatever a document says | At every push | 11 minutes on GitHub |
| `docker compose -f tools/db/compose.yml build --no-cache`: the database's image, with nothing kept of an earlier build | That what pg_textsearch is made of is still at its addresses, and compiles today: the runs on GitHub take the build that their cache keeps ([what a run fetches](building-and-checking.md#what-a-run-fetches)), so the first to learn otherwise would be whoever builds that image or installs on a Mac | At each release | A minute |
| `./tools/release-clients` | What no document says: a client in use that stops at the new server, a new client that stops at the last one, in the calls that the older release's lessons make | At each release | 5 minutes on a Mac of twelve cores, and as many again where 1.0.0 is not the last release |
| `./tools/release-packages <a new folder>`, once more on each other Node that [the guide](../guide/sdks.md#installing-them) names | The TypeScript SDK's package and the CLI's on that Node, since the CI has one Node alone. It makes what [the release's own run](#the-release) makes and signs, and `./tools/ci` makes, installs and tries at every push, the Python SDK's on each Python that the guide names | At each release | A minute a Node |
| `./tools/release-bills <a new folder>` | Nothing: it makes files that the release goes out with, and `./tools/ci` holds them to the locks at every push | At each release | A second |
| The Mac's guide, typed as it stands | A step of the page nobody has typed, and what the new release makes of an older one's data, and the older one again | Where the command below prints a file | Two hours by hand, some ten minutes of them the commands' |
| The server's guide, typed as it stands | The same on a host with a GPU, whose images nothing else builds | When [its section](#the-check-of-an-upgrade-on-a-server) says | What the same section says |

```sh
git diff --name-only v1.0.1 -- docs/guide/install-mac.md tools/up tools/renew-certificates tools/product tools/gold/weights.ts tools/db/textsearch.sh services/core/db services/masker/ner-runtime services/masker/judge-runtime
```

**`./tools/ci`** names in its red the gate or the lesson that failed: [Building and checking](building-and-checking.md) says what each gate
holds, and [above](#the-gate) is what the one that reads the last release asks. The commit is put right on its branch, before the merge.

**pg_textsearch, built with nothing kept**, stops at the address that no longer answers or gives another file, or with the compiler's last
words. What it names is put right on `main` before the release: GitHub's runs stay green without it, for as long as their cache keeps the
build. The image's compiler is Debian's at one instant. A Mac's is Apple's of the day, which the line of the Mac's guide tries, on a Mac and
with no Docker: `sh tools/db/textsearch.sh prefix <a Postgres 17's pg_config>`; it fetches the archive, and none of the packages that the
image takes.

**The clients** (`tools/release/clients/`): the last release is taken out of git, and those of its suites that put a client before a server
they start, the core's or the masker's, run twice, on its own clients with this tree's server, and on this tree's clients with its server;
then the same with 1.0.0, where the last release is another. Whose each folder is, and which suites those are, is read from the code: from
what each module imports, and from the paths a suite writes. It names first the commit it runs on, then what it does not run: by name the
suites that reach a client and are not seen to start a server, by number those that start one and call it by hand. Then, of each way, how
many lessons ran, passed on its servers, passed without them, which say nothing of the two, and did not pass. It wants the empty cluster of
a whole `./tools/ci`, started with `-c allow_system_table_mods=on`: the schema of a release up to 1.0.2 makes pg_textsearch in `pg_catalog`,
where Postgres makes the one this tree pins under that setting alone. And, where that release's lock names other packages than this tree's,
it wants npm's registry, to install them. Node, Python and uv are the ones this tree pins, for the older release's lessons too.

It takes away what its run made, stopped half way too, and nothing else: its files, the processes it started, and the databases and the
roles of its suites. What it finds on the cluster besides, it says by its name after `left behind`, and leaves to you. Where both its own
process and its keeper's are killed, it takes nothing away: its folder, `/tmp/gb-ways-` and six signs, is yours to remove, and what it made
on the cluster to drop, which the next run names.

What it refuses opens with a word, and says what to do:

- **`REFUSED`**: a lesson that failed, by the line of its suite it failed at, and what it says there; where it compared two values, each
  thing they differ in, by its place: `what the lesson wants -> what came`, `+` what came besides, `-` what did not, and `...` for what two
  long texts have alike. Whoever has that client and that server meets it: undo what was not meant. What was meant, and the changelog tells,
  is taken by an entry of `tools/release/clients/accepted.json`: `lesson`, the line printed after the word; `says`, a list, which holds each
  thing the lesson says as it is printed, whole, `…` for what is left out of it; `changelog`, words of the changelog that tell it. One thing
  that is none of those texts, or another line of the suite, and the lesson is refused by it; what the changelog tells in two places is two
  entries, each text in one of them alone. A lesson that failed for the release's number alone, which each release has its own of, is said
  and not refused. A suite whose process fails though its lessons ran is refused too, and no entry takes it.
- **`UNTOLD`**: such an entry, whose words of the changelog are not in it as they stand, after the older of the two releases.
- **`ACCEPTED`**: an entry, or a text of one, that nothing says any more: it is taken out. One of 1.0.0's stays as long as 1.0.0 is asked and
  still says so.
- **`NOT RUN`**: a suite of the older release that does not start on the newer one's modules, so that its lessons say nothing: the module is
  given back what the suite asks of it; or, where nobody who calls the product meets it, an entry takes the suite, `suite` the line up to its
  comma, `says` what it says, `…` for what is left out, and `reason`, and the report goes on saying that it did not run. Or a lesson that
  runs on one of the two ways and not on the other: what it asks that one of the two lacks is looked at, and an entry takes it as it does
  one that failed.
- **`EMPTY`**: a lesson that passed without every server it starts the other way: what it started in their place is looked at.
- **`BROKEN`**: a run that cannot be read, or that says nothing. It is run again, and its suite looked at where it stays so.

What it does not see: what is new in this tree, which no lesson of an older release asks; what a lesson does past the line it failed at,
accepted or not; a lesson that neither way makes, such as one for each thing the client and the server both have, where this tree has taken
it from both; the suites it names or counts as not run; the servers a suite starts in processes of their own, whose lessons are counted with
those that say nothing though a failure of theirs is refused like any other; a double that a suite serves by the service's own module, which
counts as the service; the releases between 1.0.0 and the last one; a program that calls the API by itself, which [the gate](#the-gate)
keeps the documents for; another Python than the gates', on which both releases' SDKs run; and the packages that the older release
published, with the uv that made its Python one: its lessons run its SDKs from their sources, or from a package that they make of them, the
Python one by this tree's uv.

**The packages** (`tools/release/packages.ts`): the two SDKs as a program installs them, and the CLI as a person does. The TypeScript SDK and
the CLI are npm archives, which the lock's compiler makes of the modules, JavaScript, the SDK's with their types; the Python SDK is a wheel,
which uv builds. Each holds the modules that its entry reaches (`packages/sdk/src/package.ts`; `apps/cli/src/gb.ts`; `genesysbrain` in
`packages/anchor/python`), read from the imports, with the licence, the notices, a README and a manifest, and nothing else but, in the
CLI's, the packages of npm's that it imports, `oidc-client-ts` and the one that brings, as `npm ci` installed them. A module in no folder
that [the licence](../../LICENSE.md) names as client software stops it, and so does one that wants a package the SDK does not bring, or, in
the CLI, one that `package.json` does not depend on. None is left in the folder before all are proven, since GitHub lets nobody replace a
release's file: installed in an empty folder, file for file what it was made of; loaded, or run, its release read; and the clients' common
vectors, or those of the CLI's lessons that want no server, passed on what is installed. Nothing is downloaded. It prints how many files
each installs and the digest of them all, the wheel's `RECORD` aside, which one tree gives on any machine; the archives are the same too
where the programs that compress them are. To run it on another Node, put that Node first on the `PATH`, and in `GENESYSBRAIN_NODE_BIN`
where that is set: it prints the same digests.

**The bills of materials** (`tools/release/bills.ts`): one file for each lock, in CycloneDX 1.5, made by the program that wrote the lock and
held to it: every package once, at its version, and nothing else. The folder takes them all at once, or none. Nothing is installed or
downloaded. A file whose path says that it pins packages, `lock`, `freeze` or `requirements` among its words (`PINS`), and that has no bill
stops it: name it in `BILLS`, and among the last lines of the notes, below. A bill is made of `npm`'s locks and of uv's: another program's
wants first, in the same module, what reads its packages (`packagesIn`) and what makes its bill (`billOf`). A package that `npm` or uv
leaves out, or says once where the lock takes it from two sources, stops it as well, named with what to do. The last line names the commit
they are of, and says where the clone held a change beside it. `npm`'s holds the packages that build and check the code too, which `npm ci`
installs on a Mac, each marked `cdx:npm:package:development`: 56 of its 62 in 1.0.0, and the product runs on the other six. What no lock
holds, no bill says. `./tools/current` asks its projects of it, all but what this table leaves to a program's own lock, to Ubuntu and to the
host:

| In no bill | Where its version is |
| --- | --- |
| Node, Python, Debian and uv, in the images | The digest of the image each is taken from, in `deploy/images/` and `tools/db/postgres.Dockerfile` |
| Debian's packages, in the images | The instant of Debian's archive they are taken at, in `tools/db/debian.sources` |
| PgBouncer; Postgres with pgvector; pg_textsearch | `deploy/images/pooler/Dockerfile`; `tools/db/postgres.Dockerfile`; `tools/db/textsearch.sh` |
| HAProxy; NVIDIA's device plugin | `deploy/kubernetes/kustomization.yaml`; `deploy/cluster/nvidia-device-plugin.yaml` |
| The models' weights | The `model.json` of each runtime, `services/masker/ner-runtime/` and `services/masker/judge-runtime/` |
| `cryptography`, in a program that has the Python SDK's package | The program's own lock: the package takes any from the oldest that `packages/anchor/python/pyproject.toml` names on, and the Python SDK's bill holds that folder's lock, which a clone runs on |
| What a Mac has of its own: Node, Postgres, pgvector and uv | Sections 2, 4 and 5 of [its guide](../guide/install-mac.md); its Python is any 3.11 |
| What a server's host has of its own: k3s and NVIDIA's container toolkit | Section 2 of [its guide](../../deploy/README.md); `buildah` and `crun` are those its Ubuntu gives, and NVIDIA's driver is the host's |

**A guide, typed as it stands**: the last release installed by the page it holds; documents, memories and records written, some deleted, a
person erased, a key revoked, a follower of the feed stopped half way; the upgrade by this tree's page; the same read by the clients of both
releases; the way back; and the upgrade again. The new release has no tag yet: where the page asks for it, give its commit's full name,
which the page's own `git fetch` brings. How this is done on a server, and what a red asks there, is [its own
section](#the-check-of-an-upgrade-on-a-server). On a Mac it is [section 11](../guide/install-mac.md#11-upgrading) in zsh: type every line as
it is written, with no stand-in for anything, downloads included. A red there is a line that ends otherwise than the page says, or a thing
written that is not read again: the page is corrected, or the product, and the block typed again.

### The release

The pull request is merged once its run and the checks are green, but for the one red with which [a server's
check](#the-check-of-an-upgrade-on-a-server) lets a release go. The merge is squashed, so `main` holds another commit. Compare its tree with
the one that was checked, and take down its full name, the last line of this:

```sh
git fetch origin && git diff --stat <the branch> origin/main && git rev-parse origin/main
```

A file it lists came into `main` beside the branch, and goes out with it: the checks are run again on that commit. Only a commit that passed
them goes out, by the name taken down here, whatever comes into `main` after it.

**Its packages** are made on GitHub, from that commit and no other, by a run that signs where each was made
(`.github/workflows/release.yml`). The first line starts it, the second lists the latest by number:

```sh
gh workflow run release.yml --repo GenesysBrainLLD/brain_core --ref main -f commit=<the full name of the commit that passed>
gh run list --repo GenesysBrainLLD/brain_core --workflow release.yml --limit 3
```

It makes them by `./tools/release-packages`, so each is installed and tried there too, and its log holds their digests: they are those of
[the checks](#the-checks). It takes the last commit of the branch it is started on, and refuses one that is not the commit named, one that
`main` does not hold, and a version between two releases. Where `main` has moved on since, push a branch on the commit,
`git push origin <its full name>:refs/heads/packages-1.0.2`, name it in the place of `main`, and delete it once the run is green. GitHub
keeps the files thirty days.

**Its notes** are the changelog's section, in a file of their own, outside the clone, each paragraph and each item on one line: GitHub shows
a line's end in a release's notes as a break. This block writes it so, a table and a block of commands as they are:

```sh
git show <the full name of the commit that passed>:CHANGELOG.md | awk '/^## \[/ { on = index($0, "## [1.0.2]") == 1; next } on' |
  perl -0pe 's/^ *`{3}.*?^ *`{3}\n(*SKIP)(*FAIL)|(?<=[^\n])\n(?!\n|\z|#+ | *(`{3}|\||([-*]|\d+\.) ))\s*/ /gms' > <the notes>
```

The rest is by hand. Security, where the section has it, goes right after the upgrade notes; and before both a head, the same for each
release, so that whoever reads several finds the same thing in the same place:

- what to do or to know first, where there is anything: a fault a script may have relied on, now a refusal; a fix marked **Breaking**; from
  1.1 on, the programs still of 1.0.0, which go to a later release before the server does;
- what it is for, in the words by which [the licence](../../LICENSE.md) knows a new version: it fixes a vulnerability or a defect, keeps the
  product working with what it runs on, or adds or changes a function;
- the releases it is installed over;
- `Way back:`, always: the oldest release that [the check on a server](#the-check-of-an-upgrade-on-a-server) saw start again on the data as
  this one leaves it, or `a copy alone`; of a release that owes no such check, which changes nothing that a server runs, what the last one's
  notes say, or the last one itself where they say `a copy alone`. Beside it, what that release reads otherwise there, where something is
  known;
- what holds for the texts already stored, and the settings that are new, where there are any.

They end as every release's do, the packages by their addresses and the bills by their names:

```markdown
## The SDKs and the CLI

Each SDK of this version is a package among its files, which one command adds to a program, and so is `gb`, which one command installs. [The guide](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.2/docs/guide/sdks.md#installing-them) says how it is installed with no internet, and how its file is checked.

- TypeScript, on Node 24 or 26: `npm install https://github.com/GenesysBrainLLD/brain_core/releases/download/v1.0.2/genesysbrain-1.0.2-typescript-sdk.tgz`
- Python, on CPython 3.11 to 3.15: `pip install https://github.com/GenesysBrainLLD/brain_core/releases/download/v1.0.2/genesysbrain-1.0.2-py3-none-any.whl`
- The CLI, on Node 24 or 26: `npm install --global https://github.com/GenesysBrainLLD/brain_core/releases/download/v1.0.2/genesysbrain-1.0.2-cli.tgz`

## Support

Version 1.x receives security fixes until at least December 2031. The [support policy](https://genesysbrain.com/support.html) says which releases are supported and how to report a vulnerability.

The software bills of materials (CycloneDX) of this version are among its files. Those that name an SDK are of the SDK in a clone of the repository: its TypeScript package brings no other package, and its Python one takes the program's own `cryptography`.

- The server, the command line and the TypeScript SDK: `genesysbrain-1.0.2-node.cdx.json`
- The Python SDK: `genesysbrain-1.0.2-python-sdk.cdx.json`
- The masker's judge model: `genesysbrain-1.0.2-masker-judge.cdx.json`
- The masker's name-recognition model: `genesysbrain-1.0.2-masker-ner.cdx.json`, and with CUDA 13 `genesysbrain-1.0.2-masker-ner-cuda13.cdx.json`
```

**The block that makes it.** A release is not changed once it is out: by the repository's setting of release immutability, GitHub keeps its
tag and its files as they are, and lets its title, its notes and its marks alone be edited ([immutable
releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)). So it goes out whole, the packages
and the bills among its files from the start. Give the block the commit's full name, the number of the packages' run, the notes, and a
folder that is not there yet, which it makes, both outside the clone:

```sh
TAG=v1.0.2; COMMIT=<the full name of the commit that passed>; RUN=<the run's number>; NOTES=<the notes>; FILES=<a folder that is not there yet>
git fetch origin && git merge-base --is-ancestor "$COMMIT" origin/main && git switch --detach "$COMMIT" &&
  [ "$TAG" = "v$(node -p 'require("./package.json").version')" ] && npm ci && mkdir "$FILES" &&
  ./tools/release-bills "$FILES/bills" &&
  gh run download "$RUN" --repo GenesysBrainLLD/brain_core --name packages --dir "$FILES/packages" &&
  (for FILE in "$FILES"/packages/*; do gh attestation verify "$FILE" --repo GenesysBrainLLD/brain_core --source-digest "$COMMIT" || exit 1; done) &&
  NAMED=$({ basename -a "$FILES"/bills/*
    basename -a "$FILES"/packages/* | sed "s|^|https://github.com/GenesysBrainLLD/brain_core/releases/download/$TAG/|"; } | sed 's/$/`/') &&
  [ "$(grep -oF "$NAMED" "$NOTES" | sort -u)" = "$(printf '%s\n' "$NAMED" | sort)" ] &&
  git status --short && [ -z "$(git status --short)" ] &&
  { git ls-remote --exit-code https://github.com/GenesysBrainLLD/brain_core "refs/tags/$TAG"; [ $? -eq 2 ]; } &&
  ls "$FILES"/bills "$FILES"/packages && git rev-parse HEAD &&
  printf '%s on this commit, with these files? ' "$TAG" && read -r answer && [ "$answer" = yes ] &&
  gh release create "$TAG" --repo GenesysBrainLLD/brain_core --target "$(git rev-parse HEAD)" --title "${TAG#v}" --notes-file "$NOTES" \
    "$FILES"/bills/* "$FILES"/packages/*
```

It asks before it publishes: answer `yes` where the commit is the one that passed, and the digests in the run's log are those of [the
checks](#the-checks). What goes out is the bills it made and the packages the run made, tried and signed, and nothing that is beside them.
Each command runs only where the one before ended well, so where the block ends without asking nothing is out: the commit is not in `main`,
or its tree does not name this release; the folder is there already, as another try leaves it; a bill failed; the run has no packages, or
one of them was not made from that commit; the notes are not there, or lack a code span that ends with a bill's name or with a package's
address, as another release's do; the clone holds a change, which it lists; the tag is there already, and GitHub would give the release that
tag's commit, whatever `--target` names; or GitHub did not answer, which does not say that there is no tag. Put that right, and run it again
with another folder that is not there yet.

`gh` makes a draft, uploads each file to it, then publishes it ([its manual](https://cli.github.com/manual/gh_release_create)), and with it
the tag, on that commit. Then `git fetch --tags && git rev-parse 'v1.0.2^{commit}'` answers the commit, and the release's page says
`Immutable` and holds those files under Assets. Where the release fixes a vulnerability, its advisory is published then, as
[SECURITY.md](../../SECURITY.md) promises.

Last, both SDKs and the CLI are installed from the release's own addresses, as whoever reads the page does: in a new folder with no clone in
it, by the guide's commands, [the SDKs'](../guide/sdks.md#installing-them) and [the CLI's](../guide/cli.md#installing-it), those that read the release of what is installed and the one that checks a file among
them. Nothing before the release sees those addresses.

Where `gh` fails or is cut short, look for the tag first, by the first line below: where it prints one, the release is out. Where it prints
nothing, a draft may be left, since `gh` tries to delete its own and may fail at that too ([its
code](https://github.com/cli/cli/blob/trunk/pkg/cmd/release/create/create.go)). The second line lists the drafts, which only who may write
to the repository sees, by number and tag; the third deletes one, by its number: each that names `v1.0.2`, and no other. Then the block is
run again, with another folder.

```sh
git ls-remote https://github.com/GenesysBrainLLD/brain_core refs/tags/v1.0.2
gh api --paginate repos/GenesysBrainLLD/brain_core/releases --jq '.[] | select(.draft) | "\(.id) \(.tag_name)"'
gh api --method DELETE repos/GenesysBrainLLD/brain_core/releases/<the number of that draft>
```

A release is never made again: a bad one is followed by another, and marked `[YANKED]` in the changelog.

### The commit after it

It names the next number, `1.0.3-dev`, by the commands of [the commit that makes a release](#the-commit-that-makes-it), and opens an
Unreleased of its own in the changelog, above the release's section, its link at the file's end again:
`[Unreleased]: https://github.com/GenesysBrainLLD/brain_core/compare/v1.0.2...HEAD`. `tools/compare/accepted.json` is `[]` again, as [the
gate](#the-gate) asks. The branch goes to `main` like any other.

## What the product runs on

A program tells what is behind, and a person raises it: nothing raises a version by itself, and nothing in the product looks for updates
([what is pinned, and looked at](building-and-checking.md#what-is-pinned-and-looked-at)). Each thing is raised to the newest of the line it
stays on, and a line that ends is told six months before. Node, Postgres, the images' bases and the packages of the locks are raised every
two months, all at once, after Postgres's own releases; and within a week where a vulnerability in one of them can be used against an
installation set up as the guides say. The models and their runtimes are raised only when they have to be: another one changes what is
masked, or has every project's identities judged again. Postgres stays 17 for the whole of 1.x, since another major asks every installation
to carry its data over.

## The check of an upgrade on a server

The CI builds no image and starts no cluster. So before a release, someone installs the last one on a server, fills it, takes it to the new
one, back, and forward again, by [the server's guide](../../deploy/README.md) alone. What only a server shows -- an image that does not
start, a step the guide leaves out, a row the older release cannot read -- is met there, or by whoever upgrades first.

**When a release owes it**: when something changed, since the release before, that a server runs, that its images are built of, or that the
server's guide has run, the guide itself among it. This lists it, on the commit the release is made of, its tag there already or not:

```sh
LAST=$(git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' HEAD^)
git diff --stat -I '"version": ' "$LAST" HEAD -- deploy services packages package.json package-lock.json .dockerignore tools/node tools/script.ts \
  tools/db tools/copies tools/watch tools/gold/weights.ts tools/idp tools/custody tools/operator tools/bar-subject tools/model-calls tools/models \
  tools/rehearsal tools/rehearse tools/deploy/left.ts tools/rehearsal-left ':!packages/sdk' ':!packages/anchor/python' ':!*.test.ts' ':!*_test.py' \
  ':!*/testing/*'
git diff --stat "$LAST" HEAD -- services/masker/src/custody/testing/provision.ts packages/anchor/src/testing/testAnchor.ts
```

Where it lists anything the whole check is done, not the part that seems touched; where it says nothing the release does not owe it. It leaves
out what no server runs: the CLI and the two SDKs (`apps`, `packages/sdk`, `packages/anchor/python`), which the rehearsal calls from outside,
and of which an image may hold a copy and starts nothing; the lessons, and what they alone import, but for the two files of its last line,
which make a trial's TEST material; and the release's own number, a line `"version":` of `package.json`, of its lock and of the documents. A
lesson holds the list to what the images copy and to the files the guide names (`tools/deploy/images.test.ts`).

**What it needs**, beside a host, is what an installation has of its owner's: names with their certificates, the people's issuer, a model
provider, an MCP host. `./tools/server-check` (`tools/release/server/`) makes them in a folder, puts them on the host's cluster and takes
them away at the end. Alone, it lists its commands; each says as it ends what comes next, and where it stops, why and what to do. Each
folder's check has an id of its own, by which its things are told from another check's and from somebody's: the value of the label
`genesysbrain/server-check` on the cluster, and the end of its lines in the host's `/etc/hosts`.

- **The names** are under `.test`, which nobody can own, their certificates of an authority made for this check alone, whose key is thrown
  away once it has signed them. The cluster's DNS reads them from `coredns-custom`, k3s's ConfigMap for names of one's own, and the host
  from the lines of its `/etc/hosts` that end in `# server-check` and the check's id. The component `server/trust`, which the installation's
  kustomization names, has the core's two processes and the masker trust that authority, and gives the installation the check's id: one
  without it is somebody's, to every command here.
- **The people's issuer** is a Keycloak on a database of its own.
- **The model provider's stand-in** (`tools/release/server/testing/provider.ts`) is an https server that answers in the forms the product
  asks for, as the lessons' doubles do (`tools/product/testing/modelAnswers.ts`): the check calls no real model, and an answer in words
  begins by saying so. A text has one vector each time it is masked, though its masking draws the tag of an amount anew: with a vector of its
  own for each, one search answers otherwise twice. And the sections that the check writes differ in their words, so that no two of their
  records are alike: of records with one vector the search for the nearest takes those its index meets first, which are others on a copy
  restored.
- **The MCP host** is its client document, which the stand-in serves too. The core refuses an address that is private or reserved
  (`cimd_address_refused`), as all of a cluster's are. So the host's name is given 192.0.1.1, somebody's as every address that the core
  takes is or may be, and the cluster's node turns it to the stand-in's pod, whichever it is, for as long as that stands (`externalIPs`,
  `tools/release/server/cluster/provider.yaml`): nothing of the check asks by that name before the pod is ready or after it is gone.

**Made ready**, in this order, as root on the host and in one shell:

1. The host is one that section 1 of the guide takes, nobody else's, with 100 GB free, and Node 24, uv, git and OpenSSL 3 on its `PATH`. Its
   port 443 need not be open to anyone: the clients run on the host itself. Where it has a cluster already, `kubectl get namespaces` lists
   there neither `genesysbrain`, an installation's, nor `server-check`, another check's. Such a check is ended first, as is said below, **At
   the end**; for an installation of somebody's, take another host. `up`, below, looks too, and at what else a check has: the installation's
   priority class, `genesysbrain-data`; the ConfigMap `coredns-custom` of the cluster's DNS, whatever names it gives; and the check's names
   in `/etc/hosts`. Where one of these is there and not its own check's, it stops before it applies anything, and says whose it is and what
   to do.
2. The check's folder, which holds nothing else, since the end of the check removes it whole; and in it a clone of each of the two releases
   with its packages, whose clients are called. Its path is of letters, digits, `.`, `_`, `-` and `/` alone: `./tools/server-check` prints
   lines of a shell that hold it, and takes no other. Until the new release has its tag, its commit stands for it. Typed again after it
   stopped half way, the block begins anew:

   ```sh
   CHECK=/srv/server-check LAST=<the last release's tag> NEXT=<the new one's, or its commit>
   install -d -m 0700 "$CHECK" && cd "$CHECK" && rm -rf next last &&
     git clone https://github.com/GenesysBrainLLD/brain_core.git next && cp -R next last &&
     git -C last checkout "$LAST" && git -C next checkout "$NEXT" &&
     (cd last && npm ci) && (cd next && npm ci) && (cd next/packages/anchor/python && uv sync --frozen)
   ```

   Another path does as well, but for one under `/root`: the pods see the folder of the copies at the host's own path, and in their image
   `/root` is shut to the user who writes them.
3. The cluster, by section 2 of the last release's guide, `$CHECK/last/deploy/README.md`, its `SOURCE` being `$CHECK/genesysbrain`: a third
   clone, the guide's own, which section 6 moves from one release to the other. On a host that keeps the cluster of an earlier check, that
   clone alone, and whatever the section says otherwise than it did then.
4. What the guide does not give:

   ```sh
   cd "$CHECK/next" && ./tools/server-check make "$CHECK" && ./tools/server-check up "$CHECK" && . "$CHECK/server/program.env"
   ```

   `up` ends once the issuer, the stand-in and the MCP host answer from the host by their names, which are in the cluster's DNS too; the
   installation's own two answer from the first turn on. Typed again, it goes on from what stands. `program.env` holds what the check's
   program and the rehearsal are told of the installation, and the trust of its names for every Node: any other shell sets `CHECK` again and
   reads it first.
5. Sections 3 and 4 of the last release's guide, by the table below, after `cd "$SOURCE"`: section 3 builds the images of the tree it is
   typed in, and names them by it.
6. The realm, by the command of the guide's section 1, "Keycloak, as code", typed in `$CHECK/next`: the Keycloak that `up` brings is the
   new release's, and the last release's program may not know what it asks of a realm, as 1.0.1's does not. Then the client in it by which
   the rehearsal makes its people ([section 8](../../deploy/README.md#8-the-rehearsal)):

   ```sh
   cd "$CHECK/next" && ./tools/server-check client "$CHECK"
   ```

   It ends by saying that what the check needs is there: the first turn, below, goes on from section 5.

| What the guide leaves to whoever installs | In the check |
| --- | --- |
| `SOURCE`, `INSTALLATION`, `REHEARSAL` | `$CHECK/genesysbrain`, `$CHECK/installation`, `$CHECK/installation-rehearsal` |
| `<core host>`, `<mcp host>`, `<issuer>` | `core.server-check.test`, `mcp.server-check.test`, `id.server-check.test` |
| The provider's address | `https://models.server-check.test/v1`: a line `OPENAI_BASE_URL=` more in `core.env` and in `masker.env`, the release's `GENESYSBRAIN_RELEASE_BASE_URL`, and at the rehearsal the counter's two |
| The counter's two caps, at the rehearsal | `400` and `400`, the run's own: a call to the stand-in costs nothing |
| The release's name, its cache and its days | `server-check`, `none_declared` and `0` |
| The model key, the certificates of the two names, `authorities.pem` | `cp -R "$CHECK/server/given/." "$INSTALLATION/"`, once the example is copied there. `authorities.pem` is what [section 11](../../deploy/README.md#11-the-watch-and-its-alerts) gives the watch, and at the rehearsal what goes after the counter's certificate |
| `components:` in the installation's kustomization | `../server/trust`, beside those that sections 9 and 11 add |
| The masker's keys | TEST material, its environment `dev`, its recovery key in `$CHECK/recovery` |
| `curl`, on the host, of the closed port 443 (section 6) | With `--cacert "$CHECK/server/authority/ca.pem"`: `program.env` gives the trust of the names to Node alone |
| Keycloak's administrator | `admin`, its password's file `$CHECK/server/cluster/secrets/admin-password` |
| The folder of the copies, on the host and as the pods see it (section 9) | `$CHECK/copies`, both |
| The watch (section 11) | Its installation's name `server-check`, and the line `GENESYSBRAIN_WATCH_COPIES`, which the example leaves out by a `#`; no alerts, since they want a mail server |

Beside the guide's own sections this takes minutes: the clones and their packages one or two, `make` some seconds, and `up` the time to fetch
three images, 510 MB in all, and to start Keycloak for the first time, each of its waits given up after ten minutes.

**The program.** `./tools/installation` fills an installation by its public doors, keeps what every reading of it answers, and asks them all
again later. It is run in `$CHECK/next`, and calls the clients of the clone `GENESYSBRAIN_INSTALLATION_CLIENTS` names, this tree's unless
given, `$CHECK/last` for the last release's. It says on its first line whose they are: read it, since nothing else tells one release's
clients from the other's. A reading by an operation those clients do not have, the newer release's own, is said and not asked. It keeps what
it wrote in a folder of its own, `GENESYSBRAIN_INSTALLATION_KEPT`; its other settings are the rehearsal's, but for the counter's, the caps',
Python's and the report's. `program.env` gives them all. What is wrong is a line, with its operation and its place, and an exit status of 1:
a command that writes then keeps nothing, and the state before it stands, so that the next one says it again. Alone, it lists its commands.

**Its two queries** are run by `psql` in the database, `psql -U postgres -d genesysbrain -v ON_ERROR_STOP=1 -At`. The one that
`./tools/installation tables` writes, which the turns below call the query, answers a line a table, with its rows and their digest, all read
at one instant, and what is under way. The one that `./tools/installation large` writes is run once, in the second turn, and makes a Space of
a customer's size: what depends on a size is not met by the program's own writing, some 25 passages by the public doors. Within a minute it
writes 21,000 invented passages, a few of them with a vector, in a project apart that no reading asks for; and it ends with a line that says
how large the table of their words is, and from which size on Postgres makes an index with more than one process
(`min_parallel_table_scan_size`), which that table must be well past.

**In order.** The guide's commands are typed as they stand, from `$SOURCE` but for `./tools/rehearse`, each timed and logged: one that has to
be typed otherwise, or added, is a fault of the page or of an image, corrected before the release. The guide is the last release's for the
first turn, `$CHECK/last/deploy/README.md`, and the new one's, `$CHECK/next/deploy/README.md`, for all the others.

| Turn | What is done | What must hold |
| --- | --- | --- |
| 1. The last release | Sections 1 to 4, as above; 5, 9 with copies to a folder, 11 | Every pod ready; and once the folder is copied and the first whole copy is there, ten to fifteen minutes after the start, the watch's `main.ts once`: each check within its bound |
| 2. Filled | The audits' reader's role made, by section 8's command on `deploy/example/rehearsal/audits-role.sql`: the program requires it; `write` by the last release's clients; the large Space; `read` by both; the query | The large Space's line, as above; no difference; no table `EMPTY`, and nothing `under way` |
| 3. The upgrade | The tree's section 6. The stand-in told to wait; `ask` by the last release's clients and, on the same line, the stop of the core; the query before the first apply and after it; the stand-in let go before the second | A job and a deletion `under way` at the stop; the query's two answers alike, line for line; every pod on the new images |
| 4. Read | `read` and `add` by both releases' clients; the query; the folder copied (section 9), then `main.ts once`; `restore plan --to` an instant before the upgrade, and `latest` (section 10) | `ended, once`; no difference, and nothing `moved`; nothing `under way`; each check within its bound; each plan names the version of its day |
| 5. The rehearsal | Section 8, on the stand-in, `./tools/rehearse` itself typed in `$CHECK/next`, whose packages are those of the clients it runs; a new folder in `GENESYSBRAIN_REHEARSAL_OUT` at each run. The audits' role is there, and its command, which refuses to make it twice, is left out; what takes the counter off takes the role too, and it is made once more for the turns after | Every step passed, and nothing left |
| 6. Back, the data as it stays | Section 6, "Going back"; `read` by both releases' clients; then one release further back, as is said below; then the upgrade again, from there | No difference, what was written after the upgrade read too: `Way back:` names the oldest release seen so, and no other |
| 7. Back, from the copy | `take`, and the query until nothing is `under way`; "Going back" by the block that puts the database back, from the copy of turn 3, the large Space in it; the query once the copy is back, before the core is applied; `read --state <n> --restored`, the number `ask` gave its state; `take`, and the query as before; the upgrade again, and `read` by both releases' clients | The query's answer alike, line for line, to the one of before the upgrade, in turn 3; no difference from the day of the copy -- where nothing was put back, what the first `take` took away is a difference --, the follower's cursor refused once; at each `take`, nothing `still holds` what was taken away, and nothing else `moved`; no difference once upgraded again |

**After a `take`** the core is stopped only once the query says that nothing is `under way`: a step of the identities may still be to come, and
the next reading would tell differences that are none.

**Told to wait**, the stand-in takes 20 s before each answer about a document, so that one is still under way when the core is stopped; the
second line lets it go:

```sh
kubectl -n server-check exec deployment/provider -- sh -c 'echo 20 > /tmp/wait'
kubectl -n server-check exec deployment/provider -- rm -f /tmp/wait
```

**One release further back**, in the sixth turn: where the last release's own notes name an older one in `Way back:`, the data goes on back
to that one, by the same commands of "Going back", with that release's tag and its images' in the place of the last one's, and is read by
its clients and by this tree's. Its clients are those of one clone more, made now, and named to the program as the last release's are,
`$CHECK/older`. Its images are on the cluster since an earlier check, by the tag that its guide gave them, or are built in that clone, by
section 3 of its own guide: so the clone is made under `umask 022`, since section 4 leaves the check's shell under `077`, and 1.0.0's
images, built of files so written, hold some that their processes cannot read:

```sh
OLDER=<the tag of the release that `Way back:` names in the last one's notes>
cd "$CHECK" && rm -rf older && (umask 022 && cp -R last older && git -C older checkout "$OLDER" && cd older && npm ci)
```

**Timed**, beside the third turn and the sixth, each of these in a shell of its own in `$CHECK/next`, from before the core's stop until it
is back. Where they say otherwise than the guide does of an upgrade's time (section 6) and of a pod's end (section 7), the guide is
corrected:

```sh
./tools/server-check outage "$CHECK"   # how long the core and the hosted MCP do not answer, at the least and at the most; Ctrl-C ends it, and it says the sums
./tools/server-check ends masker-0     # when each container of the masker's pod ends: the last release's in the third turn, the new one's in the sixth
./tools/server-check ends database-0   # the same of the database's, whose copies' sidecar and the watch's end with it
```

A release with a step of the schema has one turn more in the third: its core's API applied without its worker, `kubectl apply -k
<installation> -l 'app.kubernetes.io/name notin (core-worker)'`, and the query again: the step runs as the core's pods start, and the worker
would change rows besides. A table it changes has another digest, and must have the rows the step says. And it has no sixth turn: the older
core refuses the data as it stays (`schema_refused`), its notes say `Way back: a copy alone`, and what the sixth times is timed in the
seventh.

**What it does not see**: the mail of an alert, an erasure stopped between two of its steps, and a document half sent. What no reading shows
is seen by the query alone, and only while the two releases have one schema: the tables `UNSEEN` names, in
`tools/release/installation/tables.ts`, and, of any other, the rows and the members that no answer holds, such as the audit's line of a
member added. What a later writing moves in an answer that ranks or counts what is there is not compared (`moved`, in
`tools/release/installation/readings.ts`), nor, after a `take`, what is left of an answer that held something taken away: both are held only
to be answered, or refused, as they must be. And the program writes the forms that a customer's installation holds most, not each one there
is: `tools/release/installation/write.ts` says which.

**How long it takes**, once what it needs is there: an afternoon, most of it waits, all within 23 hours of `write`, past which its states
are read no more. On one host, of one NVIDIA L4 and eight processors: the six images eleven minutes the first time and one or two
afterwards, and eight to thirteen to load them; the first start two; `write` nine to twelve, seven of them the wait of an account's erasure;
each upgrade or way back that leaves 1.0.0 or 1.0.1 four to six, and two to four that leaves a later release; the rehearsal twelve to
thirteen, and two each to put its counter on and to take it off.

**A red** is never run again in the hope that it passes. A difference is what the release changed: either the changelog tells it, and
whoever reviews it reads the line, or it is a fault, and the release waits. A table whose digest moved while the core was stopped means that
something else writes. A command of the guide that fails is a fault of the page or of what it starts: it is corrected in the tree, and the
turn is made again from its start. Where turn 6 alone is red the release may still go, its notes saying in `Way back:` the last release,
where the red is of the older one alone, else `a copy alone`.

**At the end**, `./tools/server-check away "$CHECK"` takes off the cluster the installation and all that `up` brought, known by the check's
id, and off the host the check's lines of `/etc/hosts`; what is another check's or somebody's it leaves, and names. Its last line is the
command that removes the folder, with the installation's secrets, the clones and all that the check kept: what is wanted of it, such as the
rehearsal's report, is kept elsewhere first. The cluster, the image builder and the images' layers may stay for the next check.

Where the folder of a check that still stands is gone, `away` takes the check's id in its place. The check's lines of `/etc/hosts` end in it,
and on the cluster it is the last column of what stands:

```sh
kubectl get namespaces,configmaps,priorityclasses --all-namespaces --selector genesysbrain/server-check --label-columns genesysbrain/server-check
```

Look first at what stands, and that nobody needs it: an installation goes with its data. Then, as root on the host, in a clone of the
source, where no package need be installed. It is of the release that was checked or of a later one, since 1.0.0 and 1.0.1 do not have the
command:

```sh
./tools/server-check away <the check's id>
```
