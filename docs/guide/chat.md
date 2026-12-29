# The chat

This page covers a conversation and its turns; what the chat's model remembers of a turn, and for whom; how a memory is forgotten from
a conversation; and how a thread is read again, masked or in clear. Deleting a turn or a conversation is [Deletion](deletion.md).

## A conversation

A conversation is created in one Space and belongs to its author: a person, an app by its key, or an app's end user. Nobody else reads
it: to another reader it does not exist.
Its author must read the Space: a member of it, or a key given `chat` whose cones hold it -- a key naming an end user, its write cone
alone.
A key's conversation is its app's, or, where the key names an end user, that end user's: any key of the app that may read it there -- its
`history` operation, the Space in its cones -- reads it, naming the same end user for hers. In a Space of a key's read cone alone, its
words never come in clear: the history shows its turns' words and released answers masked, whatever that cone's level.
Two choices are made at its creation, and kept, each off unless asked: a private conversation keeps every fact it remembers to its
author, and one off the record remembers nothing -- its turns are written to its thread all the same, but its model is offered no tool
to remember.

## A turn

A turn is sealed for the masker, which masks its words once, for the thread and for the search the turn makes in the conversation's
Space.
It asks for rows, for an answer, or for a reasoned answer, as a search does; an answer's model also reads the conversation's last
messages, six at the most and about 6,000 characters. The direct answer's model is told to leave a question on the project's types and
who created them to the agent, which reads the catalog, as [Agents working together](agents-together.md) says.
The turn, its answer and what it remembered are written together, in one statement, masked.
A turn may name its speaker's offset from UTC, and each fact it remembers is dated by the turn's date there, in UTC where it names
none; a fact its asker publishes later is a copy, dated by the day the copy was received, in UTC, which only bounds it.
A turn writes nothing and answers 503, to be sent again, where meanwhile -- between its first read and its write -- a deletion takes rows
of its Space, a person's erasure runs, an answer of its thread is retired, whatever retired it (a turn of rows aside, which reads no
thread), or a version of the catalog its answer rests on is held by a deletion of any Space, withdrawn, left without its texts, rewritten by
an erasure, or set to another state; a write of that version that changes nothing the answer showed -- a writer's rows' deletion clearing
who created it, a state set to the one it has -- refuses none once done, but a state set holds the version while its statement runs, and a
turn writing in that moment is refused.
Asked again with its key and the same request, a turn answers its first outcome: the rows its reply showed, read again as its reader
reads them now, and its answer and what it remembered as stored; but where its answer has been retired since, the turn is answered so,
and where the turn has been deleted, it is answered gone.
A turn a person's erasure rewrote is not gone: asked again with its first request, it answers its outcome as the erasure left it.

## What the model remembers, and for whom

A turn that asks for an answer, in a conversation on the record, offers the model a tool to remember.
Each fact the model remembers is held to its speaker's words: the masker keeps a fact only where every word of it stands in what they
said, in the turn said now or in an earlier turn of theirs the model was shown, so that a fact that adds a word or changes a value is
not kept. A fact the model wrote in other words is not kept but offered: the reply lists it, and in the next turn the model may keep it
where it names beside it words of that turn, which the masker holds to their wording, not to what they mean ([Limits](limits.md)).
A fact kept is a memory of its own, which the worker builds as any memory.
A fact is published to the Space's members, unless the conversation is private, the credential is an end user's, or the thread has shown
the model an agent's text ([Agents working together](agents-together.md)); then it is kept to its asker.
The reply lists each fact remembered, who reads it, and, where it is kept to its asker, why.
A credential that may not write memory remembers nothing: the reply lists each fact its model wrote as not kept, and why.
A fact kept private after an agent's text is published by its asker alone, by naming it in a later turn: it is written again, published,
once. That turn is refused where the fact is none of the conversation's, was published already, or is private by the conversation's
choice or an end user's, and where its asker may not write in the Space; a fact whose memory is not built yet is answered 503, to be
named again.
A remembered fact may name a memory it replaces, as any memory may ([The memory](memory.md)): by the id its turn showed it by, at the
version shown -- a row's document, or a fact's id as the thread lists it. The thread lists the facts of its last six messages within
about 6,000 characters, so a fact kept further back is replaced only once a search shows it.

## Forgetting

A turn's answer may propose memories to forget, of those its thread or its rows showed it, each with what it says and who may forget it;
the turn itself deletes none.
A proposal holds at most 6,090 memories, those past it counted with the next step (`forgetLeftOut`). With a row go the same writer's copies
of its words that the search found: a copy it did not find is not proposed, and stays. A document only an agent's tool showed its model is
not proposed; a row of a document of pages may be, and its confirmation answers it `not_found`, as only a memory is forgotten.
The conversation's author alone confirms, in one call, the ids they mean to forget. Each is forgotten where they may: their own, or any
where they own or administer the project; one they may not forget, or the answer did not propose, is answered so.
A memory forgotten goes as a document's deletion takes it, and every answer that rested on it is retired with the later answers of its
thread, the proposing answer among them; so a proposal that forgot a memory is confirmed once, and what it left is forgotten by asking
again in a new turn. A confirmation that forgot nothing leaves the proposal to be confirmed again.

## Finding a conversation again

`listConversations` (`gb chat list`) lists the caller's own conversations in a project, a page by their ids: a person's by her session, an
app's by a key with `history`, an end user's by a key naming her. Each has its Space, its two choices, when it was created and the place of
its thread's last message; no text. A conversation of a Space its author reads no longer is left out, so a page can hold fewer than asked, or
none, with another after it: only a null `nextCursor` ends the list.

## Reading a thread again

The thread is read by its author alone -- a key only with its `history` operation --, a page at a time, 25 messages unless asked, 100 at
the most: each message its place, its role -- a turn or an answer --, a turn's speaker, when it was written, its text masked as kept,
and what an answer's turn remembered. An answer given with released names stands on a masked page as a note that says so; in clear, it
is opened where the levels still let out every family it showed and the thread still keeps it.
Masked, the page is encrypted by the core for the key the request names, with no call to the masker.
In clear, the masker renders it as a turn asked again is: each value by its own write, read again as its reader reads it now, a value
shown only where a source its reader still reads holds it.
A deleted turn leaves its place in the thread, holding no text, so that the turn asked again late is answered gone.
A retired answer keeps its place, its text a note of why it was retired: a source it rested on deleted, withheld by the project's
masking profile, or naming a person whose data was erased; each later answer of its thread retired with it says the same.
An answer resting on a version of the project's catalog is shown, on a page and in a later turn's prompt, to a reader who may list the
catalog alone -- a member, or a key that may search --; to another, a key of the thread's app that may not search, its place holds a
note that says so, its answer and the facts its model offered left out. A released answer among whose candidates a version stands is never opened to that
reader, whichever candidate it rests on: it reads the release's note alone, no fact offered or kept with it, on a page or in a later prompt.
