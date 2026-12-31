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
(`--endpoint`), the masker's environment (`--environment`, `prod`, `staging` or `dev`), the people's identity provider (`--issuer`) and
the CLI's client there (`--client-id`), and the anchor its masker's certificates are verified with (`--anchor`, a file). Optional:
`--keychain <file>`, a keychain of its own on macOS instead of the login keychain; `--connect <origin>`, a loopback address the requests
go to while they are signed for the endpoint, as on a Mac installation; `--default`. One of the same name is written over with `--force`
alone.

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

`gb auth login` signs a person in at the identity provider in the system's browser (`$BROWSER` where it is set; `--no-browser` prints the
address instead), and exchanges the provider's token for a session of the data plane, bound to a key the CLI makes for it: every request is
signed with that key. The session goes to the system's keychain -- macOS's, or Linux's Secret Service -- or, with `--out <path>`, to a new
file at 0600, which the CLI makes in a folder that exists, each folder from it up to the root the user's or root's and writable by no other
user -- a sticky bit aside, as `/tmp`'s, and on macOS by no ACL entry --, and refuses inside a working tree under version control unless
`--allow-working-tree` is given. On Linux the keychain is the Secret Service, through libsecret's `secret-tool`, the secret written on the
tool's standard input; on a system but macOS and Linux the CLI has none. Where it has none, a command that would keep a secret there is
refused before its request, `keychain_unavailable`, and `--out` and `GB_CREDENTIALS` take its place, as they do where `secret-tool` is not
installed; there a store is refused, `keychain_unavailable`, and a store the Secret Service does not take, `keychain_failed`, each once the
core has answered, the command then answering `credential_not_stored`, as below. A sign-in that stores its session prints the session's end
and where it was stored, never its secret. `gb auth status` says who calls and what it may do, as the credential the environment gives. `gb
auth logout` ends the data plane's session the profile keeps in the keychain, or, where `GB_CREDENTIALS` names a session's file, that file's
session, the file left to you, and with it the administrator's session the keychain keeps (below); it removes the keychain's item only where
it still holds the session the logout ended, and a session a sign-in stored meanwhile is kept, which the command says on the standard error.
`gb auth rotate-key` binds the profile's keychain session to a new key, its item rewritten; with `GB_CREDENTIALS` naming a session's file
and `--out <path>`, that file's session, which it puts under the new key in a new file, under the rules above: the old file is left to you,
its key proving the session no more, and no file is ever written over. It is refused where the environment names an API key, where the file
it names holds no session, or with no `--out` for it, and under `gb --admin`. `gb auth edge-token` mints a credential for the REST edge
(`gbe_`, audience `edge-rest`), 15 minutes at most and never past the session it comes from, and is refused under `gb --admin` too. It never
prints the credential: it stores it in the keychain, as an item of its own, `<profile>/edge-token`, or, with `--out <path>`, in a new file
under the same rules as a session's file, which holds one line, `Authorization: Bearer gbe_…`, for `curl -H @<path>`, so that the credential
never stands as an argument on a command line.

