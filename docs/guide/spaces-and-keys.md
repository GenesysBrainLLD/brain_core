# Projects, Spaces and keys

This page covers the project and its Spaces; the people who own, administer and belong to them; the apps, their keys and their end
users; what each of them reads, and where each writes. Every decision here is read from the product's own tables at each request:
the identity provider says who a person is, never what they may do.

## Projects

A project is created by a person signed in with an administrator's session, who is its owner; its id is minted by the server.
Where the installation answers to an account service, the project belongs to an account, and that service gives it its place first: a person
who may create in more than one account names it in the creation (`account`), and is answered the accounts to choose from until then
(`account_required`).
That service may also name another owner, end the rights of a person who left the account, and close the account: the project is then
read-only (`status` `read_only`) until it is deleted. Its documents, records, changes and conversations are read by whoever read them
before; a write, a search, an answer, and a conversation made or deleted are refused, `403 project_not_active`, with a `detail` that says
so. Its administration goes on: people, keys and deletions are not refused for it.
Its owner, and each person the owner or another administrator grants the administration, administer it.
A project's answer names its owner and at most 20 of its administrators, the first by their subject; `gb administrators list`
(`listAdministrators`) reads them all, page by page.
The administration's writes -- people, Spaces, apps, keys, the policy and the profile, types, grants, identities, erasures, and the
deletion of a document, a Space or a project -- ask for an administrator's session, which the sign-in mints apart and which lives 15
minutes at the most, held by the project's owner or one of its administrators; a project's deletion is its owner's alone,
and a project deleted at the account service the installation answers to is deleted here too ([Deletion](deletion.md#a-space-and-a-project)).
Each change of people, apps, keys, the policy, the profile, types, grants, identities and erasures writes a line of the project's audit
log; the deletions write theirs in its deletion audit ([Deletion](deletion.md) says which); the creation of a project or a Space writes
none.
An owner or an administrator may also, under an ordinary session, delete another's conversation or turn, and, in a conversation of
their own, forget another writer's memory its turn proposed ([The chat](chat.md)).
The names given to a project, a Space, an app or a key, and a Space's description, are kept as written: no masking reads them, so they
should name no person.
A project's name and a Space's name are 3 to 200 UTF-16 code units long, spaces at either end kept and counted; a Space's description is
2,000 UTF-16 code units at most. A creation outside these bounds is refused, `400 invalid_request`.
The project's own settings are its switch of records and its masking profile: [What it is and how it works](how-it-works.md) and
[Masking and the clear](masking.md) say what each does.

## Spaces

A Space is where a project's memory is kept and read: every document, every conversation, every record is one Space's.
An administrator creates it; its id is minted by the server, and the masker mints the key the Space's values are sealed
under.
Each Space has its own lexical and vector indexes, so that a search of one Space reads that Space's alone; a search of several ranks
their passages together, so that one Space's may take the places of another's ([What it is and how it works](how-it-works.md)).

A person who does not administer the project reads and writes a Space as its member. An administrator adds and removes members; a removal
holds from its commit for every request admitted after it and for every reply in clear, but a search, or a call of an agent's tool, admitted
before it is still answered, masked, on the Spaces it was admitted to ([Limits](limits.md#access)). On the CLI, `gb --admin members add
<subject>` and `gb --admin members remove <subject>` are of the Space their line names, `--space <spaceId>`, or of the folder's manifest's
where it names one alone ([The working folder's manifest](cli.md#the-working-folders-manifest)). A removal changes none of the member's
rows: what they published to the Space stays read by its readers, and what they kept their own stays stored, read by no one while they are
not a member -- the project's owner and its administrators included --, and theirs again if they are added back. The project's owner and its
administrators read and write every Space of it.

## Apps, keys and end users

An app is an agent of the project, or the client of an MCP host.
Its keys are the credentials its agents call with. An administrator issues a key and holds it; the key's secret is shown once and
stored as its hash alone.
A key is bound to a client's public key, and every request made with it carries a proof made with that key's private part, so that a
key's secret alone does not call.

A key names:
- **its operations**, among `ingest`, `search`, `chat` and `history`. A key never administers: it issues no key, app or policy.
- **its write cone**: one or more Spaces, where it writes and reads its own rows.
- **its read cone**: Spaces where it also reads what others published there. It never writes in a Space of its read cone alone.
  Its two cones together name at most 50 Spaces.
- **its end**, 90 days after its creation unless its issuer names another, a year at the latest.

A key holds while it is neither revoked nor ended, its holder still owns the project or administers it by a grant given no later than the key
was made, its holder is not barred, and its app stands.
So a key stops holding when it is revoked, with every key of its rotations; when its app is removed; when its holder's administration
ends; and when a Space its write cone names is deleted.
Its holder may rotate it, once: a new key of the same cones, operations and levels, the old one ending at once or, where asked, up to a
day later. Another administrator may adopt it: a new key in their custody, the old one revoked at once.
An administrator may set an app's limit of requests a minute, which all its keys share. Past it, or past its credential's own limit, a
request is answered 429 `rate_limited`, with the seconds to wait.

An app that serves many people mints an end user for each, with one of its keys: an id of the server's, which holds nothing of the
person, since the app keeps which of its users each id is.
A key's request that names an end user reads and writes in the end user's name.

## What each reads

A read names its Spaces, and is refused whole where its reader may not read one of them.
Within the Spaces it may read, a row is readable where it is the reader's own and the reader reads its own rows there, or where it is
published to its Space and the reader reads what that Space publishes; a deleted row never.

| Reader | Its own rows | Rows others published |
|---|---|---|
| A person, by their session | in every Space they may read | in every Space they may read |
| A key, for its app | its app's rows, in its write cone | in its read cone |
| A key naming an end user | the end user's rows, in the key's write cone | none |


The rule is written once and read twice: by the kernel, and as the SQL every read of the stores carries, each row it returns checked
again against the kernel.
A key's rows read from its read cone stay masked to it unless its issuer gave that cone the clear: [Masking and the
clear](masking.md).

## Where each writes

A person writes in the Spaces they are a member of, or in every Space of a project they administer, and their rows are their own.
A key writes in its write cone alone, its rows its app's, or its end user's where it names one.
The write is decided when it is admitted, before the masker is asked, and again at each stage's commit, on facts read under that
commit's locks, so that a membership removed meanwhile stops what was not committed yet.
A write made under the project's administration -- by its owner or an administrator -- carries that mandate, which decides whether it
closes another writer's statement ([What holds now](what-holds-now.md)); a key's write never does, and an MCP host's carries its
person's.
The mandate is the one the write's admission read, and so is the Space where a memory the write replaces is read: at the edge, its
admission's ticket keeps them for its 300 seconds, and no stage reads them again, so that a writer who stops administering the project but
stays a member still writes with the mandate what was admitted before.
