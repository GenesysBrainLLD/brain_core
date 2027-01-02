# What holds now

This page covers how the product answers "what holds now" of the facts its records state: a record's unit; the sources of a unit's
values; the rule that decides which values hold on a day; and why two readers may be shown different answers. Records are written by a
document's third stage: extracted from its text, or, for an agent's typed write, as its writer sent them ([The memory](memory.md),
[Agents working together](agents-together.md)).

## A record's unit

A record states one fact of a type of the project's catalog. Its unit is what the fact is about: the record's type and the values of
the fields its type names as its key, each identity those values name read as its class at the reader's generation; the record's other
participants do not make it another unit. Two records of one key, in one document or in two, state facts of one unit.
A value of a key is as its writer wrote it, and a document's as its text does: `LB-1042` and `#LB-1042` are two keys. But a sentence writes
around a reference what is no part of it, `[LB-1042]`, `"LB-1042"` or `LB-1042.`: where the project holds a unit of `LB-1042` already, as an
app's, and none under the text's own writing, the record read of the text is that unit's. Where it holds the text's writing, or neither, the
value keeps its marks. So does one that is no reference, an identity or letters and a number: `(2)` and `2`, a paragraph and an article, are
two units, whoever wrote the other first, and so are a sum in brackets and the sum. The words the record cites stay the text's.
A key is compared as the masker wrote it. A typed write writes a value of its key one way in all its records, whatever stands beside it, so
that one thing is one unit whoever writes it: under the tag that the type's records in the project hold of it already, in any Space; else
under the one by which a record of the write hides the whole of it; else as a word. A value that those records show as a word, or of which
one hides a part alone, stays as each record reads it. A filter of the records tool by that field asks it as the records write it, where
they write it one way.
[Limits](limits.md#identities-one-for-two-and-two-for-one) says what can still make two units of one thing; where the rows that the tool
lists may hold such a case, its reply says so.
A type whose key names no field makes each record a unit of its own, and so does a record whose key's fields are not stated, or are
stated by a date no day reads or by a value masked as no one thing -- `[REDACTED]`, a card's last four digits.

A type says how a unit's statements follow one another. Under `state`, a later value takes the place of an earlier one, so that a unit
holds one value at a time where its sources agree (below); under `each`, the unit's statements state occurrences -- a meeting, a
payment --, of which a reader is shown the unit's status, its first day where one is stated, and a count. The count is a range, since two
sources may state one occurrence: from the most one document's list states to all its sources' together; where its records state the
occurrence's own identifier, an identifier field its type names for that, the unit is that one occurrence and the count one number.
An occurrence's count and first day rest on its valid sources: a report that a replacement with the mandate finds wrong counts and dates
nothing; one replaced as changed counts as any other; and one replaced as wrong without the mandate counts, and is challenged.
A record asserts one of five things: a fact as it stands, a change, an end, a correction of an earlier value, or a proposal not yet
decided.

## Sources

Each statement of a unit comes from a source: the document it stands in. The statements one writer said with one speaker are one source
together, however many memories they were written in.
A statement is placed in time by its record's own period where it states one, and otherwise by its document's day.
An occurrence dated by one time alone -- a day, a month, a year, or a time relative to its document's day -- is placed within that whole
time, and so is one that lasts and is dated by its start alone; a state whose two bounds are one time holds from it, its end open.
A record whose type dates it by one field (`at`) holds from that day on, its end open: the period its document covers does not end it.
What a writer says of itself -- a record whose key names `self`, a preference for one -- is a unit of its writer's and its speaker's
alone, so that a person's and their agent's, written on one credential, are two units. The masker leaves the word in clear there.
Of any other unit, a person and their agent writing on one credential are one writer, and their statements said are two sources.

## The rule

What holds of a unit on a day is decided from its sources alone, by one database function; no model is asked.
A statement stays in front until a source proves it no longer holds: a later dated start of another value, a dated end, the same
source's later word, a correction, or a replacement that names it.
So two sources that disagree, neither proving the other wrong, both stand in front, and the reader is shown both values, latest
stated first.
Statements can contradict each other in a circle, each finding wrong, by a correction, the value that another gives. Such a circle proves
nothing: its values stand in front together, as those of sources that disagree do, until a statement outside it closes them. Where each of
them is itself a correction, the field may be left with no value instead ([Limits](limits.md#search-answers-and-days)).
An end stated for a day still to come closes nothing before that day.
An occurrence's end is undone only by a statement attested after the end's day that says it takes place, standing at the day read: a
statement of the end's own day undoes nothing, so a memory that cancels an occurrence and states it again leaves it ended.
Two statements of one day are not ordered: a close stated on the item's own day stands beside it, and the item is shown with both values,
as no id, client's clock or receipt orders them. A close that names the version it closes, by a writer with the mandate, takes its place
whatever their days.

A statement of another writer closes one only with the mandate: where its writer is the closed statement's own writer, where it was
written under the project's administration, where the type is one whose changes any writer's dated statement may make, or where a
closing grant names both writers -- apps, or keys by their lineage --, for the type or for the Space.
Without it, the later statement stands beside the earlier one as a challenge, and both hold.
An MCP host's statement is its person's: it closes their own statements, and others' with their mandate where they own or administer the
project.
A table's line has no type: a line closes another only where both have one writer, where it is written under the project's
administration, or where a closing grant of its Space names both writers; a grant of a type reaches no line.
Two writes' amounts, addresses and dates of birth are never compared: a unit whose sources give two of them in front shows both, marked
not compared.
The rule compares other values as stored, their case and spaces kept, so two spellings of a free text that differ in case alone stand as
two values. One name is one value, under whichever of its tags a statement writes it, and is given by one that its reader is shown it by. The
records tool's `field` and `contains` filters match whatever the case. A part asked in `contains` is looked for in what a row shows, a card's
last digits among it and the letters of a tag never; one that holds a whole tag, in what the row stores. A computation's `distinct` reads a
unit's cell in lower case, its spaces at the ends aside.

## The reader's own rule

What holds is decided for each reader from the sources that reader may read, at the reader's day: the date of the request in UTC. A read
that names a past period is shown, beside today's front, what held over that period.
The records tool's filters -- by writer, by source -- narrow the statements that decide a unit's front, so that a filtered front is that
of the statements the filters keep, and so is, for a client, each mark of an identity's list of records; a search's filters narrow its hits
alone, and so do those of a search of records (below).
`writers` keeps what the writers it names wrote, whichever way: an app's typed writes, and what was read out of the notes and the documents
that it wrote. `source` keeps what was `said`, as typed writes are unless they say otherwise, and a memory written so and a fact of the chat
too; or what is a `document`, as any other text. So neither asks for typed writes alone, nor do both: an app that says a note on a ticket
finds what the note says beside its own record. A type that must hold typed writes and nothing else is left to them ([Who fills a
type](agents-together.md#who-fills-a-type)); what the note says is then under another type, such as an event. They may be anybody's who may
write in the Space: a read of one app's alone names that app in `writers` besides.
A statement, a replacement or an end the reader may not read closes nothing for that reader, and nothing of it reaches the reader, so
that two readers of one unit may be shown two fronts, each true of what its reader may read.

## What a reader is shown

The records tool reads a type's units a page at a time, at most 25 a page, each a row: its front, field by field, each value with who said
it and its day; the fields where several values stand, and the values never compared; what ended; of an occurrence, its status, its first
day and its count; how many statements challenge it, and how many earlier, corrected, proposed, planned and unplaced ones -- corrections
whose wrong value held at no time -- stand behind it, with the newest three of each; and the day its front next changes by the sources
known.
It can also show, beside today's front, what held over a period it names: under `held_in`, every value its unit held there, each with its
days, so that a unit whose value changed often has a long row, given in parts like any row past a reply's length.
A filter on what holds examines units in their key's order within a bounded cost a page, so a page may hold fewer than 25 units, or none,
before the type's end: the next page goes on from the last unit examined, and only the last says `complete`.
It refuses a filter on an amount field's value: the tag does not show it. A page's cursor taken before the project's classes moved
reads nothing, and says to read again from the first page.
A set is made of the records taken, and not every document is read whole for its records ([Limits](limits.md#writes)). Where one within the
read's reach was read only in part, or not at all since a type proposed for it was refused, the set's first page and its last say so, under
`documents_not_read_whole`: how many such documents there are, the sections they have, how many of these nothing was read of (`unread`) and
how many were read in part (`in_part`), and the first five of the documents by their ids, those with the most left first (`first`). Of more
than a thousand it says that they are that many at the least, `at_least`, and names none. Beside it, `unread_note` says what that means.
Nobody knows whether anything of the type is missing, and the counts are of the records there are: before you say that a total is whole, look
at the documents themselves. A search finds their passages, and the `read` tool gives their pages. A reply that its rows fill has no room for
the ids and the note, and gives the counts of these documents alone.
Every set that a read finds in those Spaces says so, of whatever type that texts fill, for as long as one document there is so: the reach is
the documents that the reader may read in the read's Spaces, or those of them that the read names by their id, their writer, their source or
their day. Of a type left to typed writes alone a set says nothing of it, for no document gives a record of that type any more; the records
that texts gave before the choice may still be short of some, and the set does not say it. Where there is no such document, the reply says
nothing of it either. Nor does it tell of any other that nothing was read of, such as one whose records are still to come or a short memory
for which no type was chosen: Limits says which.
A unit's history lists every statement of it, latest first, a page at a time, each with where it stands today and what closed it; a
cursor taken before the classes moved reads on, and says the unit may have changed.

A search's row is a passage, and it says what displaces it for its reader: where every record the passage rests on stands behind in its
unit, closed by one statement or by several, the latest of those statements; or, where none of its records stands in a unit, a memory
that replaces the passage's own with the mandate; with that statement's own words, and the chain from it to what holds now.
A passage of no record is displaced by a replacement alone.
A row also lists what stands beside its statement in its unit: other values no source orders over it, values never compared, a
challenge to it, and one it makes.
What displaces a row, and what stands beside it, are read under the reader's own rule, whatever the search's filters: a filter by
writer or by source narrows the rows found, not the statements that decide them.
A record stands in front while any one of its fields holds, so a passage whose record was superseded in one field, while another field of
that record still holds, is displaced by nothing. A row, and a record's mark, tell a client no more than this: a client that needs a
field's current value reads the unit with the records tool.

The model that writes an answer is told more. Under each row it reads each value of it that no longer holds, and of which fact, by its type
and its key: with what holds now in its place -- one value, by the statement that first gave it or the one that dates it, and since when
where that statement says so; or several, each by its latest statement, where no source orders them or where they are never compared --,
each with that statement's document, its day and its writer; or with the day the value ended. A value that a correction or a replacement
found wrong, and a plan that another word overtook before its day, are said to have never held, where no other statement of the value did.
The words that displace a row are told of in the same way, every fact they state among them, whether or not another row of it was found.
What they give as what holds is not said again of the row, but where the row's own value never held, or where nobody compared the two.
The rule above decides it, field by field, for the reader and on the day of the request, from every statement that reader may read: the
writers or the source that a request names narrow the rows and the records the model is shown, never what each is judged by. Nothing is
said where nothing was closed: of two sources that disagree, of a challenge without the mandate, of a value planned for a day to come. Of
an occurrence nothing is said either, not even that it was called off: the records tool says it.
An amount, an address or a date of birth that its writer states again in another write takes the place of the earlier one, equal to it or
not: the model is told that nobody compared the two.
The lines that say so take 12,000 characters of a prompt at the most. Past them the rows all stay, and each says, beyond that bound, how
many more of its values no longer hold and the names of their fields, which are not to be given off it but as a line above gives them. A
tool's reply says what no longer holds within its own 12,000 characters: its rows first, each with those names at least, then as much of the
rest as has room; so a list may leave out a row that would fit without them, and says how many it leaves out.
Both prompts tell the model that what holds now is the answer, and that what no longer holds is given only where the question asks what was
or what was said, as the past. The agent of a reasoned answer is told the same by its own searches and by the lists of records it reads. A
unit's history marks each statement whole, for the model as for a client.
