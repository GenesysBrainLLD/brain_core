# Founding choices and the security model

This page covers, for whoever evaluates GenesysBrain as infrastructure, the choices it is built on and what each protects: why the
masker is a service apart from the core, how a value comes back in clear, how deletion is built, and how access is decided. Each
choice is described in full on its own page; this one says why.

## The masker is a service apart

The core keeps the memory, and it keeps it masked: it stores, indexes and searches text whose names and personal values stand as tags,
and the values themselves are sealed in dictionaries only the masker opens.
The masker reads the clear text and holds the keys, and it is apart so that neither can be reached through the core: it owns no table
and has no role in the database, and the core holds no key of the masker's, only wraps of them it cannot open.
No module of the core imports the masker's, which a gate of the repository checks at every change.
So a reader of the core's database or its backups finds masked text and sealed values, not the names and values themselves, but for
those the project's profile leaves in clear, those the masker did not recognise ([Limits](limits.md)), the names given to projects,
Spaces, apps and keys and a Space's description, which no masking reads, and the subjects by which the identity provider names the
product's users. A reader of the core's processes finds, besides, what the core reads in clear before the masker masks it: an
administrator's declaration of a type -- its names, its descriptions, its defaults --, and what the ingest's model writes (below).

A client that seals encrypts its request to the masker's key, and the core passes it on unopened.
A reply asked in clear is rendered by the masker and encrypted for the client's own key, so that the core, which relays it, cannot read
it either.
The models the answers use are called by the masker, on the masked prompt the core composed, and what they write is masked before the
core reads it.
The ingest's stages call their model from the core instead: the model reads masked text, and the core holds what it writes until the
masker masks it, storing nothing of it before ([Limits](limits.md)).
Each Space's values are sealed under a key of that Space.

A core running an attacker's code opens no sealed envelope, but it can learn more than its stores hold through the masker:
- For any text the core hands over -- a write the core seals itself, a model's text, a text it asks an erasure to rewrite --, the masker
  answers the text masked and the entries of the phrases it shows in clear, so the core can test which words a text leaves in clear, and
  which tag hides a word it knows. A question's masking takes from the core, as given, what the project's stores show and hold, and which
  kind of name each tag of a name stands for. So a core that keeps an erased text's entries can make a question leave in clear a phrase its
  stores once showed; and one that leaves out an entry, a tag's id or a name's kind can have one question answered in two ways, by a word and
  by the tag that hides it, or by two tags of one word, and learn that the two are one. And the core can present an honest sealed envelope
  again while the envelope is still valid.
- Before it masks a model's text against its sources, the masker checks that the core did not change them (`source_unauthentic`): every
  phrase of one to three words and every longer word of a source text must carry an entry the masker made for it, and a typed record must
  carry its own digest. The entries do not cover word order beyond a phrase, repetitions, case, white space, tags or ids, so a core that
  changes a source's tag or id is not detected.
- The core makes each call to the masker and can time it. The masker's time on a call moves a little with the values it opens, an
  amount's text read by its length; and a slice of the identity step answers how long its judge took, and ends with what it judged when
  its budget runs out, both following how many pairs of names it reads and how long the names are.
- Each row of the identity step's archives is sealed padded to the least power of two that holds it, 64 bytes at least, and past 64 KiB
  to a multiple of 64 KiB: its length tells the core the class of its content's size, never which name, pairs or score it holds. That
  class bounds neither how many words a name has nor how many pairs a page's proposal named within a factor of two -- a proposal of two
  pairs and one of six can take one length --, and the canonical kept of a name no Space holds any more is sealed at one length whatever
  the name.

## The clear is asked for, never assumed

A reply is masked unless its request asks for the clear, and a value leaves in clear only where every level that decides its family
allows it, so that no reader sees a value in clear by default alone, and each request served in clear writes a line of the project's
audit. A model is shown a name in clear only where its request marks that name and the project releases that family of names to models,
which it does not until an administrator says so; what that model writes reaches its asker sealed, never read by the core.
A release lets the core learn four things of it, never a value: whether it answered; where it answers, which documents of the agent's
first list its answer rests on or names, 40 at the most, and which versions of the catalog it rests on; at a chat's turn offered the
remember tool, whether the turn asks to keep or forget something; and how long it took. An instruction carried by a page, a question or
an agent's write may steer these by the marked name ([Limits](limits.md#the-release)).
[Masking and the clear](masking.md) says the levels, how each starts, and the rest of the rule.

## Deletion is built in

