# Masking and the clear

This page covers what the masker hides and how; the identities it gives names; a project's choice of the categories it leaves in clear;
who may see a value in clear; and the release, by which a model is shown names in clear. Why the masker is a service of its own is
[Founding choices and the security model](security-model.md).

## What the masker hides

The masker's profile names thirty categories of personal data: persons, usernames, organizations, countries, regions, cities, sites, streets,
postcodes, e-mail addresses, phones, domains, IP addresses, dates of birth, personal dates, ages, amounts, cards, bank accounts, IBANs,
bank codes, national identifiers, tax identifiers, passports, driving licences, case numbers, invoice numbers, customer numbers, cheque
numbers and other such numbers.
At this version its readers read twenty-four of them. Six are offered without a reader in this version, by the names a profile gives
them: `personal_date`, `case_number`, `invoice_number`, `customer_number`, `cheque_number` and `other_reference`. No rule and no model
reads them: such a value is masked only where another reading takes it -- as a bank account number, say -- and stays in clear otherwise,
whatever the profile; a profile may still name them, and is stamped so.
Every text of the memory a client sends is masked before the core reads it: a document's pages, a memory, a turn of the chat, a
search's question, a tool's call.
The names given to a project, a Space, an app or a key, and a Space's description, are not: the core keeps them as written.

