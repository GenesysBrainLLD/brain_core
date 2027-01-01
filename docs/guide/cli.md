# The CLI

This page covers `gb`, the command line of GenesysBrain: installing it, its profiles, signing in and the administrator's session, the
credentials it calls with, the working folder's manifest, what it prints and how it fails, and each group of its commands with what it does.
Every command but five is an operation of the API ([What an operation promises](promises.md)). `gb --help` lists them all by their groups, a
line each; `gb <command> --help` says of one the line it takes, what it does, each flag with what it is for and whether it is required, and
an example. A program that calls `gb` reads [Calling the CLI from a program](cli-from-a-program.md).

## Installing it

The CLI is a module of the repository run by the repository's Node 24: in a clone whose packages are installed (`npm ci`), the file
`apps/cli/bin/gb` runs it, by the Node that `GENESYSBRAIN_NODE_BIN` names, else the `node` on the `PATH` (`tools/node`). It needs no
build:

```sh
export PATH="$GB/genesysbrain/apps/cli/bin:$PATH"
gb --version
```

On a Mac installation its environment does so already ([A local installation on a Mac](install-mac.md), section 6).

## Profiles

A profile names an installation, and is added by its user's own command, never from a folder. It holds the core's canonical origin
(`--endpoint`), the masker's environment (`--environment`, `prod`, `staging` or `dev`), the people's identity provider (`--issuer`) and the
CLI's client there (`--client-id`), and the anchor its masker's certificates are verified with (`--anchor`, a file). Optional: `--keychain
<file>`, a keychain of its own on macOS instead of the login keychain; `--connect <origin>`, a loopback address the requests go to while
they are signed for the endpoint, as on a Mac installation; `--no-keep`, under which no `gb --admin` keeps the administrator's session,
[below](#signing-in-and-the-administrators-session); `--default`. One of the same name is written over with `--force` alone.

```sh
gb profile add <name> --endpoint <origin> --environment <prod|staging|dev> --issuer <url> --client-id <id> --anchor <file>
```

The profiles live in `$XDG_CONFIG_HOME/genesysbrain/config.json` (`~/.config` where it is not set), the CLI's state -- the anchor's, the
certificates it verified, the plans of the documents it sends -- in `$XDG_STATE_HOME/genesysbrain` (`~/.local/state`). A command runs
under the profile `--profile` or `GB_PROFILE` names, else the working folder's manifest's, else the default: the first one added, or the
last one added with `--default`.

The CLI trusts the anchor file its profile names as it stands: whoever can write the user's configuration, or that file, chooses the roots
the CLI seals under, so keep both writable by the user alone. The anchor's state, `anchor-<profile>.json` in the state folder, gains a line
each time a run raises a floor or revokes a root and is never written whole: it grows with the masker's rotations, read as the merge of its
lines.

## Signing in, and the administrator's session

`gb auth login` signs you in at the identity provider, in the system's browser (`$BROWSER` where it is set; `--no-browser` prints the
address instead), and keeps a session of the data plane, an hour long, in the system's keychain: macOS's, or Linux's Secret Service, through
libsecret's `secret-tool`. `gb auth status` says who calls and what they may do, `gb auth logout` ends the session.

What administers -- projects, Spaces, members, administrators, apps, keys, the policy, types, grants, identities, erasures, deletions --
takes a session of its own, the administrator's, which `gb --admin` alone opens: before a command, or by itself, a shell of them, one a
line. Without it such a command is refused before any request, `admin_session_required`; but a list or a get runs on either session, and
`spaces list` and `types list` on the data plane's alone.

```sh
gb auth login
gb --admin projects list
```

You sign in once: the administrator's session stays in the keychain for the 15 minutes the core gives it, which nothing extends, and each
`gb --admin` of those minutes takes it up with no browser; `gb auth status` says until when. **For those minutes whoever runs as you, a
coding agent in your terminal among them, can act as the administrator, and nothing opens.** Give an agent a user of its own and an app's
key; or keep no session, with `gb --admin --no-keep` on a line, or `gb profile add … --no-keep` for each `gb --admin` under a profile (one
that is there already takes its whole line again, and `--force`). Each then signs in, and its session, its key in the process's memory
alone, ends with it.

**What can go wrong after:**

- **The session has ended**, by its time or elsewhere: the next `gb --admin` signs in again, once, and says so. `gb --admin auth logout`
  ends it before its time, `gb auth logout` with the data plane's; where one could not be ended, the command says what may be left and what
  to run, and exits other than 0; beside a keychain that says nothing of what it keeps, the logout of a file's session says so and exits 0.