A document's deletion takes, in one transaction, its text and everything built of it: passages, tables, brief, records, their words and
vectors. Its rows are gone for every reader at the commit; their dead versions and their index entries are cleared by the upkeep that
commit asks for, and the identities its rows alone named, sealed in the project's registry, by the worker's batch, due a day after the
deletion that opened it ([Deletion](deletion.md)).
What stays in the product holds no text of it but what an administrator declared: its feed item, a tombstone kept 30 days; the rows of its
finished jobs, kept a day; the memory id its writer gave it; a version of a type created for it that another record still names, its
descriptions and defaults taken out, while every other version created for it goes; and a version an administrator declared under that
type's id, as declared, the texts it repeats of that type's among them. What was derived from it is retired with it, the answers that rested
on it or on a version of its type it took among them, each with every later answer of its thread.
A deletion fences its source, so that a write admitted before it cannot bring it back.
An installation's copies, optional, hold what a deletion or an erasure took for their days and as far past them as [the installation's
guide](../../deploy/README.md) says (section 9), and a restore of the whole installation from them to a point before it brings it back
unless its operator asks it again (section 10; [Deletion](deletion.md)). So does the copy made before an upgrade, which is not sealed: it
holds what was there until its operator removes it (section 6).
The text of a passage, a record or a message, and a document's brief, holds every identity tag it names in that row's own list of tags,
which the database's own constraints check, so that an erasure finds by a person's tags every such row that names them by a tag. A
table's lines, which keep no list, are found by their passage's, and a typed write's records still in flight on their document's row by
reading every such document. A name left in clear is found by the keys the masker gave it
where it read it; a form no masking read carries no handle, and stays ([Limits](limits.md)).
[Deletion](deletion.md) says what each deletion takes.

## Access is read from the product's own tables

The identity provider proves who a person is; what they may do is read at each request from the product's tables: ownership, grants,
memberships, the state of the project and of the Space.
A session and a key are each bound to a client's key and proved on every request, but for the edge's credential, which is unbound and
lives 15 minutes at the most, never past the session it was minted from -- for an MCP host, its sign-in's family --; each is stored as a
hash of its secret, never as the secret.
A session lives an hour from its sign-in, an administrator's 15 minutes: use never extends either, and no setting changes them.
The CLI keeps both in the system's keychain, each with its key, to its end: whoever can read a person's keychain, as a coding agent that
runs as them can, acts as that person, and, for the 15 minutes after a `gb --admin` signed in, as the administrator. `gb --admin --no-keep`,
and each `gb --admin` under a profile made with `--no-keep`, holds the administrator's in its process's memory alone and closes it with the
command, and `gb auth logout` ends both ([The CLI](cli.md#signing-in-and-the-administrators-session)).
The identity provider's sign-in token mints a session each time it is presented, until it expires, each bound to the client's key its
sign-in named; signing out everywhere ends the product's sessions even where the provider cannot be asked to end its own, and its answer
says so ([Limits](limits.md)).
A person who fears someone holds their session or key signs in again with `gb auth login --close-compromise`: the exchange asks the
identity provider to end their sessions there, revokes every session and API key they hold, closes every MCP host's sign-in of theirs,
and lets no sign-in begun before it mint anything. Its answer's `closure` says whether the provider ended them: where it is
`provider_not_ended`, a token the provider issued earlier can still mint a session until it expires, and the person runs the command
again ([The CLI](cli.md#signing-in-and-the-administrators-session)).
The installation's operator may bar a person, for their exit or for a compromised account, with
`./tools/bar-subject <subject> --operator <name>`, a command outside `gb`. A bar at once revokes every session of theirs and every API key
they hold, in every project, and closes their MCP hosts' sign-ins; from then on, no sign-in mints them a session, whatever the identity
provider says. No command lifts a bar. A write admitted before the bar is still written ([Limits](limits.md#access)).
Any caller whose credential holds can learn whether an id names a project. A request naming a project that does not exist is answered
`404 project_not_found` before anything checks whether the caller may act there; once the project exists, a caller who may not act there
gets `403 not_a_member`. For a key, this holds once the operation asked is one of its own. A project's id is `prj_` and 24 hexadecimal
characters of 12 random bytes: hard to guess, but not a secret. Whether a Space exists is told only to callers who may act in it: anyone
else naming a Space is answered `403 not_a_member`, whether the Space exists or not. Reads and writes answer alike.
The rule that decides which rows a reader reads is written once and applied twice, by the kernel and in the SQL of every read, each row a
read returns checked again against it.
[Projects, Spaces and keys](spaces-and-keys.md) says the rule.