Each run of the keychain's tool, a write, a read or a removal, has 5 seconds, or two where the local MCP server's list of tools reads a key
([The MCP](mcp.md#what-a-key-lets-them-do)), a budget for a tool that answers by itself, not a measure of
every machine, so a keychain that asks to be unlocked is unlocked before the command. Past them the CLI stops waiting and closes its own
ends of the tool's streams -- a tool still running it ends, a process the tool left is the tool's -- and refuses the command, saying the
tool's status where it had ended. A refusal before the command's request says that nothing was changed, the command run again once the
keychain is ready. After it, a logout whose keychain item is not removed once the session is ended says that the session is ended, its item
perhaps still holding the ended session's bearer, and exits 0; and a store is said as the CLI knows it, `credential_not_stored`: refused, or
not confirmed -- the keychain past its bound, or `--out`'s file moved by another process once written --, that store then perhaps holding
the secret. A sign-in so refused leaves its session live until its expiry -- held by nothing where the store refused, or where the keychain
did not confirm it and holds another session or none; where the keychain did not confirm, `gb auth status` shows the session the keychain
holds, this one only if it ends as the refusal says, and `gb auth logout` ends that one, each run under the same profile outside an app's
folder, with `GB_CREDENTIALS`, `GB_API_KEY` and `GB_CLIENT_KEY` unset --, and where the keychain does not hold it, its recovery signs in
again into a new file the CLI chose in its state folder, which `GB_CREDENTIALS` then names -- where a folder above it is writable by its
group or by others, as a umask of 002 can leave `~/.local`, the refusal gives that command with `<path>` to fill and none to run --; on
macOS a keychain file of the profile's own is another way, the profile's whole `gb profile add` line given again, its `--keychain` that
file, and `--force`. A rotation of the session's key whose store of the new key fails or is not confirmed names a new sign-in; an edge
credential whose store fails or is not confirmed, another mint into a new file the CLI chose, never the command that failed. [Calling the
CLI from a program](cli-from-a-program.md#a-refusal) says what such a refusal holds, and when its recovery is run.

`gb auth login --close-compromise` signs the person in under a new key and closes a compromise of their credentials. It first asks the
identity provider to end the person's sessions there. Then, in the transaction that mints the new session, it revokes every session of
theirs, every API key they hold in every project, with an audit line in each project, and every MCP host's sign-in of theirs. A sign-in or
an MCP host's authorization begun before then mints nothing, even where the person completes it at the provider afterwards: the exchange
answers `401 unauthorized` and the token endpoint `400 invalid_grant`, and the person starts again from the client. The answer's `closure`
is `complete`, or `provider_not_ended` where the provider did not end its sessions: a token the provider issued earlier may then still
mint a session until it expires, and the person runs the command again. Where it says so each time, the provider refuses the core, and
whoever runs the installation looks at [what the core asks of it](../../deploy/README.md#1-what-the-installation-needs). The new session
takes a key that none of the person's sessions was minted under, holds, or holds as its previous key: any other is refused, `400
exchange_key_not_new`, before the provider is asked to end anything, and nothing is revoked. A key the person held earlier that no session
row still names is not refused, and the CLI makes a new key at each sign-in. A barred person gets no session.

The administration's writes -- a project, its Spaces, members, administrators, apps, keys, the policy and the profile, types, grants,
identities, erasures, the deletions -- take the administrator's session; its reads, a list or a get, run on either session, but `spaces
list` and `types list`, which take the data plane's alone. That session `gb --admin` alone opens, by a sign-in of its own. `gb --admin
<command>` runs one command; `gb --admin` alone, a shell of them, one a line; and before a command whose call takes no administrator's
session, a key's or the data plane's, it opens none and runs the command as without it. Outside it the CLI refuses a command of the
administration before any request, `admin_session_required`.

```sh
gb --admin projects list
```

The administrator signs in once: the session is kept in the system's keychain, its key with it, in an item of its own, for the 15 minutes
the core gives it, and each `gb --admin` of those minutes takes it up with no browser. Nothing extends it: past its end, or where the core
takes it no more, the next command takes it away, signs in again, once, and says so on the standard error. **For those minutes, whoever can
read your keychain can act as the administrator**, as they can act as you with the session of `gb auth login`. `gb --admin auth logout` ends
it sooner, at the core and in the keychain; so do `gb auth logout`, with the data plane's, and `gb auth login --close-compromise`. `gb auth
status` says on the standard error that one is kept, and until when. Beside `gb auth login`, below, no other command without `--admin` reads
it; it is never printed, and never written in a file. Each profile has its own, and of two commands that sign in at once each keeps the
session it made, the next taking up either.

**A kept session is of whoever signed in for it**, and each `gb --admin` acts as them. Where that is another person than the one `gb auth
login` signed in, as where you administer from an account of its own, the command says so on the standard error; and a `gb auth login` of
another person that the keychain keeps ends it, so that whoever comes next on a machine does not act as the administrator before them.
Signed in at the browser with the wrong account, or refused `not_a_member`, run `gb --admin auth logout`: the next `gb --admin` signs in.

`gb --admin --no-keep` keeps no session and takes none up: the one it opens has its key in the process's memory, never written anywhere, and
is logged out as the command ends; where that logout fails, the CLI says so and the session lasts to its end. It is for a machine whose
keychain others can read, and for several people under one profile, each of whom would act under the session the one before them left. Where
no keychain can keep the session -- none on the machine, one that refuses, or that does not answer in its bound --, `gb --admin` does the
same by itself, and says so with the reason.

## Which credential a command calls with

Under `gb --admin` an operation of the administration takes the administrator's session. Otherwise an operation an API key may call takes
`GB_API_KEY` and `GB_CLIENT_KEY` from the environment, which go together: one of them set and empty, as a CI leaves a secret it was not
given, is refused by its name, by every command that asks the core for anything, and never leaves the command to the next credential. Where
they are not set and `GB_CREDENTIALS` names a file, that file alone is read: its key where it holds one, else, where the operation also
takes a session, its session; nothing else is tried. Only where no file is named does the CLI take the key the keychain holds for the
manifest's project and app, then, where the operation also takes a session, the profile's session in the keychain. So a command given a
session's file, or run with no file named where neither the environment nor the manifest's app gives a key, calls as the person who signed
in, with their whole reach, and a file named that holds neither is refused, `credential_missing`: give an agent a key's file, and check with
`gb auth status`, in the agent's environment, that it calls as that key. A key never administers: it issues no key, app or policy -- the CLI
calls such an operation with a session alone, and the SDKs refuse a key there, `key_not_accepted`. A credentials file is the one `--out`
writes, lines `NAME=value`, at 0600 and the user's alone.

## The working folder's manifest

`gb init --project <projectId> [--app <appId>] [--space <spaceId>]...` writes `genesysbrain.json` in the folder: the project, the app, up to
50 Spaces and the profile, no secret. Every command run in that folder takes from it what its operation requires and its line names none of:
the project (`--project`), the Space (`--space`, its first), the app (`--app`) and the Spaces (`--spaces`); `gb mcp serve` takes them for
every input its tool's operation takes, required or not. A write whose line names no Space goes in the first, and where the manifest names
several `gb memories ingest`, `gb chat new` and `gb chat send` say which on the standard error, as the local MCP server's ingest does in its
result.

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
width; piped, or with `--format json`, it is JSON, with the refusals each command may answer and the schema of each argument. `--format
text` prints for a person, help among the rest, `--format ndjson` a line a JSON value: a job followed with `--wait` or `--wait-all` prints
each state it is seen in, and `--all` -- on a command whose operation answers a page -- each item of every page. A page of a list in NDJSON
-- `gb keys list`, `apps list`, `administrators list`, `members list`, `projects list`, `requests list`, `erasures list`, `closing-grants
list` or `types list` -- prints its items, one a line, and not its `nextCursor`, which the standard error says as the flag that asks for the
next page, `--cursor <nextCursor>`: a program reads those lists whole with `--all`. `gb identities list` and `gb chat history` print the
page's other members, its cursor among them, on a last line. An answer that carries a secret, a key's or a session's, prints its metadata
and where the secret went, never the secret.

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
the standard error a line `gb: <code>: <detail>`, each issue of a request it refused by where it stands, and `gb: next step:`. The exit
status says what to do:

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
| `memories` | `ingest` | A write, sealed: a memory (`--content`, or `--file`), a document's pages (`--document`, a JSON object whose `pages` are their texts), or records of a declared type (`--type`, `--records`); `--wait` follows its job to its end, `--wait-all` its version to its brief and its records. |
| `jobs` | `get` | A job's state, and its version's later stages'; `--wait` follows it to its end, `--wait-all` to the last stage's. |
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