- **The keychain is locked, or there is none.** Each run of its tool has 5 seconds, two where the local MCP server's list of tools reads a
  key: unlock it before the command. `gb --admin` then does as with `--no-keep`, and says why. Any other command that would keep a secret is
  refused, `keychain_unavailable`: give it `--out <path>`, a new file at 0600 for `GB_CREDENTIALS` to name, in a folder that no other user
  can write, nor any above it, and outside a working tree unless `--allow-working-tree` is given. A secret made and not stored is
  `credential_not_stored`, and [the refusal says how to recover it](cli-from-a-program.md#a-refusal).
- **Somebody may hold your session or a key of yours.** `gb auth login --close-compromise` ends your sessions, at the provider too, and your
  MCP hosts' sign-ins, revokes each API key you hold, in every project, and lets no sign-in begun before it mint anything. Where its
  answer's `closure` is `provider_not_ended`, a token the provider gave before may still mint a session until it expires: run it again, and
  where it always says so, whoever runs the installation looks at [what the core asks of the
  provider](../../deploy/README.md#1-what-the-installation-needs). **An app whose key you held is left without one**: in its folder each
  command that takes the key is `unauthorized`, until you run there `gb --admin keys create --app <appId> --spaces <spaceId> --operations
  <operation>,...`, which puts another in its place, or in a file, with `--out`.

**A profile for each account.** Each `gb --admin` acts as whoever signed in for the session its profile keeps. If you administer from an
account of its own, give it a profile of its own, `gb --profile <name> --admin`: under one profile, a `gb auth login` of either account ends
the administrator's session of the other. One with `--out`, into a file, ends none: `gb --admin` goes on as the other account, and says so
where `GB_CREDENTIALS` names that file. A command, or a shell, acts as one person to its end: where the session kept has become another
person's, it asks the core nothing with it, and a new one acts as them. Signed in with the wrong account, or refused `not_a_member`, run `gb
--admin auth logout`: the next `gb --admin` signs in.

`gb auth logout`, and `gb auth rotate-key`, which binds the session to a new key, act on the one the keychain keeps, or on that of the file
`GB_CREDENTIALS` names: a rotation writes it in the new file of `--out`, the old one yours to delete. `gb auth edge-token` mints a
credential for the REST edge, 15 minutes at most, kept as an item of its own, `<profile>/edge-token`, or in `--out`'s file, one line for
`curl -H @<path>`. `gb --admin` refuses the last two.

## Which credential a command calls with

Under `gb --admin` an operation of the administration takes the administrator's session. Otherwise an operation an API key may call takes
`GB_API_KEY` and `GB_CLIENT_KEY` from the environment, which go together: one of them set and empty, as a CI leaves a secret it was not
given, is refused by its name, by every command that asks the core for anything, and never leaves the command to the next credential. Where
they are not set and `GB_CREDENTIALS` names a file, that file alone is read: its key where it holds one, else, where the operation also
takes a session, its session; nothing else is tried. Set and empty, it names no file: the command goes on with what comes next, and says on
the standard error with which. Only where no file is named does the CLI take the key the keychain holds for the manifest's project and app,
then, where the operation also takes a session, the profile's session in the keychain. So a command given a session's file, or run with no
file named where neither the environment nor the manifest's app gives a key, calls as the person who signed in, with their whole reach, and
a file named that holds neither is refused, `credential_missing`: give an agent a key's file, and check with `gb auth status`, in the
agent's environment, that it calls as that key. A key never administers: it issues no key, app or policy -- the CLI calls such an operation
with a session alone, and the SDKs refuse a key there, `key_not_accepted`. A credentials file is the one `--out` writes, lines `NAME=value`,
at 0600 and the user's alone.

## The working folder's manifest

`gb init --project <projectId> [--app <appId>] [--space <spaceId>]...` writes `genesysbrain.json` in the folder: the project, the app, up to
50 Spaces and the profile, no secret. Every command run in that folder takes from it what its operation requires and its line names none of:
the project (`--project`), the Space (`--space`, its first), the app (`--app`) and the Spaces (`--spaces`); `gb mcp serve` takes them for
every input its tool's operation takes, required or not. A write whose line names no Space goes to the first, and where the manifest names
several `gb memories ingest`, `gb chat new` and `gb chat send` say so on the standard error, by its id, as the local MCP server's ingest
does in its result.

Two things the manifest never chooses for a line. What a deletion deletes is what its own line names -- `gb --admin projects delete
--project-id <projectId>`, `gb --admin spaces delete --space-id <spaceId>` --, and one that names nothing is refused, `usage`. And a line
that takes something away from a Space, or gives or takes a person's access to it, names that Space, `--space <spaceId>`, unless the
manifest names one alone: it is refused before any request where the manifest names several, `usage`, or none, `invalid_request`. Such are
the deletion of a document (`gb --admin documents delete`) and of a conversation or a turn of it (`gb chat delete`), the forgetting of the
facts a turn proposed to forget (`gb chat forget`), and a member added or removed (`gb --admin members add`, `gb --admin members remove`).
The project may always be the manifest's.

A project, a Space, an app, a key and a job are each named by either of two flags, as a Space by `--space` or `--space-id`. A line that
gives the two of them two values is refused before any request, `usage`.

A manifest may hold a member this CLI does not know, as a later release's `gb init` may write one in a folder that people share. The CLI
goes on by the others, and says that member on the standard error by its place, never as written, and what to do: bring the CLI to the
release that wrote it, or take that member out of the file. It says so once each time it reads the manifest: a command run alone as it
runs; a shell, `gb shell` or `gb --admin` with no command, and a local MCP server, `gb mcp serve`, as they start. A project or a Space of
another form is refused, `manifest_invalid`, and an `endpoint` that is not the profile's, `manifest_endpoint_foreign`.

## What it prints

JSON by default, on the standard output, a program's; the diagnostics go to the standard error. A command whose answer is empty -- a
deletion, a revocation, a logout, a session's new key -- prints nothing there, and says what it did on the standard error, by ids alone:
`gb: the document <documentId> of the Space <spaceId> is deleted`. Help alone prints for a person where a terminal reads it, within its
width, the whole list page by page with `gb --help --format text | less`; piped, or with `--format json`, it is JSON, with the refusals each
command may answer and the schema of each argument. `--format text` prints for a person, help among the rest, `--format ndjson` a line a
JSON value: a job followed with `--wait` or `--wait-all` prints each state it is seen in, and `--all` -- on a command whose operation
answers a page -- each item of every page. A page of a list in NDJSON -- `gb keys list`, `apps list`, `administrators list`, `members list`,
`projects list`, `requests list`, `erasures list`, `closing-grants list` or `types list` -- prints its items, one a line, and not its
`nextCursor`, which the standard error says as the flag that asks for the next page, `--cursor <nextCursor>`: a program reads those lists
whole with `--all`. `gb identities list` and `gb chat history` print the page's other members, its cursor among them, on a last line. An
answer that carries a secret, a key's or a session's, prints its metadata and where the secret went, never the secret.

A CLI of 1.0.1 or later takes what a later release's core adds to an answer, as [the SDKs](sdks.md#what-a-later-release-may-answer) do,
and in JSON prints it as it came. In NDJSON the lists above that leave out their `nextCursor`, and `gb spaces list`, print each item as it
came and nothing that stands beside the items, as `--all` does in every format. In text a line in the CLI's own words, such as an
identity's of `gb identities list`, says what this CLI knows.

The four commands whose answer carries a secret -- `gb auth login`, `gb auth edge-token`, `gb keys create` and `gb keys adopt` -- print the
members this CLI knows and no other, since what it does not know may be a secret: the standard error says how many it left out, never a
name nor a value, and to bring the CLI to the release the installation runs, the `version` that `gb describe` prints under `info`. A CLI
of 1.0.0 refuses such an answer, the credential already made. `gb --version` prints the CLI's own release; each of its requests says it
too, `gb/1.0.3`, in the standard `User-Agent`, and nothing of the system or the person.

A reply the masker renders -- a search, a turn, a thread, a tool -- is masked unless the command asks the clear: `--consent clear`, or
`--clear` on `gb chat history`. In a person's shell (`gb --format text shell`, or `gb --admin`'s) whose text a terminal reads, a line that
names no consent asks the clear, and `--consent masked` keeps it masked.

Its standard error a terminal, the help a person reads and a shell in text (`--format text`) open with a banner chosen by the terminal's
width, each block and box character counted as one column: a terminal set to draw East Asian ambiguous characters wide, the default of some
CJK locales, draws it wider and wraps it.

## How it fails

A refusal prints the problem on the standard output -- its `code`, its `action`, whether it is `retryable`, and its `nextStep` -- and on
the standard error a line `gb: <code>: <detail>`, each issue of a request it refused by where it stands, the id to report the request by,
and `gb: next step:`. The exit status says what to do:

| Exit | When |
|---|---|
| 0 | Done. |
| 1 | Any other failure. |
| 2 | The request is to be fixed (`fix_request`), or the line is not one the CLI reads (`usage`). |
| 3 | The credential, its proof or its session's use: sign in again, or use the session the command takes. |
| 4 | An administrator, or whoever runs the installation, is to act (`ask_admin`). |
| 5 | Not found (404). |
| 6 | A conflict a retry does not answer: a new Idempotency-Key, sealing again, or the certificates read again. |
| 7 | To be asked again later (`retry`): what was left after the CLI's own retries. |

Each class's codes are in [Calling the CLI from a program](cli-from-a-program.md#the-exit-statuses).

The CLI calls through the TypeScript SDK's client, which sends a request again as [The two SDKs](sdks.md#what-a-call-does) say, up to
three times; `--no-retry` turns those three off, and leaves the one more send that follows a refusal of the client's clock or of the
masker's certificates. [What an operation promises](promises.md) says what each refusal means.

## Its commands

Each group's commands and what they do. `gb --help` marks with a star the commands that `gb --admin` alone runs, and `gb --help --format
json` gives each command's session as its operation declares it -- `admin`, under `gb --admin` alone; `data`, the data plane's session, or a
key where its operation takes one; `any`, either session; none, for a command that takes no session -- `auth login`, `describe` and `masker
certificates`, which need no credential, and the two of `end-users`, which an app's key alone calls. `auth logout` and `auth rotate-key` act
on the session [Signing in](#signing-in-and-the-administrators-session) names, whatever their label.

| Group | Commands | What they do |
|---|---|---|
| `auth` | `login`, `logout`, `status`, `rotate-key`, `edge-token` | The session, as above. |
| `projects` | `create`, `list`, `update`, `delete` | A project, its owner the person who creates it; `update` sets its records' switch and its masking profile; `delete` is its owner's alone. |
| `spaces` | `create`, `list`, `delete` | A project's Spaces; `list` (data) names those the caller may read, the very set a search admits. |
| `members` | `add`, `list`, `remove` | The people of a Space, by their subject. |
| `administrators` | `add`, `list`, `remove` | The project's administration, its owner first. |
| `apps` | `create`, `get`, `list`, `update`, `delete` | An app, an agent of the project or an MCP host's client; `update` takes the app's revision in `--if-match`. |
| `keys` | `create`, `get`, `list`, `revoke`, `revoke --held-by`, `adopt` | An app's API keys: `create` binds the key to a client key it makes and stores the secret in the keychain, or in the file `--out` names; with `--replaces` it rotates a key, its holder alone. |
| `memories` | `ingest` | A write, sealed: a memory (`--content`, or `--file`), a document's pages (`--document`, a JSON object whose `pages` are their texts; with `--whole` they are one version, as [Everyday tasks](tasks.md#a-document-written-and-deleted) says), or records of a declared type (`--type`, `--records`); `--wait` follows its job to its end, `--wait-all` its version to its brief and its records. |
| `jobs` | `get` | A job's state, and, with `--fields state,outcome,laterStages`, how far its version's brief and records have come; `--wait` follows it to its end, `--wait-all` to the last stage's. |
| `documents` | `delete` | A document of a Space and every row built of it, as [Deletion](deletion.md) says. |
| `search` | `search` | The passages nearest a question in the Spaces named (1 to 50), and an answer where `--want` asks one. |
| `chat` | `new`, `send`, `history`, `history --clear`, `forget`, `delete`, `delete --message` | A conversation: its turns, its thread read again, the memories its answers proposed forgotten, its deletion or a turn's. |
| `tools` | `records`, `unit-history`, `entity`, `read`, `record-search`, `private` | The agent's tools as operations: the records of a type, a unit's history, an identity's places, a page of a document, the records nearest a question, a computation on the masked values. |
| `types` | `declare`, `list`, `state` | The project's catalog: an administrator declares a type or its next version and closes or opens a version; `list` (data) reads it. |
| `closing-grants` | `create`, `list`, `delete` | Grants by which writers close each other's statements, of one type or in one Space. |
| `changes` | `changes` | The feed: what changed in the reader's Spaces since its cursor. |
| `policy` | `get`, `set` | The project's policy of the clear: a family's exit, and a name's release to a model. |
| `identities` | `list`, `link`, `veto`, `unmerge`, `remove-unmerge` | The project's identities and their classes, for an administrator. |
| `erasures` | `propose`, `confirm`, `list`, `get`, `recipients` | A person's erasure, proposed from an identity and confirmed by an administrator; `list` gives the project's, each by its id, its state and its instants, with `--state confirmed,erasing` those not finished. |
| `requests` | `erasure`, `veto`, `get`, `list`, `close` | A person's requests to the administrators, and their closing. |
| `end-users` | `create`, `delete` | The end users of a key's app. |
| `masker` | `certificates` | The masker's certificates, which the CLI verifies with the profile's anchor before it seals. |
| `describe` | `describe` | The surface's description; `gb describe <command>` one command. |

And the five of its own: `gb --admin`, above; `gb shell`, a person's shell of the data plane, one command a line; `gb init`, the manifest;
`gb profile add`, a profile; `gb mcp serve`, the local MCP server ([The MCP](mcp.md)).

A write's text, a question, a turn and a tool's call are read from the file `--file` names, `-` for the standard input; a memory's text may
also be given by `--content`. What a command line holds, another user of the machine may read in its process list, and a shell's history
keeps: a name marked with `--clear` on a `gb search` or `gb chat send` line stands there, where the SDKs and the MCP servers take marked
names in the call's body.
