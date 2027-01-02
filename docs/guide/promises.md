# What an operation promises

This page covers what every operation of the API declares and keeps: its stability, and what each level promises and does not; its refusals,
what `retryable` means, and what to do with each; a `503` to be sent again; the bounds of a request and the pages of a list; and what an
operation keeps when the same request is sent twice; and what a restore of the installation changes for a client. The refusals below are
those of the core's and the edge's operations, the sending again that of the CLI and the SDKs, which call the core's; the sign-in's OAuth
answers in OAuth's own form, and an MCP server in JSON-RPC's. Each operation says the rest itself, in its description, its next step and its
refusals, at each door that serves it: the CLI's help in JSON, `gb describe`, an MCP tool's description, an SDK's table. The served
documents are the core's `GET /v1/openapi.json` (`gb describe`) and the edge's own.

## Stability

Every operation declares its stability, `x-gb-stability`, one of four:

- **`planned`**: declared, of a part not built yet. It is not served: the served documents leave it out, and the repository's gate refuses
  one served (`packages/surface/src/served.ts`, `tools/surface/gate.ts`).
- **`internal`**: an operation of the internal plane, the core's listener for the masker alone. It is in no public document, and is no CLI
  command and no MCP tool (`tools/surface/rules.ts`).
- **`stable`**: served, in the public documents, at every door that declares it, and promised for the whole of 1.x. Every operation this
  version serves is `stable`.
- **`preview`**: served as a `stable` one is, and promised less: a minor release may change it or take it away, and its notes say so. It is
  for a new operation alone. 1.0.0 marked so 83 of the 85 it serves, and promised the same of them all.

