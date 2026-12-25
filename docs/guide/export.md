# Taking a project's data out

This page covers `gb export`, which writes a project's content into a folder in an open format: what it takes and for whom, what it leaves
out, the files it writes, how long it takes, and what happens when it is stopped or the project changes under it.

```sh
gb export --out ada-notes-export
gb export --project <projectId> --out ada-notes-clear --consent clear
```

The project is the one `--project` names, or the working folder's manifest's. The folder is a new one or an empty one; its folders are made
0700 and its files 0600.

## Whose data it takes

**An export takes what its caller may read, and nothing wider.** It calls the operations any client has, with the credential any command
takes ([The CLI](cli.md#which-credential-a-command-calls-with)); no one gains a reach by exporting. So:

- the documents and the records of the Spaces the caller reads, those published there and those the caller keeps its own;
- the caller's own conversations, never another's, whoever administers the project;
- with an app's key, what that key reads; with `--end-user <id>` beside it, what that end user reads and their conversations.

An owner who wants everything the project holds runs it for what is published, and each person and each app runs it for what is theirs
alone. A key needs the operations `search` and `history`, and reads the Spaces of its read cone; one without `history` is refused before
any document is read. `gb --admin` does not run it: an export reads as the data plane does.

**It is masked unless `--consent clear` is given**, in a shell too. In clear, each text holds the values in their tags' places, as far as
the project's, the app's and the key's levels let them out ([Masking and the clear](masking.md)); a value held back stays its tag, and its
line says which and why, in `withheld`. Each request served in clear writes its line of the project's audit, as a search's does. A folder
exported in clear holds the values in plain text: keep it as you would the documents themselves.

## What it leaves out

- The bytes sent: the product never keeps them. A document comes as its passages, the text the memory holds.
- The earlier versions of a document: the version in force is the one that can be read. A unit's earlier statements are there, in its
  history.
- What administers the project: its members, apps, keys, policy and audit. The CLI lists them, each by its group's `list` or `get`.
- The vectors, which another model would compute anew.

## The files

Each `.jsonl` file is JSON Lines in UTF-8, one object a line. The members of a line are those of the operation that read it, under their
names, so that the fields' meanings are the ones `gb describe <command>` gives.

| File | A line is |
|---|---|
| `spaces.jsonl` | A Space the caller reads, as `gb spaces list` gives it. |
| `types.jsonl` | A type of the catalog with its version and its fields, as `gb types list` gives it. |
| `documents/<spaceId>.jsonl` | A document whole, as `gb tools read` gives its pages: who wrote it and when, its brief, the days it covers, and `pages`, each with its `passages`. A table stands here, line by line: its lines are not among the records. |
| `records/<type>.jsonl` | A unit of that type, as `gb tools records` gives it: the state in force, each value's sources in `said_by`, with the document each was read from; and `history`, every statement of the unit, where it has more than one source or a past. |
| `conversations/<conversationId>.jsonl` | On the first line the conversation, as `gb chat list` gives it; then a message a line, in order. |
| `manifest.json` | The export itself, one JSON object, written last. |

`manifest.json` names the format, `genesysbrain-export/1`; the installation, the project and who asked; the consent asked and what the
replies were presented as; when it began and ended; how many Spaces, documents, types and conversations it holds; and in `files` each
file's lines and SHA-256. **A folder with no `manifest.json` is unfinished.**

## Stopped, or changed meanwhile

Run the same command again, and an export goes on where it stopped: what it has read is not read again. A finished folder takes nothing
more, and an unfinished one no export of another project, caller or consent.

The project may go on changing while it is read. The export follows [the feed of changes](agents-together.md) from its start and again
before its end: a document changed meanwhile is read again, one deleted is left out and counted in `deletedMeanwhile`, and the types they
touch are read again. It ends once nothing moved since it last looked, and the manifest says `"settled": true`. A project that never stands
still is given up on after five rounds with `"settled": false`: each document is then whole, but not all of them as of one instant.

An export asked again after a deletion holds what stands then. A folder written before it keeps what was deleted since: a deletion does
not reach a copy you took ([Deletion](deletion.md#what-a-deletion-cannot-take-back)).

## How long it takes

Its reads spend the limit of a search, which each credential has in each process of the core: 30 at once, then two a second, some 7,000 an
hour. A reply holds a page of a document, 25 units of a type, or one unit's history, so a project of 10,000 pages takes an hour and a half
at least. The same credential's searches wait meanwhile: give a long export a key of its own. Where a refusal says to ask again, the export
waits and asks, for a quarter of an hour at the most; with `--no-retry` it stops at the first.
