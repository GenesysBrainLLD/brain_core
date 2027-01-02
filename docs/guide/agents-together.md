# Agents working together

This page first follows two agents that hand a ticket to each other, step by step. Then it covers what lets agents work on one memory: the
types they share, and who fills each; the typed writes that put records of those types into it; the feed that tells each agent what
changed; and what an agent's text does to what the chat's model remembers. An agent is an app of the project calling with its keys
([Projects, Spaces and keys](spaces-and-keys.md)).

## Two agents and one ticket, step by step

A person writes customers' messages in a Space, `inbox`. Two agents work in another Space, `tickets`. The triage agent reads the inbox
and opens a card for each ticket. The resolver answers the ticket and updates its card.

The commands are the CLI's ([The CLI](cli.md)), run in a folder whose manifest names the project (`gb init`). The person runs them signed
in; each agent runs them as a user of its own, with its key's file in `GB_CREDENTIALS`. An agent that runs as the person can act with
whatever the person's keychain keeps, the administrator's session among it for the 15 minutes after a `gb --admin` signs in, and nothing
opens: a person whose agents share their user keeps none, with a profile made with `--no-keep` ([The
CLI](cli.md#signing-in-and-the-administrators-session)). `$INBOX`, `$TICKETS`, `$TRIAGE`, `$RESOLVER` and `$TICKET` stand for the ids that
the commands which made them answered. The outputs are the product's, cut to what each step reads; a unit's front, which the records tool
answers as JSON, is shown as each field's values and who said them.

### 1. The type they share

An administrator declares it. Its key is the ticket's reference, so every card of one ticket is one unit. Under `state`, a later value
takes the place of an earlier one ([What holds now](what-holds-now.md)). `--typed-writes-only` leaves the type to typed writes, the agents'
cards: the customers' messages are texts of the same project, and one that says where a ticket stands would otherwise give a record of the
type too, beside the cards ([Who fills a type](#who-fills-a-type)).

```sh
gb --admin types declare --name ticket \
  --description 'A support ticket: where it stands, how urgent it is, and who opened it.' \
  --fields '[{"name":"ticket","type":"identifier","description":"The ticket reference","required":true},
    {"name":"status","type":"string","description":"Where the ticket stands: open, answered or closed","required":true},
    {"name":"severity","type":"string","description":"How urgent the ticket is","required":false,"default":"normal"},
    {"name":"customer","type":"entity","description":"Who opened the ticket","required":false}]' \
  --unit-key ticket --subject ticket --succession state --typed-writes-only
```

```json
{"typeId":"typ_eb864a10248ec34876cb6f43","name":"ticket","version":1,"origin":"declared","state":"open","typedWritesOnly":true, ...}
```

### 2. An app and a key for each agent

```sh
gb --admin apps create triage --kind agent
gb --admin apps create resolver --kind agent
gb --admin keys create --app $TRIAGE --spaces $TICKETS --read-spaces $INBOX,$TICKETS --operations ingest,search --out triage.env
gb --admin keys create --app $RESOLVER --spaces $TICKETS --read-spaces $TICKETS --operations ingest,search --out resolver.env
```

A key writes in its `--spaces`. It reads what others published in its `--read-spaces`, its read cone. A new key reads its read cone
masked:

```json
{"keyId":"key_69574873a1c27c751bd1177e", ... "spaces":["space_f30a03733930ebc152db7fe4"],
 "readSpaces":["space_d6317b40c1e54801c2280f7a","space_f30a03733930ebc152db7fe4"],"operations":["ingest","search"],
 "clear":"on_request","readClear":"forbidden", ...}
```

### 3. A message arrives

The person writes it in the inbox and publishes it, so that the inbox's readers read it. Each card below is published too, so that the
other agent reads it.

```sh
gb memories ingest --space $INBOX --content 'Halvard Quensel opened ticket LB-1042: the nightly export to the archive has failed since Monday with error 17. He asks for a fix this week.' --publish --wait
```

`--wait` follows the write's job to its end: once it has succeeded, its passages are searched. The cards below are followed with
`--wait-all`, to the end of their last stage: the records tool reads what that stage writes.

The triage reads it with a search. The name comes as a tag:

```sh
echo 'Which ticket did the customer open, and what fails?' | GB_CREDENTIALS=triage.env gb search --spaces $INBOX --file - --want rows
```

```json
{"data":[{ ... "text":"[PERSON_1c5069b36343016c] opened ticket LB-1042: the nightly export to the archive has failed since Monday with error 17. He asks for a fix this week.", ...
```

### 4. A tag its writer cannot read is refused

The triage writes a card, the customer's tag copied from the row:

```sh
printf '%s\n' '[{"ticket":"LB-1042","status":"open","severity":"high","customer":"[PERSON_1c5069b36343016c]"}]' > triage-card.json
GB_CREDENTIALS=triage.env gb memories ingest --space $TICKETS --type $TICKET@1 --records triage-card.json --publish --wait-all
```

```text
gb: tag_not_readable: A write holds a tag its writer reads in clear nowhere: write the value
gb: issue: body /records/0/customer: copied_tag
gb: to report it, this request's id: req_8c1f20b7e4d95a3c6f01e2ab
gb: next step: Write the value itself in place of the tag: its writer reads that tag in clear nowhere.
```

A write may hold a tag copied from a read only where its writer may read that tag in clear. This key reads the inbox masked, so it may
not. Nor can the triage write the value: it never read it.

The key to give it is one whose read cone its issuer opened to the clear: `--read-clear on_request`. A key's cones never change, so it
is a new key, and the old one is revoked (`gb --admin keys revoke`):

```sh
gb --admin keys create --app $TRIAGE --spaces $TICKETS --read-spaces $INBOX,$TICKETS --read-clear on_request --operations ingest,search --out triage-clear.env
```

```json
{"keyId":"key_bfa0c1f1806bdc168673f30a", ... "clear":"on_request","readClear":"on_request", ...}
```

The same card is then written with it (`GB_CREDENTIALS=triage-clear.env`). The masker puts the value in the tag's place and masks it
again, as the card's own: the card holds the same tag.

```json
{"jobId":"job_784902b7e0b34429c8ca1995c66fa133","kind":"ingest","state":"succeeded", ... "documentId":"doc_d5323baf060a4bfc19d29e43845eeb99","version":1,"laterStages":[ ... ]}
```

That key also lets the triage ask for the names of its read cone in clear (step 10). Give it to an agent that may read them.

### 5. The resolver follows the feed

```sh
GB_CREDENTIALS=resolver.env gb changes --spaces $TICKETS
```

```json
{"items":[{"documentId":"doc_d5323baf060a4bfc19d29e43845eeb99", ... "version":1,"stage":3,"change":"stage", ...
  "writer":"app_da8cafb9355f0474c83b33cc","source":"said", ... "typeIds":["typ_eb864a10248ec34876cb6f43"],"replaces":null}],
 "cursor":"gbfc1....","nextPollMs":2000, ... "reread":false,"fromStart":true}
```

The feed says what changed, never what it holds. The resolver keeps the cursor for its next poll. It reads the card's unit with the
records tool:

```sh
echo '{"type":"ticket"}' | GB_CREDENTIALS=resolver.env gb tools records --spaces $TICKETS --file -
```

The unit is `{"ticket":"LB-1042"}`. Its front, each value said by the triage: customer `[PERSON_1c5069b36343016c]`, severity `high`,
status `open`.

### 6. A card beside another

The resolver answers the customer and writes its card:

```sh
printf '%s\n' '[{"ticket":"LB-1042","status":"answered"}]' > resolver-card.json
GB_CREDENTIALS=resolver.env gb memories ingest --space $TICKETS --type $TICKET@1 --records resolver-card.json --publish --wait-all
```

Read again with the records tool, the front now holds two values in two fields, the latest first:

```text
severity  "normal" (the resolver's), "high" (the triage's)
status    "answered" (the resolver's), "open" (the triage's)
"undecided":["severity","status"]
```

Two things happened:
- The resolver left the severity out, so its card took the default, `normal`. A field left out takes its default: a card that means
  "unchanged" states the value again.
- Neither card closed the other. A statement closes another writer's only with the mandate over it. Without the mandate, the later one
  stands beside the earlier one as a challenge, and both hold.

### 7. The mandate: a closing grant

A writer has the mandate over a statement:
- where it wrote that statement itself;
- where it writes under the project's administration;
- where the type was declared with `--common-order`, so that any writer's dated change of its facts holds;
- where a closing grant names both writers -- apps, or keys by their lineage --, for the type or for one Space.

An administrator gives the two apps a grant for the type:

```sh
gb --admin closing-grants create --writers $TRIAGE,$RESOLVER --type-id $TICKET
```

```json
{"grantId":"grt_88180dac42a71f67d9467b33","writers":["app_da8cafb9355f0474c83b33cc","app_83f523ca64bcb1e8c32cbac2"],
 "typeId":"typ_eb864a10248ec34876cb6f43","spaceId":null, ...}
```

The feed does not show a grant. The resolver's next poll:

```json
{"items":[],"cursor":"gbfc1....","nextPollMs":2000,"truncated":false,"narrowed":false,"reread":false,"fromStart":false}
```

So after a grant is given or deleted (`gb --admin closing-grants delete`), an agent reads again the units it follows.

Here the front has not changed: both values, `undecided`. Both cards were written on one day, and a day orders nothing within itself.

### 8. Two writes of one day: `replaces`

A card that closes one written on the same day -- or in another zone -- names it in `replaces`, with the version it read; a version that
moved since is refused, `replaces_version_moved`. The resolver writes its card again, the severity stated:

```sh
printf '%s\n' '[{"ticket":"LB-1042","status":"answered","severity":"high"}]' > resolver-card-2.json
GB_CREDENTIALS=resolver.env gb memories ingest --space $TICKETS --type $TICKET@1 --records resolver-card-2.json --publish \
  --replaces '{"document":"doc_d5323baf060a4bfc19d29e43845eeb99","version":1,"because":"changed"}' --wait-all
```

Read again with the records tool, the front holds one value in each field, the resolver's, and the triage's card stands behind it:

```text
severity  "high" (the resolver's)
status    "answered" (the resolver's)
"earlier":{"count":1, ...}
```

With the mandate, a replacement closes the memory it names, whatever the days. Without it, it stands beside that memory as a challenge.
The resolver's own `normal` is closed too, by the same writer's later word. In the feed, the new card's item names the memory it
replaces.

The customer is gone from the front. A replacement replaces a memory whole: a memory of two facts loses both, and a caller that keeps
one writes it again.

### 9. Stating again what stays

The resolver writes one more card, with the customer. It copies the tag, so its key too must read its read cone in clear: a new key,
its old one revoked.

```sh
gb --admin keys create --app $RESOLVER --spaces $TICKETS --read-spaces $TICKETS --read-clear on_request --operations ingest,search --out resolver-clear.env
printf '%s\n' '[{"ticket":"LB-1042","status":"answered","severity":"high","customer":"[PERSON_1c5069b36343016c]"}]' > resolver-card-3.json
GB_CREDENTIALS=resolver-clear.env gb memories ingest --space $TICKETS --type $TICKET@1 --records resolver-card-3.json --publish --wait-all
```

The front: customer `[PERSON_1c5069b36343016c]`, severity `high`, status `answered`, each the resolver's.

### 10. Which replies come in clear

A reply asked in clear is in clear only where every level allows it ([Masking and the clear](masking.md#who-may-see-what-in-clear)).
And only some operations render one: the search, a chat's turn, a conversation's history read in clear, an administrator's list of
identities, and the computation (`gb tools private`). The other tools -- `read`, `records`, `record-search`, `entity`, `unit-history` --
answer masked, and say so:

```sh
echo '{"type":"ticket"}' | GB_CREDENTIALS=resolver-clear.env gb tools records --spaces $TICKETS --file - --consent clear
```

```json
"presentation":{"requested":"app_encrypted.v1","effective":"masked","degradedReason":"MODE_UNSUPPORTED", ...}
```

A search asked in clear keeps each text masked and puts its values beside it:

```sh
echo 'What is the status of ticket LB-1042, and who opened it?' | GB_CREDENTIALS=resolver-clear.env gb search --spaces $TICKETS --file - --want answer --consent clear
```

```json
{"data":[{"documentId":"doc_d5323baf060a4bfc19d29e43845eeb99", ...
   "text":"ticket 1\nticket: LB-1042\nstatus: open\nseverity: high\ncustomer: [PERSON_1c5069b36343016c]", ...
   "displaced":{"by":"doc_1c29a7e44d1e94ad434aed1c4d7eb69f","day":"2026-12-20","writer":"app_83f523ca64bcb1e8c32cbac2",
                "now":"ticket 1\nticket: LB-1042\nstatus: answered\nseverity: high"}, ...
   "values":[{"tag":"[PERSON_1c5069b36343016c]","value":"Halvard Quensel"}], ...}, ...],
 "answer":{"want":"answer","text":"As of 2026-12-21, ticket LB-1042 is marked “answered.” It was opened by [PERSON_1c5069b36343016c].", ...
   "values":[{"tag":"[PERSON_1c5069b36343016c]","value":"Halvard Quensel"}]}}
```

The triage's card is shown displaced by the resolver's.

### 11. Making a masked text readable

A program puts the values in place with the SDK's `shownText(text, values)` (`shown_text` in Python). For a text of its own -- a value
the records tool answered masked -- `render(text, received)` finds the values that the results it already received carry, with no
request ([The two SDKs](sdks.md)):

```ts
const found = await client.search({ projectId, spaces, question: 'Who opened ticket LB-1042?', want: 'rows', consent: { mode: 'clear' } });
shownText(found.data[0].text, found.data[0].values);
// 'ticket 1\nticket: LB-1042\nstatus: open\nseverity: high\ncustomer: Halvard Quensel'

const board = await client.toolRecords({ projectId, spaces, type: 'ticket' });
const customer = board.data.rows[0].front.customer[0].value;   // '[PERSON_1c5069b36343016c]'
render(customer, [found]);                                      // [{ tag: '[PERSON_1c5069b36343016c]', value: 'Halvard Quensel' }]
shownText(customer, render(customer, [found]));                 // 'Halvard Quensel'
```

A tag that none of those results holds is `not_held`, and `shownText` writes it followed by "(not available in this search)".

## The types they share

A project has one catalog of types. Its list, `listTypes`, is read by a member by a data session and by a key that may `search`, each
admitted to one of its Spaces at least; a key that may not search lists none of it, and a chat's context shows it each type it
reads a record of, by its card -- who created it, its records, its fields --, no version.
A type has versions, and a version says: its fields, each of one of eight kinds -- a string, a number, a date, an entity, an amount, an
identifier, a boolean, a list --, whether a record must state it, and its default; the fields that make a unit's key; how its statements
follow one another; which fields hold a person's values; where a record's period comes from; and whether any writer's dated change of
its facts holds.
A type keeps its id across its versions and its renames; a record names the version it was written under.

The catalog grows three ways. It starts from ten built-in types aligned to schema.org: a fact of an organization, a role, an event, a
measurement, a sum of money, a product, a requirement, an agreement, a contact point, a finding. The schema step reads them beside the
catalog's own; each enters the project's stored catalog, as a standard type, with the third stage of its first document that is not a
typed write, so that a new project's list may hold none.
A document's schema step may create a type where none fits, at most 20 for one writer's documents; past that bound the step uses the
catalog's types alone. A document's records are written under six types at the most, used and created together.
And an administrator declares a type, or a type's next version, and closes a version to new records or opens it again; a closed
version's records stay.
A declaration whose contract the catalog's rule refuses is refused before any statement, `400 invalid_request`: its issue,
`contract_fault`, names the member of the first part that fails -- `fields`, `personalValues`, `period`, `succession`, `unitKey`,
`subject` or `reference` --, and its `detail` says what that whole part requires, in the rule's words. A unit's key, for one, holds no
field of the type amount, number or boolean, and, for a type whose succession is `state`, one field at least, none of them a list or a
day its period names.
A next version keeps the one before as it was -- its fields, its key, its description and the rest, but where it adopts a type a schema
step created, whether any writer's dated change holds -- and may add only optional fields with a default. No declaration takes a
built-in type's name, whether or not the catalog holds that type yet: a new type under it is refused, and so is a version of a type
stored under it. Where the document a schema step created a type for is deleted, the versions the schema step created go where no record
names them; a version an administrator declared under that type's id stays as declared, with its texts, whatever records name it
([Deletion](deletion.md)).
A type's texts -- its names, its descriptions, its fields' defaults -- reach the core in clear and are masked at its declaration: one in
which the masker finds a value it masks or a name it reads, masked or left in clear, or that holds a tag or a key, is refused, `422
type_holds_data`; so a type should hold no personal data.
A model may read a common word as a name, a helpdesk as an organization. So each issue says what the words were read as -- a person's name,
an organization's, a card's number -- and where they stand: `position`, the first of them, and in the message the one after the last, both
in code points of the text at `path`, counted from 0, as `text[from:to]` cuts it in Python and `Array.from(text).slice(from, to)` in
JavaScript. Of a name or a number, which is whole what was read, it says the path alone. The refusal never holds the words: `gb` prints them
beside it, from what it sent. Write them otherwise, and declare the type again.
Its name and its fields' names stand in clear beside its records, for everybody who reads the project and for the model that answers: they
name a kind of thing, `lease` or `tenant`, never a person.
The catalog's list says of each version its origin -- standard, created by a schema step, or declared --, its state, its creator -- a
writer's class for a type a schema step created, `administrator` for a declared one, none for a standard one --, and that typed writes alone
fill its type, where they do.
The direct answer's model is told to leave a question on the types -- which there are, their versions, where each came from, who created
it -- to the agent. Where the asker may list the catalog, the agent's first context lists its versions, each as that list says it: every
version of a type the asker reads a record of and of a type no schema step created, built-in or declared, the first 40 by their types'
names and numbers, with how many the catalog holds. An answer resting on that list is partial where it leaves out a version, and is
retired where a deletion or an erasure takes or rewrites a version it rests on. An asker who may not list the catalog is shown no version
and no answer of its rests on one; an answer resting on a version is shown again -- on a page of its thread, in a later turn's prompt --
to a reader who may list the catalog alone, another reading a note in its place, and a released answer whose candidates hold a version
its note alone. The prompts tell the model that a record's writer is not who created its type: what it answers is its reading.

### Who fills a type

The records of a type come from two places. An app, or a person, writes them, as typed writes. And the third stage of a text reads them out
of it: of a document, of a memory, of what a turn of the chat had remembered. Its model chooses among the types of the catalog, those that an
administrator declared among them.

Whoever declares a type chooses whether texts fill it too:

- **A ticket, which an app keeps.** The app writes where each ticket stands. A note that says "[LB-1042] is waiting for a patch" would give a
  record of its own, and whoever asks where the ticket stands would be told `waiting`, by the note, and `open`, by the app: two sources that
  disagree, and both stand ([What holds now](what-holds-now.md#the-rule)). Left to typed writes alone, the type holds what was written under
  it, and nothing that a note says.
- **A contract, in a law firm's project.** The documents are there to fill it. Declared with no word of it, a type is filled by texts too,
  beside what a program writes.

```sh
gb --admin types declare --name support_ticket ... --typed-writes-only
gb --admin types state <typeId> --typed-writes-only
gb --admin types state <typeId> --no-typed-writes-only
```

The first declares a type so; the others change it later, either way, with no new version of its contract. In a program it is
`typedWritesOnly`, true or false, of `declareType` and of `closeType`. The choice is the type's, the same for all its versions, and each
change of it has its line in the audit log:

- **A declaration that gives the choice sets it, whatever stood before**, one made again too, which is answered 200 and makes no new version.
  So an app that declares its type at each start, and gives the choice each time, undoes what an administrator chose meanwhile. Leave it out
  of that declaration, and make the choice once, with `gb --admin types state`: a declaration, or a next version, that says nothing keeps
  what stands, and a new type is filled by texts until somebody chooses otherwise.
- **To open a version and to give a type back to texts are two things.** `--type-version <n> --state open` does the first, and a type left to
  typed writes stays so; `--no-typed-writes-only` does the second.
- **A type that a document's schema step created is adopted first**: an administrator declares its next version, `--type-id` in the place of
  `--name`, and may give the choice there. A built-in type never takes it.
- **Upgrade the core first, then the programs.** A core before 1.1 refuses a request that holds `typedWritesOnly`, `400 invalid_request`. The
  other way, the SDKs and the CLI of every 1.0.x read a catalog where somebody made the choice: `gb types list` says `"typedWritesOnly": true`
  of such a type, and nothing of it of any other.

Once a type is left to typed writes:

- **No text gives a record of it**, from the answer on: not even one that was being read as the administrator was answered, which is read
  again whole, so that what it states goes under the other types.
- **What a text says is kept, of that very ticket too.** Its passages are stored, searched and cited as any, and what it states is recorded
  under the types that are for texts. So where a ticket stands may be told twice, by the app under its type and by a note under an event or
  a finding: for the app's word, read the type's records ([What holds now](what-holds-now.md#what-a-reader-is-shown)).
- **Typed writes go on as they were, whoever makes them.** The type is left to typed writes, and not to one app: whoever may write in the
  Space, a person or a second app, may write a record of it. A read of one app's alone names that app in `writers`.
- **What was read before stays as it is.** A record that a text gave stays until its document is sent again or deleted. Where texts fill the
  type again, one that was read in between gives its records once it is sent again.

Where texts fill the type, a read can still be narrowed to some writers, or to a source, though not to typed writes alone ([What holds
now](what-holds-now.md#the-readers-own-rule)).

## Typed writes

An agent writes records directly, as a typed write: a declared version of a type, by its id and number, and the records, 1 to 480, each
an object of that version's fields; a typed write carries no text of its own.
It is refused where the catalog does not hold the version, where no administrator declared it, and where it is closed. Who else fills the
type changes nothing for it ([Who fills a type](#who-fills-a-type)).
The masker holds each record to its version's contract -- every required field stated, each value of its field's kind, a list of 64
texts at the most, no field the type does not hold -- and gives an optional field left out its default; it refuses a record by the path
of what is wrong, never by its value, and one that states nothing, naming 16 such paths at the most; then it masks the values, a new
value of a unit's key one way in every record ([What holds now](what-holds-now.md#a-records-unit)).
A datum that runs on from one value into the next, a card's number written half in each, may leave a part that no tag can stand for: the
write is refused then, `crossed`, by the path of each value it runs over. Write it whole in one value.
Its stages write the records with no call to the chat model, each record still given its vector; their document's day is the write's
receipt.
A typed write is sealed: the edge's ingest takes a text alone.

Records of one unit written by several agents are read by one rule, which [What holds now](what-holds-now.md) describes: an agent's
statement closes another writer's only with the mandate, and an administrator gives agents that mandate over each other with a closing
grant, which names two to twenty writers -- apps, or keys by their lineage -- for one type or for one Space. A grant names a key by its
lineage, whether or not its keys are revoked, and an app only while it is not removed.
An agent that closes an item another writer wrote, on the item's own day or from another zone, names in `replaces` the memory and the
version it closes ([step 8](#8-two-writes-of-one-day-replaces)). Written with the mandate, the close follows that version whatever the
two days, dated from the earlier of its stated day and its receipt's day in UTC, and the records tool hands back only what is still open.

## The feed

An agent follows what changed in its Spaces by polling the feed with the cursor its last poll returned.
The feed holds one item a document: what it is now, not every change it went through, so that many changes between two polls are one
item.
An item says the document's change -- a new version, a later stage, an erasure's rewrite, or its deletion --, its Space, its version and
stage, how many changes it folds, its writer's class, its source, when it was written -- the instant on the reader's own documents, the
day on others' --, the ids of the types its records hold, and the memory it replaces; never a value or a name.
To learn what the document holds, the agent reads it with a search or a tool.
A poll can be narrowed to the types its records ever held, to writers, and to a source; narrowed to types, it also finds a replacement
by a readable memory it replaced that held them.

A deleted document's item is kept 30 days; a cursor older than 29 days is read again from the start. A follower whose cursor is read
again from the start learns of the deletions whose items are still kept, and of no older one: what it keeps of documents the feed no
longer lists is its own to drop.
A cursor the feed did not seal is refused. A poll that reads its Spaces wider than its cursor did, or with other filters, is read again
from the start; one that reads them narrower goes on, and says so; and a poll says when the project's classes have moved since its
cursor, so that the follower reads again what it holds.
A deleted Space or project leaves no item: its items go with it.
A closing grant, given or deleted, is no change of a document: the feed shows nothing of it, so a follower reads its units again after
one.
At the head, the feed says when to poll again, two seconds on: a poll there before that is answered from its cursor, with no statement.
A unit's front can also move with no write at all, on a day its sources named in advance: the records tool says that day, and the feed
does not, so a follower reads the unit again on it.
A key polls the feed with its `search` operation, over its two cones.

## What an agent's text does to the chat's memory

In a conversation, the model may remember facts held to its speaker's words. Each fact it remembers is published to the Space's
members, unless the conversation is private, the credential is an end user's, or the thread has shown the model an agent's text.
An agent's text is any text a prompt of the turn showed the model whose speaker is an agent, except, where a key asks, a text of
the key's own namespace; a person's own agent counts, and so does an agent's turn under a person's session. What an agent's statement did
to a record that the prompt showed, or to one that closed it, counts too, as closing it, ending a value of it or standing beside it.
Once a thread has shown one, every fact it remembers from then on is kept to its asker.
So what an agent wrote cannot lead the model to publish a fact to the Space in a person's name. Who reads a fact is never the model's
word: the asker publishes a fact kept private after an agent's text by a gesture of their own, in a later turn, where they may write in
the Space.
[The chat](chat.md) says the rest.
