# Everyday tasks

This page covers the tasks an administrator and an agent's developer meet every day, each as the CLI's calls: a Space and the keys of its
agents; a key for each agent, and a type the agents share; the masking profile and the policy of the clear; a document written and deleted;
a conversation read again and deleted; a person erased; a key rotated. Each command is an operation, named after its block, which the SDKs
call by the same name ([The two SDKs](sdks.md)). The commands run in the folder of [Start here](start-here.md), whose manifest names the
project and its Space; in a folder whose manifest names several Spaces, one that takes something away from a Space, or gives or takes a
person's access to it, takes `--space <spaceId>` besides ([The working folder's manifest](cli.md#the-working-folders-manifest)). Each prints
the ids the next one takes, those of this installation and this project. A deletion, an erasure or an access taken away holds for the
installation as it runs. The copies that a server keeps still hold what it took, for their days, and so do the one made before an upgrade
and what going back to that one set aside, until each is removed: going back to a copy brings it back, unless the operator asks it again
before the restored installation opens to its users ([Deletion](deletion.md), [`deploy/README.md`](../../deploy/README.md) sections 6 and
10). Keep the ids of what you delete, erase or revoke, for that operator.

## A Space and the keys of its agents

An agent is an app of the project, and calls with a key of that app: the key names its operations, the Spaces it writes in (its write
cone), those where it also reads what others published (its read cone), and its end, 90 days after its creation unless given ([Projects,
Spaces and keys](spaces-and-keys.md)). The key's secret is shown once, to the file `--out` names or to the keychain, and stored by the
core as its hash alone.

```sh
cd "$HOME/first"
gb --admin spaces create shared
gb --admin apps create writer --kind agent
gb --admin apps create reader --kind agent
mkdir -p -m 700 "$HOME/keys"
gb --admin keys create --app <writer's appId> --spaces <shared spaceId> --operations ingest,search --out "$HOME/keys/writer.env"
gb --admin keys create --app <reader's appId> --spaces <shared spaceId> --read-spaces <shared spaceId> --operations search --out "$HOME/keys/reader.env"
gb --admin keys list
```

The operations are createSpace, createApp, createKey and listKeys. `keys list` gives each key's metadata, never its secret. A key's cones,
operations and levels never change: for another scope, issue another key and revoke the old one (`gb --admin keys revoke --key-id
<keyId>`, revokeKey), which revokes its whole lineage.

## A type the agents share

An administrator declares a type -- its fields, each of a kind, the fields that make a unit's key, and how its statements follow one
another -- and agents write records of it, each held by the masker to the type's contract ([Agents working together](agents-together.md)).
The writer publishes its records to the Space, which the reader's read cone holds:

```sh
gb --admin types declare --name depot_lease --description 'A lease of a depot: who holds it and until when.' \
  --fields '[{"name":"depot","type":"string","description":"The depot leased","required":true},{"name":"tenant","type":"entity","description":"Who holds the lease","required":true},{"name":"ends","type":"date","description":"The day the lease ends","required":false}]' \
  --unit-key depot --subject depot --succession state
printf '%s\n' '[{"depot":"Harbour Road","tenant":"Ostrava Freight","ends":"2030-03-31"}]' > lease.json
GB_CREDENTIALS="$HOME/keys/writer.env" gb memories ingest --space <shared spaceId> --type <typeId>@1 --records lease.json --publish --wait-all
echo '{"type":"depot_lease"}' | GB_CREDENTIALS="$HOME/keys/reader.env" gb tools records --spaces <shared spaceId> --file -
gb types list
```

The operations are declareType, ingestMemory, getJob, toolRecords and listTypes. The write's job ends with its first stage, and its records
are written by its third: `--wait-all` waits for that one, where `--wait` ends with the job and a read right after may find no record yet.
Whoever only reads the Space learns it from the feed: `gb changes --spaces <shared spaceId>` says when the document's stage is 3. The
records answer one row a unit, its key's values and, for each field, what holds by its sources -- their values, their days and who said
them. A record that does not hold to the contract is refused, `records_invalid`, by the path of what is wrong, never by its value; so may be
one that splits a datum between two values, a card's number say (`crossed`): write it whole in one. `gb --admin types state <typeId>
--type-version 1 --state closed` closes the version to new records (closeType).

The documents and the memories of the project fill this type too: a contract that names a depot's tenant gives a record of it. For a type that
typed writes alone are to fill, such as the tickets an app keeps, say so as you declare it, `--typed-writes-only`, or later:

```sh
gb --admin types state <typeId> --typed-writes-only
```

No text gives a record of the type from then on. What a text says of a ticket is still searched, and is recorded under another type, such as
an event; the records that texts gave before stay until their documents are sent again or deleted. Whoever may write in the Space may still
write a record of the type, a person or a second app too: to read one app's alone, name it in `writers`. `--no-typed-writes-only` has texts
fill the type again ([Who fills a type](agents-together.md#who-fills-a-type)).

## The masking profile, and the policy of the clear

The profile says which categories of personal data the masking switches off, eight of which it never does; what a reply then shows is
[Start here](start-here.md#5-a-search-and-its-answer)'s. The policy says, family by family, whether a reply asked in clear may let a value
out, and whether a model may be shown a marked name:

```sh
gb --admin projects update --masking '{"off":["organization"]}'
gb policy get
gb --admin policy set --families '{"AMOUNT":"forbidden"}'
```

The operations are updateProject, getPolicy and putPolicy. A change of the profile masks from the next write on, and answers how many
versions it withheld, which their writers send again. An administrator may change the policy either way; a value leaves in clear only
where every level lets it out ([Masking and the clear](masking.md#who-may-see-what-in-clear)).

## A document written and deleted

A document's pages are a JSON file, and they go one at a time, each sealed alone. There are two ways to send them.

With `--whole`, the pages are one version, which takes the place of the whole document. A reader reads the version before, where there is
one, until all of the new one is written, and then the pages that the file no longer has are gone. This is the way for a document that you
have whole, the first time and at each edition.

Without it, each page is a version of its own, which holds the pages before it and is read once it is written. The pages past the end of a
shorter file stay. This is the way for pages that come over time, or that someone needs before the last one.

The ingest prints the document's `sourceDoc`. Keep it, and put it beside `pages` in the file of the next edition: without it the pages are
a new document's, beside the first one, and nothing gives it back later.

```sh
printf '%s\n' '{"pages":["The depot on Harbour Road opens at six.","Deliveries to the depot need a pass from the depot manager."]}' > depot.json
gb memories ingest --document depot.json --whole --wait-all
gb --admin documents delete --space <spaceId> --document-id <documentId>
```

The operations are ingestMemory, once a page, getJob and deleteDocument. The ingest prints each page with its job and the `documentId` and
`version` it wrote. `--wait-all` follows the version that holds them all, theirs with `--whole` and else the last page's, to the end of its
last stage, and its exit status says how that ended. The pages of one run have one brief, asked for after the last ([How it
works](how-it-works.md#the-ingest-a-write-then-three-stages)).

The CLI keeps the document's plan, each page's ids, until it is whole. After a run cut short the same line, run again, sends the pages
again under their first ids, and skips those its stop says were admitted. With `--whole` it so completes the version that the first run
left open. Until it has, a page of the document sent without `--whole` is refused, `version_open`, and the refusal says which line to run.
Where a newer edition has come meanwhile, or a week has passed with no new page, that version is over: the run stops and says so, and the
same line, run once more, sends the whole file as the newest edition. So does the same line where `--wait` or `--wait-all` says that the
document was refused whole, as where a person was erased while it was sent: nothing of it is written, and the edition before stays.

The deletion takes the document's content and every row built of it in one transaction, gone for every reader at its commit, and retires
every answer that rested on it with the answers after it in its thread; what stays of the document, none of its text, is
[Deletion](deletion.md)'s. Sent again, the document is a new upload, under new ids.

## A conversation read again and deleted

A conversation's thread is read by its author, a page at a time, masked, or in clear where every level lets the values out:

```sh
gb chat history --conversation-id <conversationId>
gb chat history --conversation-id <conversationId> --clear
gb chat delete --space <spaceId> --conversation-id <conversationId>
```

The operations are readMaskedHistory, readHistory and deleteConversation. The deletion takes the thread and the facts its turns
remembered, and retires every answer elsewhere that rested on them ([Deletion](deletion.md)). One turn of a conversation that still lives
is deleted alone, its place kept empty: `gb chat delete --space <spaceId> --conversation-id <conversationId> --message <messageId>`, the
`message` its turn answered with.

## A person erased

An administrator proposes the erasure from one of the person's identities in this project -- the 16 hexadecimal digits of a tag,
`[PERSON_<identity>]` --, then confirms, at the proposal's generation, the ids among its candidates that are that person's; the worker
takes the erasure in nine steps ([Deletion](deletion.md)):

```sh
gb erasures propose <identity>
gb --admin erasures confirm <identity> --generation <generation> --identities <identity>
gb erasures get <erasureId>
gb erasures recipients <erasureId>
gb erasures list --state confirmed,erasing
```

The operations are proposeErasure, confirmErasure, getErasure, getErasureRecipients and listErasures. The proposal lists its `candidates`,
the identities that may be the person's, each with a masked passage it stands in or `null` where none is read, and says `truncated` where it
holds not all of them; it writes nothing. Each candidate says why it is listed, in its `relation`: `class`, an identity an administrator's
links reach from the person's; `step`, one the identity step linked to their class, a model's reading no administrator made; `url`, a
writing inside a page's URL that stands for one of them; `seen`, an identifier, a domain, an e-mail address or a phone a write holds beside
one of them; `unlinked`, an identity the step read beside theirs and did not link, a name of theirs its judge scored below the threshold or
another entity's. Nothing is erased unless the confirmation names it. Where the list is cut, the person's class comes first, then the step's
links, then the writings, the values and the identities unlinked. The confirmation takes the ids you have checked are the person's, the one
the proposal started from always among them: the example confirms that one alone. `erasures get` answers the record's state and steps until
its state is `erased`; `recipients`, the destinations a release showed the person's names to, for whoever erases them to decide whom to
tell; and `list`, the project's erasures, each by its id, its state and its instants and never by whom it is of: here those not finished,
and with no `--state` all of them.

## A key rotated

The key's holder rotates it once, while it lives: a new key of the same app, cones, operations and levels, which the command names unchanged
-- its read cone without a Space gone since, whose places the answer's `readSpacesDropped` gives --, its secret to a new file. The old one
ends at once, or `--overlap-seconds` later, a day at the most and never past its own end. A write the old key queued commits only while that
key still holds, whatever its heir: let its jobs end, or give the overlap their time, before it ends. The pages of a document sent whole
wait for the last one: send it before the old key ends, or `gb`, run again with the new one, sends every page again.

```sh
gb --admin keys create --replaces <writer's keyId> --app <writer's appId> --spaces <shared spaceId> --operations ingest,search \
  --out "$HOME/keys/writer-2.env"
gb --admin keys get --key-id <writer's keyId>
```

The operations are createKey, with `replaces`, and getKey. The new key answers the old one in `replaces` and shares its `lineageId`, by
which it reads the old one's jobs; with no overlap, as here, the old one's `expiresAt` is the rotation's instant. A key held by another
administrator is adopted instead, `gb --admin keys adopt <keyId>` (adoptKey): a new key in the adopter's custody, its end the old one's,
and the old one revoked at once, with the writes it still queued.
