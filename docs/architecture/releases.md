# What a release may change

This page is for whoever changes the code. It says what a patch, a minor and a major may hold, what a change brings with it, how something
is taken away, what becomes of what an installation has stored, the cases a change is likely to be, and what the gate that compares the
tree with the last release says and asks. For whoever installs the product or calls it, the same rules are [Releases, compatibility and
upgrades](../guide/releases.md).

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
| **The SDKs** | A method, an option; a value more in a type, though a TypeScript `switch` written to cover every value stops compiling until it names the new one | What [the guide's page](../guide/sdks.md) names, gone; a call that worked, refused; a version of Node or of Python dropped before its own end of life | The rest of what they export |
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
- **A minor** adds, says what 2.0 will take away, or raises a major of what the images hold.
- **A major** breaks.

A **fix** makes the product do what its documents say, or stop failing. A script may have come to rely on the fault: the fix still goes in a
patch where it is loud, a refusal that says its next step, and then stands first in the notes; or where it takes away only what was refused
anyway. A vulnerability whose fix has to break a promise goes out at once, as a minor marked **Breaking**, with what to do: as a 2.0 it
would leave every 1.x without it.

One number is the server's, the SDKs', the CLI's and the MCP servers'. `version` in `package.json` names the release the tree is on its way
to, with `-dev`: `1.0.1-dev` after 1.0.0. Every part of the product says it (`tools/clients/release.test.ts`):
`npm version <number> --no-git-tag-version` writes it in `package.json` and the lock, then `./tools/emit-surface` in the documents, then
`./tools/emit-clients` in the SDKs' tables and the Python project.

The commit that makes a release takes `-dev` off so, gives the changelog's Unreleased its number and its date, with the number's link at the
file's end, and turns the relative links of that section to the release's own tag, since its notes are read away from the repository. The
tag, `v1.0.1`, goes on that commit of `main`; and the commit after it names the next number in the same way, with `-dev`, under an
Unreleased of its own, whose link at the file's end compares from the new tag. A release is never made again: a bad one is followed by
another, and marked `[YANKED]` in the changelog.

**The notes of a release**, on GitHub, are that section of the changelog, its upgrade notes first and then Security, where it has them,
under a head that is the same for each, so that whoever reads several finds the same thing in the same place:

- what to do or to know first, where there is anything: a fault a script may have relied on, now a refusal; a fix marked **Breaking**; the
  programs still of 1.0.0, which go to a later release before the server does;
- what it is for, in the words by which [the licence](../../LICENSE.md) knows a new version: it fixes a vulnerability or a defect, keeps the
  product working with what it runs on, or adds or changes a function;
- the releases it is installed over;
- `Way back:`, always: the oldest release that starts again on the data as this one leaves it, or `a copy alone`;
- what holds for the texts already stored, and the settings that are new, where there are any.

They end with until when 1.x is supported, which is December 2031 at the least by [the support
policy](https://genesysbrain.com/support.html), and with a software bill of materials (CycloneDX) for each package.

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
([the stamp](formats.md#the-stamp-masked_by)) of the write each text names, here for every pipeline but `pipeline/9`:

```sql
SELECT DISTINCT t.kind, w.project_id, w.cluster_id, t.id, d.source_doc
FROM core.tier3_namespaces w JOIN (
    SELECT 'document' AS kind, project_id, document_id AS id, tier3_ns AS ns FROM core.passages
    UNION ALL SELECT 'document', project_id, document_id, brief_ns FROM core.documents
    UNION ALL SELECT 'document', project_id, document_id, tier3_ns FROM core.memories
    UNION ALL SELECT 'turn', project_id, conversation_id || ' ' || position, tier3_ns FROM core.conversation_messages
) t ON t.project_id = w.project_id AND t.ns = w.ns
LEFT JOIN core.documents d ON d.project_id = t.project_id AND t.kind = 'document' AND d.document_id = t.id
WHERE w.masked_by::jsonb ->> 'pipeline' <> 'pipeline/9' ORDER BY 1, 2, 3, 4;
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

## What the product runs on

Node, Postgres, the images' bases and the packages of the locks are raised every two months, all at once, after Postgres's own releases; and
within a week where a vulnerability in one of them can be used against an installation set up as the guides say. The models and their
runtimes are raised only when they have to be: another one changes what is masked, or has every project's identities judged again. Postgres
stays 17 for the whole of 1.x, since another major asks every installation to carry its data over.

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

**What it needs.** The first time it is some hours' work, none of it in the repository; kept, it serves every release after.

- **A host** as sections 1 and 2 of the guide ask, nobody else's, with root on it and 100 GB free. Its port 443 need not be open to anyone:
  the clients run on the host itself.
- **The installation's names**, under `.test` and an authority of the trial's own: in the host's `/etc/hosts`, and in the cluster's DNS,
  which k3s reads from a ConfigMap `coredns-custom` of `kube-system`.
- **Keycloak** in the cluster, its realm made by `tools/idp/apply.ts`; and, of [section 8](../../deploy/README.md#8-the-rehearsal), the
  rehearsal's client in it, and the audits' reader, which the program requires. Its role is made before the second turn, by that section's
  command on `deploy/example/rehearsal/audits-role.sql`, which refuses to make it twice: at the fifth turn it is there, and the command is
  left out. What takes the rehearsal's counter off takes the role too: it is made once more for the turns after.
- **The MCP host's client document**, at an https address the core takes, which refuses one that is private or reserved
  (`cimd_address_refused`). Where there is none, its name is given an address that nobody uses and no rule reserves, such as 192.0.1.1,
  which the host turns to the pod that serves it: `iptables -t nat -I PREROUTING -d 192.0.1.1 -p tcp --dport 443 -j DNAT --to-destination
  <the pod's address>:443`, made again whenever that pod is.
- **A stand-in for the model provider**, an https server that answers `/v1/chat/completions` and `/v1/embeddings` in the forms the product
  asks for: the check calls no real one. `tools/product/testing/modelAnswers.ts` holds such answers for the documents and the searches, and
  `tools/release/installation/testing/world.ts` for the chat (`answering`). Texts that differ only in the digits of their tags must have one
  vector: a question's masking draws the tag of an amount anew each time, and with a vector of its own for each one search answers otherwise
  twice. And told to, it waits some 20 s before each answer about a document, so that one is still under way when the core is stopped.
- **Three places of the source**: the guide's own, `$SOURCE`, which section 6 moves from one release to the other; and a clone of each of
  the two releases with its packages (`npm ci`), whose clients are called. Until the new release has its tag, its commit stands for it.

**The program.** `./tools/installation` fills an installation by its public doors, keeps what every reading of it answers, and asks them all
again later. It calls the clients of the clone `GENESYSBRAIN_INSTALLATION_CLIENTS` names, this tree's unless given, and says on its first
line whose they are: read it, since nothing else tells one release's clients from the other's. It keeps what it wrote in a folder of its
own, `GENESYSBRAIN_INSTALLATION_KEPT`; its other settings are the rehearsal's, but for the counter's, the caps', Python's and the report's.
What is wrong is a line, with its operation and its place, and an exit status of 1: a command that writes then keeps nothing, and the state
before it stands, so that the next one says it again. Alone, it lists its commands. **The query** that `./tools/installation tables` writes
is run by `psql` in the database, `psql -U postgres -d genesysbrain -v ON_ERROR_STOP=1 -At`: a line a table, with its rows and their digest,
all read at one instant, and what is under way.

**In order.** The guide's commands are typed as they stand, each timed and logged: one that has to be typed otherwise, or added, is a fault
of the page or of an image, corrected before the release. The guide is the last release's for the first turn, the tree's for all the others.

| Turn | What is done | What must hold |
| --- | --- | --- |
| 1. The last release | `git show $LAST:deploy/README.md`: sections 1 to 5, 9 with copies to a folder, 11 | Every pod ready; and once the folder is copied and the first whole copy is there, ten minutes after the start, the watch's `main.ts once`: each check within its bound |
| 2. Filled | `write` by the last release's clients, `read` by both; the query | No difference; no table `EMPTY`, and nothing `under way` |
| 3. The upgrade | The tree's section 6. The stand-in told to wait; `ask` by the last release's clients and, on the same line, the stop of the core; the query before the first apply and after it; the stand-in let go before the second | A job and a deletion `under way` at the stop; the query's two answers alike, line for line; every pod on the new images |
| 4. Read | `read` and `add` by both releases' clients; the query; the folder copied (section 9), then `main.ts once`; `restore plan --to` an instant before the upgrade, and `latest` (section 10) | `ended, once`; no difference, and nothing `moved`; nothing `under way`; each check within its bound; each plan names the version of its day |
| 5. The rehearsal | Section 8, on the stand-in, but for the audits' role, which is there; then that role made again | Every step passed, and nothing left |
| 6. Back, the data as it stays | Section 6, "Going back"; `read` by both releases' clients; the upgrade again | No difference, what was written after the upgrade read too: only then may `Way back:` name this release |
| 7. Back, from the copy | `take`, then "Going back" by the block that puts the database back, from the copy of turn 3; `read --state <n> --restored`, the number `ask` gave its state; `take`; the upgrade again | No difference from the day of the copy -- where nothing was put back, what the first `take` took away is a difference --, the follower's cursor refused once; at each `take`, nothing `still holds` what was taken away, and nothing else `moved` |

A release with a step of the schema has one turn more in the third: its core's API applied without its worker, `kubectl apply -k
<installation> -l 'app.kubernetes.io/name notin (core-worker)'`, and the query again: the step runs as the core's pods start, and the worker
would change rows besides. A table it changes has another digest, and must have the rows the step says.

**What it does not see**: an erasure stopped between two of its steps, and a document half sent. What no reading shows is seen by the query
alone, and only while the two releases have one schema: the tables `UNSEEN` names, in `tools/release/installation/tables.ts`, and, of any
other, the rows and the members that no answer holds, such as the audit's line of a member added. What a later writing moves in an answer
that ranks or counts what is there is not compared (`moved`, in `tools/release/installation/readings.ts`), nor, after a `take`, what is left
of an answer that held something taken away: both are held only to be answered, or refused, as they must be. And the program writes the
forms that a customer's installation holds most, not each one there is: `tools/release/installation/write.ts` says which.

**How long it takes**, once what it needs is there: an afternoon, most of it waits, all within 23 hours of `write`, past which its states are
read no more. On one host, of one NVIDIA L4 and eight processors: the six images eleven minutes the first
time and one afterwards, and seven to load them; the first start two; `write` twelve, seven of them the wait of an account's erasure; each
upgrade or way back four to six; the rehearsal thirteen, and four each to put its counter on and to take it off.

**A red** is never run again in the hope that it passes. A difference is what the release changed: either the changelog tells it, and
whoever reviews it reads the line, or it is a fault, and the release waits. A table whose digest moved while the core was stopped means that
something else writes. A command of the guide that fails is a fault of the page or of what it starts: it is corrected in the tree, and the
turn is made again from its start. Where turn 6 alone is red the release may still go, its notes saying `Way back: a copy alone`. At the end
the installation goes with its secrets; the cluster, the image builder and the images' layers may stay for the next check.
