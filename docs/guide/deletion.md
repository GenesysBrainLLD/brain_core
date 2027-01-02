# Deletion

This page covers what each deletion takes: a document, a Space, a project, a conversation and a turn, an end user, and a person's
erasure; and what no deletion can take back. A memory forgotten from a conversation is [The chat](chat.md).

The deletion of a document, a Space, a project or an end user, and an administrator's deletion of another's conversation or turn,
each write a line of the project's deletion audit: who asked, which kind of thing, and when, never which one nor anything it held.
Once a deletion commits -- an end user's, once the worker has taken what they wrote --, the core tells the masker, so that it drops
what it keeps in memory for the project: its caches of a document's readings, and the parts of an identity step or of an erasure it
holds between their calls. The deletion is committed before that notice and stands whatever becomes of it: its request waits for the
masker's answer only within what is left of its time, and where the notice does not arrive, a cache ends at its idle end, ten minutes
after its last use and within a minute more, and a part a minute after its last ([Limits](limits.md)). A person's erasure alone asks the
masker again until it answers.

## A document

Whoever administers the project deletes a document of a Space with its content and every row built of it, in one transaction: at its
commit it is gone for every reader.
Its passages, its tables' lines, its brief, its records with their participants, their words and their vectors go; the pages of it
still in flight end; and a version a schema step created, for it or for another document, that it or its records name is withdrawn where
no record names it any more and the document it was created for is gone, this one or another: two deletions at once, of that document and
of the last record elsewhere that names the version, leave it to the one that ends second. One created for it that another record still
names stays, its descriptions and its defaults taken out, and one whose own document stands stays as it is; a version an administrator
declared under its id stays as declared, with its texts, whatever records name it.
A memory that named it as the one it replaces stays, its link taken off. What stays of the document itself in the product holds no text
of it: its feed item, the rows of its finished jobs, kept a day, and the memory id its writer gave it. The installation's copies, where
it keeps them, hold it for their days and as far past them as the installation's guide says (What a deletion cannot take back, below).
The identities its rows alone named stay sealed in the project's registry until the worker's batch retires them, each once no row of
the project holds it: the batch falls due a day after the deletion that opened it, and runs later where it waits on the worker's other
deletion work or is put off after a failure.
In every thread, of any Space, where an answer rested on the document, or on a version of the catalog that its deletion withdrew or left
without its texts, that answer and every answer after it in the thread are retired, whether a later one read it or not, and a note says in
the place of each that a source it rested on was deleted.
An answer rests on every document whose words its model was shown by the first search or by a tool of its agent, whether its text uses them
or not: a passage's, a record's, a table's line's, another form of a name's, those of what ended a value or stands against it. A row that a
tool read and cut from its page for want of room was shown to no model, and the answer rests on none of it. Where several documents say one
thing, it rests on those the reply named, and on one of them where it named none. It rests on the document of every line a computation read
for its result, one it only counted, or that repeats another or holds no value, among them, however many; a line that the call's conditions
left out, and that its reply does not show, ties it to none. How many records a list holds, or how many statements a unit has, ties it to
none, and neither does a document named beside a count alone, as each one a name stands in is.
On a document its agent's first context listed, and nothing else showed, an answer rests where its rows or values come from it, or where its
text writes the document's id or title, a title sought anywhere in that text ([Limits](limits.md#deletion-and-erasure)).
Last, its source is fenced: a write of it admitted before the deletion is refused, and so is every later page of a version sent whole that
the deletion found short of its last page; sending the document again makes it a new upload. The same write asked again under its first
Idempotency-Key, while its job's row is kept, is answered with that job and writes nothing: a new upload takes a new key. A turn of the
Space running meanwhile writes nothing and is sent again, and so does a turn of any Space whose answer rests on a version of the catalog the
deletion holds, withdraws or leaves without its texts, or whose thread holds an answer the deletion retires.

## A Space and a project

