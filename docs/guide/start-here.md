# Start here

This page covers the fewest steps from an empty machine to a first answer: an installation, either way; the CLI signed in; a project and a
Space; a document written, searched, and asked about in a chat. Each step links to the page that says it whole. What the product is and
how it works is [What it is and how it works](how-it-works.md). The product's site is [www.genesysbrain.com](https://www.genesysbrain.com).

## 1. An installation

Two ways, each its own guide:
- **A Mac**, for personal use and evaluation, without containers: [A local installation on a Mac](install-mac.md), its sections 1 to 9.
  Its start prints the line of the CLI's profile for it, and its person signs in at the identity provider's double. An installation made
  this way stops 90 days after its first start, unless its certificates have been renewed by then: each start says the day, and the
  command that renews them, before that day or after it, for 90 days from when it is run ([Its certificates last 90
  days](install-mac.md#its-certificates-last-90-days)).
- **A server**, Linux with an NVIDIA GPU, with containers, for organisations: [`deploy/README.md`](../../deploy/README.md), which also
  says how its state is copied off the machine, restored and watched (sections 9 to 11). Whoever runs it gives each user what a profile
  names: the core's origin, the masker's environment, the people's issuer and the CLI's client at it, and the anchor, the file the clients
  verify the masker's certificates with.

## 2. The CLI, signed in

The CLI is `gb`, the repository's `apps/cli/bin/gb`, run by the repository's Node. A profile names the installation; the sign-in opens the
browser at the identity provider, and keeps the session, an hour, in the system's keychain ([The CLI](cli.md)). With a server's
installation, the user's machine needs Git, Node 24 and its npm, a browser, and a keychain or a file in its place; it takes a clone of
the repository at the server's release, checked out by its tag, with its packages (`npm ci`), and `apps/cli/bin` on the `PATH`, then `gb
profile add` with the values its operator gives and `gb auth login` ([profiles](cli.md#profiles), [signing
in](cli.md#signing-in-and-the-administrators-session)). On a Mac installation the environment of its section 6 puts `gb` on the `PATH`,
and its section 9 adds the profile and signs in; in a new terminal:

```sh
. "$HOME/genesysbrain/env.sh"
gb auth status
```

`gb auth status` answers who calls and what it may do: a session's subject, its use and its end.

## 3. A project and a Space

Creating either is the administration's: `gb --admin` signs in again, for an administrator's session, which stays in the system's keychain
for its 15 minutes, so that the commands after the first open no browser. **A coding agent that runs as you can use that session too, for
those minutes, and nothing opens**: give it a user of its own and an app's key, or keep no session, with `gb --admin --no-keep` or a profile
made with `--no-keep` ([The CLI](cli.md#signing-in-and-the-administrators-session)). Each command prints JSON; the next takes the ids it
printed. In a folder of yours, `gb init` writes the manifest, `genesysbrain.json`, from which every later command in that folder takes the
project and the Space its operation requires and its line names none of; a deletion names what it deletes itself, and a line that takes
something away from a Space, or gives or takes a person's access to it, names the Space too where the manifest names several ([The working
folder's manifest](cli.md#the-working-folders-manifest)):

```sh
mkdir -p "$HOME/first" && cd "$HOME/first"
gb --admin projects create first
gb --admin spaces create notes --project <projectId>
gb init --project <projectId> --space <spaceId>
```

A project's name and a Space's have three characters at the least. The project is yours: you own it and administer it, and so read and write
every Space of it ([Projects, Spaces and keys](spaces-and-keys.md)). An agent calls with a key of an app instead: [Everyday
tasks](tasks.md).

## 4. A document

A write is sealed for the masker, which masks it before the core reads it, and is answered at once with its job; `--wait` follows the job
to its end. Once it has succeeded the document's passages are searched; its brief and its records follow, each in a stage of its own ([The
memory](memory.md)), and `--wait-all`, in the place of `--wait`, waits for them too:

```sh
gb memories ingest --content 'Zorabel Nuvvik signed the lease of the Harbour Road depot for Ostrava Freight.' --wait
```

It prints the job at its end: its `state`, `succeeded`, and the `documentId` and the `version` it wrote.

## 5. A search, and its answer

A search reads the manifest's Spaces; `--want answer` asks for an answer written from the rows it finds. The question is read from the
file `--file` names, `-` for the standard input:

```sh
echo 'Who signed the depot lease?' | gb search --file - --want answer
```

Its reply holds the rows (`data`), each a passage with its document, its score and how it was written, and the `answer`: its `text`, where
it comes from (`from`: `memory`, `knowledge` or `unknown`), whether the memory `stated` it, and the rows it `restsOn`. Both are masked: each
name and personal value the masker finds stands as a tag of its kind -- a person's `[PERSON_` and 16 hexadecimal digits `]`, an
organization's `[ORGANIZATION_…]`, a place's `[LOCATION_…]`, an amount's a counted `[AMOUNT_…_1]` --, in the categories the project's
masking profile masks, eight of which no profile lets out. A value the masker does not find, or of a category the profile switches off,
stays as it was written ([Masking and the clear](masking.md), [Limits](limits.md)). Asked with `--consent clear`, a reply the masker renders
keeps its tags and gives in `values` -- and for a row's brief and what stands beside it, in `briefValues`, `nowValues` and `besideValues` --
each tag beside its value, where every level of the clear lets its family out, or beside why it stays a tag: `not_output`, a level keeps
its family masked, or, of a name, that of the kind of name that the project holds it under, which this row may write as another;
`not_held`, no writing that the tag is rendered by holds the value, or the row leaves its reader's reach before the answer is rendered, or
a key reads what others wrote and its issuer did not give its read cone the clear, which `gb auth status` tells it by
`"readClear": "forbidden"`, whether or not a value is there ([Masking and the clear](masking.md#who-may-see-what-in-clear)); `too_long`,
the value past its family's cap, in bytes of UTF-8 64 for a person's, a place's, an amount's or a date of birth, 128 for an organization's,
a phone's, an identifier's or an address, 256 for an e-mail or a domain (`packages/seal/src/familyCaps.ts`); `undefined`, a computed value
with no definition.

## 6. A question in a chat

A conversation is its author's alone; each turn searches its Space and may remember what its speaker said ([The chat](chat.md)):

```sh
gb chat new
echo 'Who signed the depot lease?' | gb chat send --conversation-id <conversationId> --file - --want answer
```

`gb chat new` prints the `conversationId`. The turn's reply holds its rows, its `answer`, as a search's does, and `memory`: whether the
model was offered to remember, and what it remembered.

## Where to go next

- [The CLI](cli.md), every command group; [The two SDKs](sdks.md), the same operations from TypeScript and Python; [The MCP](mcp.md), for
  an agent's host.
- [What an operation promises](promises.md): the stability levels, the refusals and what to do with each, the pages of a list, and a
  request sent twice.
- [Everyday tasks](tasks.md): keys for agents, the types they share, the masking profile, deletions, an erasure, a key rotated.