What a `stable` operation promises is what this page says: its path, its inputs, its answers and its refusals as its declaration states
them. The clients are made from that declaration, and hold an answer to what it requires: the type of each member, the members that are
always there, the form of an id, a day or a tag. A later 1.x keeps every one of them, and may add: an optional input, a refusal's code, and
from 1.1 on a member, a value or a form of an answer, a longer text or list ([Releases, compatibility and upgrades](releases.md)). A gate of
the repository compares the documents of each change with the last release's, and refuses what would break a program of it
(`tools/compare/`; [what it holds](../architecture/releases.md#the-gate)).

Nothing promised is withdrawn before 2.0, but for what the fix of a vulnerability may, rarely, have to break. A withdrawal is told at least
twelve months before: in the changelog, under Deprecated; in the served document, `deprecated: true`, and so in the help; and, for a whole
operation, in its answers' `Deprecation` header and, once the day is fixed, their `Sunset`. None is withdrawn in this version.

An SDK of 1.0.1 or later takes what a later 1.x release adds to an answer -- a member, a value, a form of a union -- and hands it on as it
came; one of 1.0.0 may refuse the whole answer, `response_invalid`, once its write is done ([What a later release may
answer](sdks.md#what-a-later-release-may-answer)). So do the CLI and the local MCP server of each, but for the four commands of the CLI that
make or adopt a credential, which from 1.0.1 on leave out what they do not know and say how many members that is ([The
CLI](cli.md#what-it-prints)). No 1.0.x sends such an answer, and from 1.1 on a server may: a program of 1.0.0 goes to 1.0.1 or later before
its server goes to 1.1.

## Refusals

A refusal is `application/problem+json` (RFC 9457): its `type` and `title`, its `status`, and for a program `code`, the stable name a
client reads; `action`, what to do, one of a closed set; `retryable`; and `nextStep`, one sentence, the code's own whatever the operation.
Some carry more by their code: a refused request its `issues`, each place and why; a Space refused, its place among the request's
(`spacePositions`); a stale epoch, the current one. A refusal never holds the content, a secret or a process's own message.

**Every answer names its request**, a success too: its header `GB-Request-Id`, `req_` and 24 hexadecimal digits, which the SDKs and `gb` give
as a refusal's `requestId`. Whoever runs the installation finds the request's line in the log by it, so report a refusal with it. It names one
HTTP request, and never a person's request, whose own `requestId` is in the answer to its asking.

An issue says where, `path`, a JSON Pointer into what the request gives, and the form that stands there, in `message`. A sealed request's
says it too, though the masker alone opens one: `envelope_invalid` names the member to correct, in the words the edge refuses the same
request with, and only an envelope wrong in its sealing names none. A path holds the names the operation declares: a member whose name is
the request's own, as a field's under `where`, is said by `position`, its place from 0 among the members beside it, and never by its name.
An issue's words are for a person, and may change, but for one sentence that `gb` reads and that keeps its form for the whole of 1.x: where
a refused type's words stand, `from code point 9 up to 17, counted from 0: read as …`
([The types they share](agents-together.md#the-types-they-share)).

**`retryable`** says whether the same request, asked again, may succeed -- after its `Retry-After`, which each of its refusals carries, but
`request_timeout`'s, whose step is to send the body whole. It is true of six codes, all of the action `retry`. A refusal that must change to
succeed is not retryable, even where the change is mechanical, as sealing again.

| Action | What to do | Its codes |
|---|---|---|
| `retry` | Ask again after `Retry-After`; a write under the same Idempotency-Key. | `request_timeout` 408, `deadline_exceeded` 503, `rate_limited` 429, `masker_unavailable` 503, `space_rekeying` 409, `unavailable` 503 |
| `fix_request` | Change the request as its issues and next step say. | 50 codes: the body's form and bounds, `invalid_request`, the Idempotency-Key's form, `content_too_long`, `clear_refused`, the types', the identities', the replacements' |
| `none` | Nothing to retry: name something that exists, or ask again later where it is `internal`, a write under the same Idempotency-Key. | 21 codes: each `*_not_found`, `message_deleted`, `answer_retired`, `document_deleted`, `channel_refused`, `internal` |
| `reauthenticate` | Sign in again, or call with a live key. | `unauthorized`, `rotation_requires_old_key_proof`, `rotation_new_key_unproven` |
| `restart_login` | Start the sign-in again. | `exchange_key_unbound`, `exchange_key_required`, `exchange_proof_invalid`, `exchange_key_not_new` |
| `sign_request` | Sign the request with the credential's client key, now. | `client_proof_missing`, `client_proof_stale`, `client_proof_invalid` |
| `seal_request` | Call the core with a session or a key and its proof. | `bound_credential_requires_request_proof`, `edge_token_requires_session` |
| `use_edge` | Call the edge with the edge credential. | `unbound_credential_edge_only` |
| `use_admin_session` | Ask with the administrator's session (`gb --admin`). | `admin_session_required` |
| `use_data_session` | Ask with the data plane's session. | `data_session_required` |
| `use_new_idempotency_key` | Send the key's first request again whole, or this one under a new key. | `idempotency_key_reused` |
| `reseal` | Seal the request again, now, or to the epoch the answer names. | `envelope_expired`, `envelope_not_yet_valid`, `stale_epoch` |
| `refresh_certificates` | Read the masker's certificates again, and seal to its current key. | `ingress_key_rotated` |
| `ask_rows` | Ask for the rows alone (`"want": "rows"`) meanwhile. | `answer_unavailable` |
| `ask_admin` | Ask an administrator of the project; whoever runs the installation where it is `model_provider_refused`. | `not_a_member`, `project_not_active`, `project_frozen`, `operation_not_permitted`, `model_provider_refused` 503 |
| `list_spaces` | Name a Space `listSpaces` lists. | `space_not_found` |
| `close_version` | Send the open version's pages, or name it closed. | `version_open` |
| `use_new_memory_id` | Write under another memory id. | `memory_id_taken`, `memory_id_reserved` |

The clients make refusals of their own, before a request or of an answer they cannot take, each with its next step and no status: a profile
or a credential missing, an anchor that does not verify the masker's certificates, a reply that does not open, an answer that lacks what its
declaration requires, or holds it of another type or form (`response_invalid`), a core out of reach (`transport_failed`). Where the call was
sent, the core may have done what it asked, and the step says how a write is sent again; so does any refusal's that ends the call of a write
one of whose tries had no answer the client could take, or met, before the last, the core's `deadline_exceeded` or `unavailable`. Two of the
clients' own carry the answer's status: an answer outside 2xx whose body is no JSON object -- a front's HTML page, an empty body -- is read
by its status alone, `unavailable`, retryable, for a 5xx, and `unexpected_answer` for any other status ([The two
SDKs](sdks.md#what-a-call-does)). At a 2xx, a body that is no JSON where its operation declares one is `response_invalid`, or
`reply_malformed` where that answer is encrypted.

## A 503 to be sent again

Three refusals of status 503 are to be sent again, as they are: `deadline_exceeded`, the request's deadline passed; `masker_unavailable`,
nothing was written; and `unavailable`, among them a turn of the chat that wrote nothing because a deletion, an erasure or a retired answer
met it meanwhile ([The chat](chat.md)), and one that is written, its reply in clear not made (below). Each is asked again after its
`Retry-After`, a write under the same Idempotency-Key, which makes it the same write; the CLI and the SDKs do so themselves where they may,
as [The two SDKs](sdks.md#what-a-call-does) say. A tool of the MCP takes no such key: the hosted server says of a write what it knows of it,
and for how long the same call is the same write ([The MCP](mcp.md#the-hosted-server)), and so does the local one ([The
MCP](mcp.md#the-local-server)). Two 503s are not. `answer_unavailable` says that the answer cannot be made here, its model not configured or
stopped, and the rows alone are answered meanwhile. `model_provider_refused` says that the model provider refuses the installation's calls
-- its key or the key's scope, its account, or an address that sends them elsewhere --: no wait ends that, so a program stops there and
tells its person, and whoever runs the installation puts it right.

**A turn of the chat asked in clear may be written, and refused `unavailable`.** It is written before the masker renders its reply, and the
masker may go away between the two. Sent again as it was, with what the refusal holds of it ([A request sent twice](#a-request-sent-twice)),
as the SDKs and the CLI first do themselves, it is that one turn still, and has its reply once the masker is back; asked as a new call, it is
a second turn. Or look first at the conversation's history, which the masker is not asked for where it is read masked.

A search, a chat's turn and the agents' `record_search` tool each need the vector of what they ask, and none of them is ever answered from
the question's words alone. Where the embeddings model gives no vector -- the provider out of reach, overloaded, past a rate or a spent
quota --, the request is refused `503 unavailable` with its `Retry-After`, or `503 deadline_exceeded` where the provider keeps it past the
request's own deadline, to be asked again; where the provider refuses the installation's calls, `503 model_provider_refused`. Where it
refuses the call for another reason, a model or a path it does not serve among them, the code is `unavailable` still, and its `detail` says
that a wait may not end it: where asking again meets it once more, stop, and tell whoever runs the installation. A refusal never says what
the provider wrote, its address or a model's name; [the core's line](../../deploy/README.md#7-what-the-processes-ask-of-the-deployment) does
say the cause, under "Why the provider refused" there. A write's job waits while the provider's quota is spent, and fails where that wait
passes a week; its version's brief and records wait so for a provider that is away too, where the write's own job, its first stage's, fails
after three attempts ([Limits](limits.md#writes)).

## Bounds, and the pages of a list

- **A list** that answers a page, `{ data, nextCursor }`, takes `?limit`, from 1 to 100, 25 unless given, and the opaque `?cursor` of
  the page before; `nextCursor` is null on the last. The CLI's `--all` and the SDKs' `paginate` walk every page of it, and refuse an
  operation that answers no page: `listSpaces` answers every Space its caller may read in one `data`. The other reads that come by pages
  -- a thread, the feed, the agents' tools -- take the cursor and the bounds their own declaration gives.
- **A read that names its Spaces** -- a search, a tool, the feed -- names 1 to 50. A search is refused whole where its reader may not read
  one of them, and answers 10 rows at the most.
- **A write's text** is 20,000 UTF-16 code units at the most, a page of a document one write; and **a question**, a brief, a type or a
  record a model writes is masked as one text of at most 8,192 of the model's tokens (`content_too_long`, [Limits](limits.md)). The SDKs,
  the CLI and the local MCP count an untyped memory's text that copies no tag before they seal it, and refuse it past that bound,
  `content_too_long` with no status, naming its length and the bound; a write past it that reaches the masker is refused there, naming
  neither ([Limits](limits.md#writes)).
- **A request's query is closed**: a parameter its operation does not declare, or one given twice, is refused `400 invalid_request`, at
  the core and at the edge, an undeclared parameter named by its place alone, never as written. At the core, a value outside its
  parameter's grammar, a `fields` naming a field the operation does not list, and a query past 2,048 bytes are refused the same way. The
  sign-in's OAuth endpoints ignore a parameter they do not recognize.
- **A body** past its route's bound is refused, `413 body_too_large`. An operation that declares its bound (`x-gb-body-most`) -- in this
  version a type's declaration alone -- has a body past it refused by the clients before they send it; every other route's bound is the
  server's alone.
- **The rate**: a credential's requests are limited by kind, and a key's by its app's limit of requests a minute where an administrator sets
  one; past either, `429 rate_limited`, with the seconds to wait. The edge first limits the address a request comes from. The deadlines and
  the other bounds are [Limits](limits.md)'s.

## A request sent twice

- **A read** -- every `GET` of those operations, and the reads sent by `POST`, the search, the tools, the feed, a thread -- changes
  nothing of what it reads: sent twice, it answers what holds at each. The sign-in's two OAuth `GET`s, its authorization and its callback,
  move a sign-in along, and are not sent twice.
- **A write that lasts** takes an `Idempotency-Key`, a lowercase UUIDv4, and keeps it for a window each operation declares
  (`x-gb-idempotency-window`): an ingest's, a day after its job ends, the document's deletion notwithstanding; every other's, as long as
  what it made lives -- a project, a Space, an app, a key, a conversation, a turn, a closing grant, an end user, a key's adoption --; an
  identities' link, veto, unmerge or its removal, a day at least, until the project's next such operation forgets it; and an erasure's
  confirmation's until the erasure ends, after which any body under its key is refused, `422 idempotency_key_reused`. The same request under
  the same key, within its window, answers its first outcome and writes nothing more: what it answers may be what holds now, and a new key's
  secret is never shown again (`secretShown` false). Another request under that key is refused, `422 idempotency_key_reused`. Once what it
  made is gone, the same request does what its operation does then: a project's or a Space's is refused, `idempotency_key_reused`, its
  receipt kept -- a Space's whose project is gone meets `404 project_not_found` first --; a conversation's makes a new conversation; a
  turn's answers `message_deleted`, or `answer_retired` where its answer was retired. Read what the first made before you send a write again
  after a deletion.
- **A write declared repeatable** -- an app's deletion, a key's revocation, the logout -- writes no second effect when it is sent again,
  with no key.
- **Any other write** is sent once by the clients, but for the one more send that follows a refusal of the client's clock or of the
  masker's certificates ([The two SDKs](sdks.md#what-a-call-does)); what a second one does is its own, as its description says.

The CLI and the SDKs mint the Idempotency-Key of a call that gives none, the same for each of its tries, and a new one for each call. A
refusal that leaves the write perhaps made holds what it was sent under, minted or given, its key and its ids: the SDKs' error in `write`,
`gb` in the flags its next step names. Sent again with that, within its window, it is the same write. Past an ingest's, a day after its job
ended, the same memory is written again, as its next version: look first at what is there. A program that must send one write again after it
has itself ended gives its own key, and the same memory id, from the start. Make a key at random: it is no place for a person's name or an
address, nor for anything made out of one, since `gb` prints it with a refusal and a log may keep it. What the two MCP servers mint of a
write, and for how long, is [The MCP](mcp.md)'s.

An app's, a key's and an ingest's Idempotency-Key is held for its caller, not for its project: once a project's deletion takes what such a
request made, the job's row among it, the key is free again, and a request under it in another project makes anew where it was refused
`422 idempotency_key_reused` before.

## After a restore

An installation on a server may be restored from its copies to an earlier point ([`deploy/README.md`](../../deploy/README.md), section
10), or put back, from an upgrade, to the copy made before it (section 6). What it held after that point is gone from it, and what was
deleted, erased or taken away after it is back, unless its operator asks it again before the restored installation opens to its users
([Deletion](deletion.md)). A client meets five things:
- **The feed**: a cursor read before the restore is refused once, `400 invalid_request`, its issue `invalid_cursor`; the reader asks again
  with no cursor, reads its Spaces' changes from the start, and keeps the new cursor.
- **The sign-ins under way, and the requests whose admission ticket was in flight,** are refused once, and asked again.
- **A request sent twice**: what an operation kept of a request is what the restore kept: a job, a receipt or a write made after its
  point is gone, and the same request is then a new one. Read what holds before sending a write again.
- **Its version** is the one its copy was made at. A program stays as it is: what came after that version is not there to call.
- **Its profile**, where the installation is made again from its copies: one on TEST material gives the masker a new anchor, which every
  client takes in the place of the old; one beside the installation it was copied from takes names, a port and certificates of its own,
  which a profile names anew.

A local installation on a Mac keeps no copies but the one its user makes before [an upgrade](install-mac.md#11-upgrading) and what going
back to it, or forward again, set aside, until the user removes them. Put back to that copy, it has lost and has again the same things, its
ticket key made anew as a server's is, and a client meets the first four of the five, but for the hosted MCP's sign-ins, of which a Mac has
none: its cursor is refused there too, once. It meets another anchor too where the masker's certificates were renewed after the copy was
made, or in the copy itself: the file its profile names holds it, and a program that was running [reads it
again](install-mac.md#renewing-its-certificates).