An administrator deletes a Space; its owner alone deletes a project. Either is gone for every reader and writer at the commit of its
deletion, but for a search, or a call of an agent's tool, admitted before it ([Limits](limits.md#access)), and no operation of the product
brings either back: only a restore of the whole installation does, from its copies or from the one made before an upgrade, to a point before
the deletion, unless its operator asks the deletion again (What a deletion cannot take back, below).
The deletion of a Space revokes, in the same transaction, every key whose write cone names it.
Their rows are deleted afterwards by the worker, two minutes after the mark, in steps: a step that fails is put off and tried again, and
the rest waits for it.
A job whose project is deleted ends `abandoned`, reason `project_gone`, where a worker takes it after the deletion, or `refused`, reason
`project_not_found`, where the deletion comes while its stage runs: both mean the project is gone, and that stage wrote nothing. Its writer
reads that state until the worker deletes the project's rows.
With a Space go its documents, its conversations, its memberships, its closing grants and its feed: a follower naming it is refused.
With a project go its Spaces and everything of it: its apps and their keys, its catalog, its policy, its administration's audit log.
Its lines of the deletion audit and of the release audit, which no key ties to it, stay to their term, a year at least.
The receipt of a project's creation, and of each Space's, stays with no term: the subject by which the identity provider names whoever
created it, and a digest of the creation's Idempotency-Key. No deletion and no erasure takes it, and the same creation asked again under
that key is refused and makes nothing.

## A conversation and a turn

A conversation is deleted by its author, or by the project's owner or an administrator. With it go its thread and the facts its turns
remembered, each as a document's deletion takes it (A document, above): by the same rule, the answers of other threads that rested on one
of those facts are retired.
A turn is deleted the same way, with its answer and the facts it remembered. Its place in the thread is kept, empty, and every later answer
of its thread is retired too, whether it read the turn or not.
An administrator's deletion of another's conversation or turn writes its audit line.

## An end user

A key of the end user's app that may write deletes an end user. From its commit no request may name them, under any key.
What they wrote goes some four minutes later, once no request begun before can still be running: their documents, each as its
deletion takes it, their pages in flight, their conversations with their threads, each once none of its messages is left, their memory
ids; then their row.
What others wrote of them stays: that is a person's erasure, the administrators'.
Removing an app keeps its end users and everything they wrote: only a key of an end user's own app deletes the end user with what they
wrote, and no key of a removed app holds, so an app's end users are deleted before the app is removed. Once the app is removed, what its
end users wrote goes only where an administrator deletes it document by document and conversation by conversation, or with its Space or
the project.

## A person's erasure

A person's erasure takes what the project holds of them that its readings find, by their identities and by their account. An
administrator proposes it from one of their identities -- the proposal lists, at the project's current generation, up to 257 identities
that may be theirs, each with a masked passage it stands in where one is found, says whether it cut the list there, and writes nothing --
and then confirms it: ids the proposal holds, the identity it was asked of among them, while the project keeps that generation; their
account alone; or both.
A person may ask the administrators for their own erasure, which the administrators act on or refuse.