Each value found of a category the project masks is replaced by a tag:
- **A name or an identifier** -- a person, an organization, a place, an e-mail address, a phone, an identifier, a domain -- takes a tag
  of its identity, `[PERSON_` and 16 hexadecimal digits `]` for a person, the same tag wherever the project's texts write the name alike
  and read it as one kind: [the limits](limits.md#identities-one-for-two-and-two-for-one) say where one person or organization takes two
  tags, and two take one, and [which kind a name keeps](limits.md#what-is-masked-that-names-no-one-or-as-another-kind).
- **An amount, an address or a date of birth** takes a counted tag, `[AMOUNT_` 16 hexadecimal digits `_` a number `]`: the digits name the
  write it was masked in, the number counts the values in that write, and the value itself is sealed in that write's dictionary, which only
  the masker opens.
- **A card** is written `[CARD_*1234]`, its last four digits kept.
- **A name or an identifier longer than 1,024 bytes** is written `[REDACTED]`; an amount, an address or a date of birth keeps its counted
  tag at any length, its value sealed only up to 64 bytes, 128 for an address.

The masker finds them two ways: rules, for closed forms -- e-mail addresses, domains, the IBANs of every country that issues one, bank
codes and account numbers, cards, amounts, IP addresses, and the United States' Social Security numbers and the United Kingdom's National
Insurance and VAT numbers, by their shape and check --; and a named-entity model, read over the text in windows, which reads names and
most other categories, and alone reads phones, streets, postcodes, whole addresses, dates of birth, ages, usernames, passports and
driving licences. A question, a turn of the chat and a tool's words are read, besides, by the tags that the stores hold
([Limits](limits.md#search-answers-and-days)).
A bank code, a routing number, a sort code or an account number is read by its rule only where an English label names it; another
country's national or tax identifier, or a number labelled in another language, is masked only where the model reads it
([Limits](limits.md#numbers-amounts-dates-and-identifiers)).
Then the project's profile decides what of it is masked, and each name and value is given its tag.
The model alone reads a text in pieces of it: windows of at most 3,000 units and 2,304 of its tokens, overlapping, and, read again alone,
stretches of it -- a name's words, those of a link or of a card with no number, a label and its number, a container the profile leaves in
clear --, each within 8,192 of its tokens, a longer one not read again. Everything else reads the text whole, a page to its 20,000 units:
the rules, a name carried to its other occurrences written with a capital or in a script with no capitals, a value's copies, the identities
and their partial names, and the tags, so that a page past the model's tokens is masked as any page.
A typed write's records are read together, each value with the ones beside it, and a new value of their key is then written one way in all
of them ([What holds now](what-holds-now.md#a-records-unit)).
A text that holds a literal looking like a tag is escaped first, so that no writer can forge one.
A write may carry tags copied from a masked read, of its own Space or another's: a tag written in the form a masked read writes it is a
copy, not a literal, and the masker puts in its place the value its writer reads in clear, which the Space written in masks as its own.
A write copies 64 different tags at most, its content and its records together, whichever its door.
The SDKs declare a write's copied tags themselves, and refuse a write past them before any request.
A tag its writer reads in clear nowhere is refused, `400 tag_not_readable` -- a card's, one of a family its levels keep masked, or one no
source it reads holds --: write the value instead.
A source counts only where a read naming its Space would be admitted: in a Space its writer may read -- a person by a membership or the
project's administration, a key by its cones, its write cone alone in an end user's name --, never in a deleted one, from its deletion's
commit ([Deletion](deletion.md#a-space-and-a-project)); a key that may neither search nor chat reads none.
A copied value that cannot be told apart where it stands is refused, `400 copy_not_masked` -- one glued to another copied value, or read
inside a longer value of its kind --: write it apart, or write the value.
The REST edge and the hosted MCP read copied tags the same way ([Agents working together](agents-together.md)), and refuse a write past the
64, `body_too_large` -- `413` at the REST edge, in the tool's result at the hosted MCP --, its `detail` the bound and what to do with the
others: write their values, or copy them into another write.
What a model writes from masked text -- a brief, a record, an answer -- is masked as its source was: a value it copied keeps the source's
tag.
[Limits](limits.md) says what the masking misses.

## Identities

A name's identity is its canonical form in the project: the names of persons, organizations and places are one class, so that a name the
model reads as a person in one text and as a company in another is one identity, but where the two kinds write it in two canonical forms
([the forms](../architecture/formats/tags.md#the-canonical-of-a-name)): `Dr Jane Smith`, whose title a person's leaves out.
In one text -- a page, a memory, a turn --, a partial name -- a first name, a surname, a titled surname, an initial and a surname --
takes the identity of a full name the text wrote before it first wrote that part, where one full name alone has that part and no veto
keeps the two apart; a word alone is read as a first name where it is a common one, else as a surname
([Limits](limits.md#identities-one-for-two-and-two-for-one) names the lists). A part two full names share keeps an identity of its own.
In a turn, a partial name no full name of its text has takes the identity of the one person of the conversation's last messages whose
name has that part, where there is one alone; a first name or surname of fewer than three characters, such as "Li" or "Wu", takes none
from the conversation ([Limits](limits.md#the-chat)).
Across pages, the identity step joins the forms of one entity into a class: a judge model, run inside the masker, reads two names with
the passages they stand in and says how likely they are one, and the step publishes the project's classes as a generation. Where the
judge does not take two names for one and only their writing parts them (`S.r.l.` and `SRL`), or, between two organizations, words that
one of them leaves out at an end (`Ltd`), it is asked again, told what parts them and that a writing, an article or a legal form alone
makes no other thing; it still decides by the passages, and is told nothing of two names that one of them shows side by side, nor of two
persons' that a space between words alone parts, who may be two. A project whose inputs to the step pass 256 MiB, name more than 20,000
identities of names, or hold an item longer than one call to the masker carries, gets no new generation from the step while they do; an
administrator's link, veto or removal from a class, and an erasure, still publish one.
The step never makes one person of two persons' full names that share no word: it reads them as apart without asking the judge, and only
an administrator's link joins them ([Limits](limits.md#identities-one-for-two-and-two-for-one)).
A search for a name reads every identity of its class, and a model that writes an answer is told which of the tags it is shown are one,
but in a request that marks a name to be shown to it in clear.
An administrator may say that two identities are one, a link that holds against the judge; that two are not, a veto no class crosses; or
take identities out of a class. Past 2,048 vetoes in a project, a masking carries none and keeps every two names apart instead: a partial
name then takes no full name's identity.
A veto holds for the maskings after it: a partial name a page's masking joined to a full name before it keeps the tag it took. A page
masked before a veto that names one of its identities, whose first stage has not run, ends refused, `masked_before_a_veto`, since the core
holds no clear text to mask it again: its client sends it again, and its masking then honors the veto. The clients do not send it again
by themselves.
An administrator lists the project's identities a page at a time, up to 100 a page, each with its type, its class at the current
generation and how many documents, passages and writings name it; asked in clear, each also shows its forms. A list asked in clear may
also hold up to 100 pairs of names the judge is unsure of: pairs whose score is above the threshold minus 0.1 and at most the threshold
plus 0.1, 0.1 being the step of the grid the threshold is calibrated on, the nearest the threshold first. Pairs an administrator linked or
vetoed are left out, so a link or a veto takes a pair off the list ([Calling the CLI from a program](cli-from-a-program.md)).
Each link, veto or removal publishes a generation and asks an identity step, which publishes the next one whatever it finds: so an
operation that names the generation the last answer gave may be refused, `generation_moved`, and is sent again once the classes are read
again.
A step publishes past documents added while it computes, but a document it read that is received again or deleted, or an administrator's
input made meanwhile, puts it back: under a steady flow of new versions of the documents it read, or of operations, no new generation is
published until the flow stops.
A person may ask the administrators for a veto between two identities.

## A project's profile

A project's administrators may leave categories in clear, by its masking profile.
Eight never are, the floor: cards, bank accounts, IBANs, bank codes, national identifiers, tax identifiers, passports and driving
licences.
An address is masked whole while every part of it is, else part by part.
Leaving a category in clear releases a name a write reads only as that category, unless the write receives it among the names the project
masked before ([Limits](limits.md#identities-one-for-two-and-two-for-one) says which it receives): such a name stays masked, under the type
it was saved with, wherever the write reads it as a name, whatever the profile then leaves in clear.
Each masking reads the profile at its request and stamps the profile's version on what it masked.
A change of the profile that masks again a category a version left in clear withholds that version, whether a reader of the masker reads
that category or not: no reader reads it and no model is sent it, until a version masked under the new profile replaces it. The change
answers how many versions it withheld, not which. A page masked under the weaker profile that the first stage has not built yet ends
refused, `masked_under_a_weaker_profile`, to be sent again. Every answer that rested on a version it withholds, or on an earlier one of the
same document, is retired, with the later answers of its thread, a note in the place of each saying that a source it rested on is withheld
by the project's masking profile, while the turns of a conversation stay as they were masked.
Each change of the profile writes its audit line, kept as long as the project.

## Who may see what in clear

Every reply is masked unless its request asks for the clear.
Asked in clear, each family of tags leaves in clear only where every level allows it: the project's switch for that family, the key's
issuer, the key's app, and, for an MCP host, the administrators' approval of that host; any one of them forbidding it keeps the family
masked, and the reply says why. Every level allows it unless an administrator forbids it, but two that start closed: a key's read
cone, and an MCP host no administrator approved.
A name leaves only where the family its tag writes and the one its project holds it under both do: a statement's line, read before the
contract that says what a shop is, may keep the shop's name under a place's tag
([Limits](limits.md#what-is-masked-that-names-no-one-or-as-another-kind)). A name that only such a line has given yet leaves only where the
three families of names do.
A key reads the rows others published in its read cone in clear only where its issuer gave that cone the clear. Without it each tag of
theirs stays a tag, `not_held`, whether or not a value stands behind it, so that the key does not learn which; `gb auth status` tells a key
its cone's level, `readClear`.
The levels are read again by the statement that reads the rows: a key revoked meanwhile is answered nothing in clear, and so is a person who
is no longer a member of one of the request's Spaces and does not administer the project ([Limits](limits.md#access)).
An answer asked in clear is rendered from what its reader still reads once its model has answered. A row out of the reader's reach by
then gives nothing in clear: a row whose document was deleted, whose page a new version replaced while the model ran, or that the
answer's reads saw at two versions. What of the answer depends on such a row stays a tag, `not_held`, even where a page holds the value.
Asked again, the answer reads the version that stands.
An operation that cannot render answers masked, even where the clear is asked and allowed, and says so: of the tools opened to agents
outside the product, the computation renders its result in clear, `read` a page of a document, its brief with its first page,
`records` the records of a type or the lines of the tables, and `unit_history` a unit's statements; `entity` and `record_search`
answer masked. A row replaced, deleted or unpublished while it is read keeps its tags, `not_held`.

The masker renders the values: at the edge, in its own TLS; on the sealed path, encrypted for the client's reply key, which the core relays
and cannot open.
Each tag of a row is rendered beside its value, or beside why it stays a tag: an amount, an address or a date of birth by the write it was
masked in; a name or an identifier by the first spelling of its identity the row's write holds, else the first that another write the reply
reads in clear in the same Space holds, so that one identity written two ways may be shown one way; a card by its last four digits.
A value standing beside a row is rendered so by its record's own write, and an amount, an address or a date of birth by the page the record
rests on too: such a tag that the record copied from another passage of its section, or from its brief, stays a tag, `not_held`. A name or
an identifier that an answer gives off what holds now in the place of a row's value ([What holds
now](what-holds-now.md#what-a-reader-is-shown)) is rendered by the write of the record that states it.
Whoever wrote them, they are rendered so where the search names writers or a source, which narrow the rows it finds.
Each request served in clear writes a line of the project's audit, with what it served counted.
A change of an exit switch or of an MCP host's approval writes its audit line with the state before and after, kept as long as the
project. An app's change of level writes `app_updated`, which names the act and neither level, kept a year; an app's removal keeps the
level and approval it had in its line `app_deleted`, as long as the project. A key's levels are set at its issue and kept by its rotation.

## The release: names shown to a model

A search, or a turn, that asks for an answer in clear may mark up to eight names, each once, that its answer's model is shown in clear at
its last step; a name the masker reads as a card, an amount or another identifier, or one with no letter, is refused.
Only the names of persons, organizations and places may be released, and only where the project's switch releases that family, which it
does not until an administrator says so, and where the deployment configures the model that sees them. A name whose tag writes another family
than its project holds it under is released where both are, and one that only a card's line has given yet where the three are.
A mark is shown only as the name of a tag the prompt holds, of a family released: a mark that matches none goes unused, and where none
matches, no name is released.
The marked names never reach the core, which reads their tags; what the model writes passes the core sealed, and reaches the asker as it
wrote it, where it passes the masker's checks of an answer.
Each release writes a line of the release audit: to whom it was served, when, which tags, toward which destination, never a value.
Where the release's model cannot answer -- it does not know, refuses, fails, runs out of its time, writes no answer of its form or one
past 8,192 bytes, or at the direct answer leaves part of the question --, the request reads on masked and every mark is reported unused
(`marksUnused`). At the direct answer, no masked direct answer is asked: the agent reads on, and what that model found of the question,
where it found part of it, reaches the asker beside the agent's answer (`releasedPart`); where the agent asked for the release, its next
step is its last.
Where the call between the core and the masker fails -- the masker out of reach or refusing the call, or the request's time spent before
it --, the request fails with that refusal and answers no rows either; the audit lines written before it stand.
