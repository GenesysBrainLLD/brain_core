# The memory

This page covers what the memory holds; how a document and a remembered fact enter it; what a version is; and how one memory replaces
another while both stay. How a reader is shown which of them holds is [What holds now](what-holds-now.md).

## What it holds

The memory of a project is held Space by Space. In a Space, each writer's text is a document of its own: two writers never share
one, and the same writer writing the same document again writes its next version.
A writer is a namespace: a person's own, an app's, or an app's end user's.

A document is written in one of two forms: a memory, a text under an id the client mints, or a PDF's pages, sent page by page into
versions of a document (below).
Of a document, the memory keeps the version a reader sees: its passages, masked, each with its words and its vector; its tables line
by line, 200 cells a line at the most; its brief; and its records, each with its vector and its participants.
Every text it holds is the masker's masked form of what was written, names and personal values standing as tags, but for what the
project's profile leaves in clear and what the masker does not recognise ([Limits](limits.md)); a passage of prose is cut at
1,200 characters of it and one of a table at 6,000, but a single longer word or table line, which makes a passage of its own; none holds
more than 20,000. These characters are Unicode code points, each `[REDACTED]` counted as one, while the masker bounds what it is sent in
UTF-16 code units ([Limits](limits.md#writes), which also says which clients count a write's units before it leaves).

Each version says how it was written, and every row a reader gets of it says so too, but a record whose document that reader may not
read:
- **its speaker**: a person, or an agent. A key alone writes as its app's agent and may not declare a person; a person's session, or a
  key naming an end user, writes as a person unless it declares an agent; an MCP server's ingest writes as an agent unless told
  otherwise.
- **its source**: a document, a text uploaded, by default; or said, a statement its speaker made. A typed write, and an MCP server's
  ingest, are said unless they say otherwise.
- **the MCP host** that wrote it for its person, where one did, by a digest of its client's id.
- **its day**: the day the document says it was issued; else the one day its period covers; else, of a memory said that is not a copy,
  the day it was said in its speaker's zone, or in UTC where the write named no zone; else -- a document, a page, a copy -- the day it
  was received, in UTC, which only bounds it. A day the document states is kept as stated, a day after its receipt among them -- a
  post-dated letter, an agenda's meeting --: nothing bounds a stated day by the receipt.

## How a document enters

A write is answered at once, 202 with its job, and the worker builds it in the three stages [What it is and how it works](how-it-works.md)
describes: its passages, its brief, its records. Its job's state says how the first stage ended, and its `laterStages`, where the read's
`fields` names them, how each of the two after it stands, once the stage before it has ended. A finished job's row is kept a day, and the
same write asked again under the same Idempotency-Key in that time is answered with the job of the first time, after the document's
deletion too; another write under that key is refused.

A version is readable once its first stage commits, which replaces the version before it whole; its brief and its records follow,
each in its own stage.
A document's pages are sent in one of two ways. Sent alone -- the clients' way unless asked otherwise --, each page makes a version of its
own, complete at once, that holds the pages received before it and this one: a page is read from its own first stage's commit, and the
document's brief is asked for once the last has come ([What it is and how it
works](how-it-works.md#the-ingest-a-write-then-three-stages)).
Sent whole -- `whole: true` from the SDKs, `--whole` from the CLI --, each page names its version and the list of that version's pages;
the version is complete, and its first stage runs, once every page of its list has arrived. That stage retires the writer's pages the list
leaves out, so a version sent whole names every page the document keeps; and it writes every page or none, for one page refused refuses them
all, and the document stays as it was. Short of its last page, a version is over once a newer one of the document comes, or a week passes
with no new page, and it takes no page more: nobody reads any of it, but where a page sent alone closes it, whose version holds the pages
that it had ([Limits](limits.md)).
So a document whose pages are all there is sent whole, at each edition; pages that come over time, or one that changed, are sent alone.
A document sent whole, and a page of it sent again alone, is the example of [The two SDKs](sdks.md#pages-documents-and-what-neither-does);
the CLI's lines are in [Everyday tasks](tasks.md#a-document-written-and-deleted).
A page sent alone while a version sent whole is incomplete is refused, unless it closes that version with what it has; and a page that
declares another speaker, source or host than its version's is refused.
Of two versions the one received last wins, whichever job runs first. One refused takes nothing from the one before it: a page sent alone
twice, and refused the second time, is as it was sent the first.
A page that a newer version of its document overtakes, one received while the page was masked, is answered 202 and masked like any write,
its `version` 0, and its job ends with nothing written, `unchanged` `older_version`. So is a page of a version that is over; and so ends
the job of a held page that a newer write of the same page supersedes, at its version's first stage.

## How a remembered fact enters

A memory is a write under a memory id: 32 lowercase hex characters that the client mints, its first digit 0 to 7; an id of the form
the core mints its own in, its first digit 8 to f, is refused.
The id belongs to the writer of its first write in that Space: the same writer writing under it again writes the memory's next
version, which takes the place of the one before, and another writer's write under it is refused.
A fact the chat remembers enters the same way: a memory of its own, with an id of the core's form, built by the same stages.

A write is its writer's own unless it is published to its Space: then the Space's members, and the keys that read what the Space
publishes, read it beside its writer.
A document keeps the visibility its first version was written with: a later version that asks the other one is refused at its first
stage.
A key naming an end user cannot publish: the end user's writes are theirs alone.

## How one memory replaces another

Writing a memory again under its id loses what it said before. To keep its history, a writer writes a new memory that names the one
it replaces, and why: it changed, or it was wrong.
Only a memory can be replaced this way: a document of pages changes by its own versions.
The write may name the version of the memory it read, and is refused where that is no longer the version visible; where its writer
may not read the memory it names, the write is taken with no link, or refused where it named a version. A write that names itself, or
a document of pages, is refused.
The replacement takes hold when its first stage commits.

Both memories stay. A reader of the replaced one sees it displaced by its replacement only where the replacement has the mandate: its
writer is the replaced memory's own, or it was written under the project's administration, or a closing grant of its Space names both
writers, apps or keys; of a record, also a grant of its type, or its type's letting any writer change its facts.
Otherwise the replacement stands beside it as a challenge, and the reader sees both.
A write an MCP host makes for its person is theirs: written for the project's owner or an administrator, it carries the project's
administration, its version naming the host beside it.
A replacement because the memory was wrong displaces it on any day; one because it changed, from the replacement's own day.
The deletion of the replaced memory takes the replacement's link off; the replacing memory stays.