The confirmation writes the erasure's record, which the worker takes in nine steps, each run again until the record says it is done;
the record names the person until its last step. An administrator reads how far it is by its id (`gb erasures get <erasureId>`), and finds
the ids in the list of the project's erasures (`gb erasures list`), which gives each one's state and instants and never whom it is of.
By their identities, the forms of their names the masker reads left in clear in the project's texts are rewritten `[REDACTED]`, and so
are those in the names given to the project, its Spaces, apps and keys and in a Space's description, where these are still as it read
them; their identities are erased from the identity classes; and every write that held a value of theirs is sealed again without it.
A record of which they are the only subject goes whole, with its other values and its participants: no other person or organization
stands in it, by its tags or its participants, and no other name the masker left in clear. A place, an e-mail address, a phone, an
identifier or a domain the record masks is no subject, so a ticket that names its customer alone, beside such values, loses its status
and its severity too. What a name is, the project's identities say: a shop that a record writes as a place, having read it on a card's line,
is an organization there too once a text has named it as one. A record with another subject stays, rewritten without theirs, the person
written `[REDACTED]` in it; so does a record that names them only by a form of their name in its text, that form alone rewritten.
In each row that names them, an amount, an address or a date of birth is written `[REDACTED]` where it is theirs alone, or where it is
given to no one. A value shared with other persons stays with them, and a value marked as no person's stays, unless it stands with them
alone under a name read as a place's or an organization's, as on a card's line: only what belongs to a name read as a person's is marked as
somebody's. Whom it stands with, its record's type says, or else its text: their name comes before it in its clause, which names nobody
else, and the row names no other place and no organization, whose figure it might be ([Limits](limits.md#deletion-and-erasure)). A value
that no brief, type or model gives to anyone belongs to the row's person where the row names one person, and to no one where it names
several: such a value goes with the erasure of any person its row names.
Where the name of a type, or of one of its fields, holds their name left in clear, the erasure renames it `redacted_<n>`: a type takes the
first such name no type of the project has, in all its versions, and a field the first no field of any version of its type has, one name
for that field across the versions. The type's records follow the new names.
A passage the erasure rewrites loses its vector. A record loses its own where the erasure writes them or a value of theirs out of its
statement or its fields, or renames one of its fields, and wherever it takes from it a copy of a value of theirs; a record it rewrites
otherwise keeps its vector: one rewritten in its evidence, its unit key or its roles alone, or one where a value of theirs that another
keeps takes a new tag. Nothing computes a lost vector again, so the erasure waits on no model provider
([Limits](limits.md#deletion-and-erasure) says what a search then finds).
Every answer that rested on a write naming them, on an earlier version of a document that names them or whose pages did, on a fact of theirs
its thread listed, or on a version of the catalog whose text the erasure rewrites, is retired with the later answers of its thread, a note in
the place of each saying that a source it rested on named a person whose data was erased. An answer that only counted a line of a table
that names them, and was shown none of it, stays, unless the line's document was sent again since.
A form no masking reads stays, and so do an MCP host's client id, a URL, and the client's name a sign-in keeps for its ten minutes
([Limits](limits.md)).
By their account, what they wrote by their sessions and their MCP hosts goes: their documents, as their deletions take them, their
pages in flight, and their conversations with their threads, each once none of its messages is left.
It takes their rows a second time once nothing begun before it can still write or sign in as them: some seven minutes after it runs, or
up to some fifteen where a sign-in was under way. Where their last session ended within the hour before the erasure -- a person signed
in when it runs, whose sessions it ends --, it takes the rows of their sign-ins, and ends, only some 66 minutes after that end. While it
waits, its record shows the step put off with `requests_in_flight`.
Their sign-ins end, unless a live project still holds them as its owner, an administrator or a member: then they stay. A project or a
Space they created keeps its receipt, their subject in it (above).
Whoever erases them is told the destinations a release showed their names to, day by day, to decide whom to tell.

A page masked before an erasure of a person in its project committed, and not built by its first stage yet, ends refused,
`masked_before_an_erasure`, nothing it carried kept: the core holds no clear text to mask it again, so its client sends it again. Of a
document sent whole the edition is refused with it, the one before kept, and the whole file is sent again. Of one page written twice across
an erasure, the version holds the writing masked after it, and no word of the other.
An erasure of a name the project holds no sealed value of -- one no committed page named -- cannot find that name where it stands in
clear: its record says `handles_missing` at each try, it takes nothing of theirs and never says it finished until a document names them
again, and the project's other erasures go on.

## What a deletion cannot take back

A deletion takes what the product holds when it runs. What it served before is outside it: a reply rendered in clear to a reader, an
answer a client kept, a name a release showed a model.
So are an installation's copies, where it keeps them: they are optional, each installation's to turn on ([the installation's
guide](../../deploy/README.md), section 9). A deleted or erased datum stays in them as the product held it: for the copies' days, 30
unless the installation sets others, and up to a day more, until the first whole copy taken after its deletion is older than them --
longer while its series is held back, and in a bucket that keeps versions by the versions' days besides --; and the bytes a deletion
leaves in the database's pages until they are written over pass into the copies taken after it.
The identifier of an erased account, or of an app's deleted end user, may stay in the files of the database's indexes for a day after the
rest of theirs has gone, and for as long as their rebuild then lasts: they are rebuilt once a day at the most, for every such deletion by
then, and no request reads it there ([Limits](limits.md#deletion-and-erasure)).
A restore of the installation from its copies, to a point within their days, gives back its data as it stood at that point: one to a
point before a deletion or an erasure brings back what it took, unless its operator asks it again, from a record of the operator's own,
before the restored installation opens to its users (the installation's guide, section 10). No restore takes back one deletion alone.
The copy its operator makes before an upgrade holds what is deleted after it too, until the operator removes it, and going back to it
brings that back in the same way (section 6; on a Mac, [Upgrading](install-mac.md#11-upgrading)). What going back, or forward again, sets
aside holds, until the operator removes it, what is deleted from the installation that runs: a database on a server; on a Mac a folder, and
a database too where its Postgres is the user's own.
The words and numbers a model copied into an answer from a row later taken out of its reader's reach are not followed: the answers the
product kept are retired by what they rested on, with the later answers of their threads, not by their words.
A document sent again after its deletion, or a text written after an erasure that names the person, is a new write, masked anew.
