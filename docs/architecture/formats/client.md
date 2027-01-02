# The sealed entry's formats, as a client writes them

This page covers the formats of the client's package: the commitment to a client's key, the exchange's proof, a request's proof,
the rotation's two, a key's proof at its issue, the envelope `gbenv/1` and its detached proof, the reply the core encrypts for a
client, `gbcrep/1`, and the masker's rendering beside it, `gbreply/1`; and how a document is sent, a page at a time. This text and
the vectors in `packages/client/vectors.json` are enough to write a client in another language; `packages/client/src/` is the
TypeScript one, on WebCrypto, and `packages/anchor/python/genesysbrain_client/` the Python one, and both pass every vector and
export each function of the last section's table ("Each function, in both clients"). The server's readers and writers are
`packages/seal/src/`.

The vectors fix the bytes of every choice this text makes.

## What every format shares

**Base64url** is RFC 4648's URL alphabet with no padding, in its one spelling: a text whose length is 1 modulo 4 is refused,
and the unused low bits of the last character are zero (`docs/architecture/formats/anchor.md`). The vectors' `base64url` hold each length of the
last group and every character, written, and texts a reader refuses.

**A P-256 public key** is a JWK of exactly the members `kty` `EC`, `crv` `P-256`, `x` and `y`, each coordinate the base64url
of exactly 32 bytes, below the field's prime, the point on the curve: the one grammar of `packages/anchor`'s `ecPublicKey`. A
private part, a member a client chose, or a coordinate in a second spelling reads as no key: two spellings of one key would
give two thumbprints.

**A thumbprint**, `jkt` or `kid`, is RFC 7638's: the SHA-256 of the canonical JSON of `crv`, `kty`, `x`, `y`, in base64url.

**The canonical JSON** of a proof's payload and of a proof's protected header is `docs/architecture/formats/anchor.md`'s: members
sorted by their names' UTF-16 code units, no whitespace, a string as JSON writes it, a non-negative integer in its shortest
decimal form. A reader refuses a payload that is not the canonical JSON of what it parses to, byte for byte.

**A digest** is the SHA-256 in base64url: 43 characters. `sid` alone is in 64 lowercase hex, the core's `token_hash`.

**A signature** is ES256, r and s of 32 bytes each, big-endian (IEEE P1363), 86 characters in base64url: never DER. It is
randomized, so the vectors compare the two segments it signs byte for byte, and verify the signature.

**`iat`** is whole seconds since the Unix epoch, the client's clock. A proof holds from 5 s before its `iat` to 65 s after it
(60 s and 5 of tolerance): one ahead of the server by more is out of its window, and the client corrects its clock
by the response's `Date`, read in RFC 9110's IMF-fixdate alone -- `Mon, 30 Nov 2026 12:00:00 GMT`, a year from 1970, a day
of its month --: any other form, one with no zone among them, corrects nothing in either SDK, whatever the caller's time zone.

**`htu`** names the request, `<origin><target>`: the origin is the profile's endpoint, canonical, `https`, the host in
lowercase with no trailing dot, the port left out when it is 443, no userinfo, query or fragment, and a deploy's prefix, if
any, as its path with no trailing slash; the target is the path and the query exactly as the client will send them, never
normalized, never a fragment. The server compares it byte for byte with one of its configured origins followed by
the target it received, never with `Host` nor `X-Forwarded-*`. A form that is not canonical compares equal to nothing.

## The commitment

```
nonce = "gbk1." base64url(SHA-256( lp("gb/1/nonce") lp(jkt) lp(salt) ))
lp(x) = decimal(byte length of x) ":" x
```

`jkt` is the key's thumbprint as text; `salt` is 16 random bytes, the raw bytes here and their base64url in the exchange's
`nonceSalt`. The length-prefixed form is the repository's own (`services/core/src/http/ingestOperation.ts`). The client puts
`nonce` in the `nonce` of the OIDC authentication request; the provider copies it into the ID token it signs.

## The exchange's proof

`POST /v1/sessions`, body `{ providerToken, clientKey, nonceSalt, proof, closeCompromise? }`.

```
protected = { "alg": "ES256", "typ": "gbexch-proof+jws" }
payload   = { "ath": SHA-256 of the provider's token, "closure": "compromise", exactly when the body asks for one, "htm": "POST", "htu": ..., "iat": ... }
proof     = base64url(protected) "." base64url(payload) "." base64url(signature)
```

The key is the body's `clientKey`, and the header carries none: the proof verifies under it, or it proves nothing. A query in
`htu` is refused: the route declares none. The closure of a compromise wants a new authentication and a key no session of the
subject was minted under or holds; the 201 says it was done, in `closure`: `complete`, or `provider_not_ended`, when the product's sessions are revoked and
the provider could not be asked to end its own, so that a token it issued before can still mint until its `exp`: close again.

## A request's proof

`GB-Request-Proof`, on every route of the core with a bound credential and no envelope.

```
protected = { "alg": "ES256", "jwk": <the key's public JWK>, "typ": "gbreq-proof+jws" }
payload   = { "ath": SHA-256 of the bearer, "bh": SHA-256 of the body's bytes, "hh": ..., "htm": <the method>, "htu": ..., "iat": ... }
```

- `bh` is absent exactly when the request has no body; an empty body is none.
- `hh` is the SHA-256 of the canonical JSON of an object of the headers of the effect the request sends, among
  `idempotency-key`, `if-match` and `gb-end-user`, by those lowercase names, each value as it will be sent; the empty object's
  when it sends none.
- `htm` is the method as sent: a HEAD signs HEAD.

It is a profile of ours, not DPoP: it covers more (the query, the body, the headers of the effect) and holds no state against a
repeat: within its window it repeats the same request.

## The rotation's two proofs

`POST /v1/sessions/current/rotations`, body `{ newClientKey, oldKeyProof, newKeyProof }`, no `GB-Request-Proof` beside it.
Each key signs one object, the proof of each carrying its own key:

```
protected = { "alg": "ES256", "jwk": <the signer's public JWK>, "typ": "gbrot-proof+jws" }
payload   = { "ath": SHA-256 of the bearer, "htm": "POST", "htu": ..., "iat": ..., "new_jkt": thumbprint of newClientKey }
```

The old key's proof names the new key, so a captured one rotates to no other. A query in `htu` is refused. A rotation asked again
after its 204 was lost is 401 `unauthorized`, though it took effect: before it reauthenticates, the client asks with a request's
proof under the new key. An envelope sealed under the old key within 5 s of the rotation holds for the 65 s after it.

## The proof of a key at its issue

`POST /v1/projects/{projectId}/keys` (an API key's issue, or its rotation with `replaces`) and
`POST /v1/projects/{projectId}/keys/{keyId}/adoptions` bind the client's key the body presents, `clientKey`, and the body carries
its proof, `clientKeyProof`, beside the request's own `GB-Request-Proof` of the administrator's session:

```
protected = { "alg": "ES256", "typ": "gbkey-proof+jws" }
payload   = { "ath": SHA-256 of the session's bearer, "htm": "POST", "htu": ..., "iat": ... }
proof     = base64url(protected) "." base64url(payload) "." base64url(signature)
```

The key is the body's `clientKey`, and the header carries none: the proof verifies under it, or it proves nothing. `htu` names
the request whole, its query included (`?dryRun=true` is another request). Nobody binds a key it does not hold; a captured request
binds no other, since changing the body's key breaks this proof and the request's proof covers the body. The server's reader is
`packages/seal/src/keyProof.ts`; the clients' signer is `packages/client/src/proofs.ts`, held to its vectors by `packages/client/src/vectors.test.ts`.

## The envelope, `gbenv/1`

A compact JWE, its encrypted key empty:

```
compact = base64url(protected) ".." base64url(iv) "." base64url(ciphertext) "." base64url(tag)
```

The protected header holds `typ` `gb-sealed+jwe`, `cty` `application/json`, `alg` `ECDH-ES`, `enc` `A256GCM`, `v` `1`, `epk`
the ephemeral public key, `kid` the ingress key's thumbprint, `ws` the project's id and `sp` the Spaces', each in the form the
server mints it in -- `prj_` and 24 lowercase hex, `space_` and 24 lowercase hex, another refused before anything is sealed --,
`sid` the SHA-256 of the bearer in lowercase hex,
`op`, `ph` `create`, the one phase, `consent` its `mode` alone, `masked` or `clear`, `mid` a UUIDv4, `iat`, `exp`, and as the
operation wants `idk`, `rpk`, and on a conversation's operations alone its members, each of its form or refused before anything is
sealed: on a turn (`chat`) these four, `conv` the conversation's id (`conv_` and 24 lowercase hex), `csp` its Space's, `msg` the turn's
own id, a client's memory id, and `want`, `rows`, `answer` or `reason`, and `pub` where its asker publishes a fact of hers kept private,
that fact's id (the core's reserved form, 32 lowercase hex, the first 8 to f), and `zone`, the speaker's zone, where given -- her offset
from UTC at the turn, in whole minutes east of UTC, an integer from -720 to 840 (`ZONE_LEAST`, `ZONE_MOST`,
`packages/masker-wire/src/edge.ts`), which every fact the turn remembers is written with, a reader refusing one outside it `zone_invalid`
--; on a history (`history`) `conv` and `csp`, and where its
page is said `lim`, its size, an integer from 1 to 100 (unsaid, 25), and `cur`, its cursor, the place of the last message of the page
before it as that page wrote it, a decimal of 1 to 2147483647 with no leading zero. The core reads them, `want`, `lim` and `cur` with
them, before its first statement, and compares `conv` and `csp` with the path. On an ingest, as its payload wants: `sel`, a typed
write's selector, its type's id, `@` and its version (`typ_` and 24 lowercase hex, `@`, a number from 1 of six digits at the most),
its payload's `type` restating it; and `cpy`, the strict tags of the grammar (`packages/gbtag`) its payload's texts hold -- its content,
or its records' strings and list items --, each once in code unit order, 1 to 64 (`COPIES_MOST`, `packages/masker-wire/src/copies.ts`):
the core reads a writing its writer reads in clear for each, and the masker refuses a payload holding other tags (`copies_mismatch`).
A client writes it as its canonical JSON, the members sorted at every level, an
array's order kept, no whitespace, an integer in its shortest decimal form, `zone` west of UTC negative and UTC's `0`; a reader refuses a
header that is not the canonical JSON of what it parses to, byte for byte, and any member outside its form, the bytes being the AEAD's
associated data. The core refuses a `kid` of no ingress key it serves, as an
ingress key rotated. A protected segment
past 21,848 characters is refused before it is decoded. On an ingest `idk` is the `Idempotency-Key` in its bare spelling, a random
UUIDv4 in lowercase, the one form every reader of a key takes -- a header of another is `malformed_idempotency_key`, an envelope whose
`idk` is of another the envelope's own refusal --, which the core keeps as a plain SHA-256, so a dump confirms a guess of it: it never
comes from the content or a file's name.

An ingest's payload is the JSON `{ memoryId, content, provenance?, publishToSpace?, speaker?, source?, zone?, replaces? }`, read strictly. `publishToSpace`
`true` publishes the write to its Space, `false` the same as none; `speaker`, `person` or `agent`, and `source`, `document` or `said`
(`SPEAKERS`, `SOURCES`, `packages/masker-wire/src/edge.ts`), say who spoke the text and what it is, the core holding each to what the
credential may declare and giving the door's default where none is said. `zone` is the speaker's zone, her offset from UTC at the
write's instant in whole minutes east of UTC -- UTC+9 `540`, UTC-8 `-480`, UTC+5:45 `345` --, an integer from -720 to 840, else
`zone_invalid`, nothing written: the day a statement said attests, on which its relative times are placed, is its instant's date in that
zone, and with none its date in UTC. Both SDKs send the machine's own at each write and each turn unless the caller gives one, never a
zone's name. `replaces`, a memory's write alone and never beside a
`provenance`, is `{ document, because, version? }`: the memory this one replaces, by the document id a search's row or a record names
(`doc_` and 32 lowercase hex), `because` `changed` or `wrong` (`REPLACES_BECAUSE`), and `version`, from 1, the version read where the
caller wants its read checked; the core reads that memory under the writer's read rule in any Space its writer reads, its request gate
deciding which, and the 202's `replacement` says whether it bound it, a memory of a Space its writer may not read answering as one none
holds; asked again, the write answers `unbound` whenever the memory is gone, and the replaced memory's deletion, once committed, takes the binding
off the replacing memory and its job, but where the write commits after that, its job naming the memory until its first stage, or the deletion
ends before it, a first stage committed meanwhile naming it still; a Space's purge and an end user's deletion take none.
**`GB-Replaces` names that document in clear**, `doc_` and 32 lowercase hex, beside the envelope on every attempt of the write:
the core reads its writer's facts of that memory's Space by it before the masking, and holds the masked `replaces.document` to it after,
another, one beside none or none beside one refused `400 invalid_request` (its issue `replaces_mismatch`), nothing written, and one
outside its grammar before any statement (`malformed_replaces`). Both SDKs send it with every write that names a memory it replaces.
`provenance` holds a page and nothing else,
`sourceDoc`, `pageNumber`, `docType` and, on a document sent whole, `pages` and `version`, or, on a page sent alone, `closes`, each of
its closed grammar, read together by one rule (`packages/masker-wire`, `pageMembersIssue`): `sourceDoc` and `pageNumber` together, half
a page refused with a list or without; `docType`, `pages`, `version` and `closes` beside a page alone; `pages` and `version` together,
the page among the pages; `closes` never beside `version`. A connector's
title, folder, address or file name is text no detector reads, which the core's columns would hold as it came. Any other member is
`envelope_invalid`. `content` is empty only on a page (below). What the masker replaces in the content the core never reads in
clear; what the recognition misses crosses as text.

A search's payload is the JSON `{ question, spaces, want?, limit?, fields?, writers?, source?, clear?, pad? }`, read strictly: `question`
the question in clear, not empty; `spaces` 1 to 50 Spaces' ids, each once, the envelope's own `sp` first; `want` `rows`, `answer` or
`reason`, none meaning `rows`; `limit` 1 to 10 rows; `fields` 1 to 16 of a row's fields, each once; `writers` 1 to 20 writers
(`WRITERS_MOST`), each once, `mine`, the rows the read reads as the reader's, or an app's id, `app_` and 24 lowercase hex, the rows its
keys write (`WRITER`), none reading every writer's the read may; `source` `document`, texts uploaded, or `said`, statements (`SOURCES`),
none reading both -- each only narrowing what the search reads, a condition more in its statement --; `clear`, the mark, 1 to 8 names, each once, of 128 bytes of
UTF-8 at the most, of no control character and no half of a surrogate pair -- a person's, an organization's or a place's, as the asker
writes it --, which the masker shows in clear to the answer's model alone, at its last step, and seals in the request's continuation,
the core told how many and never one; and beside it `pad`, zeros alone, as many as bring `clear`'s JSON, as `JSON.stringify` writes it,
to 2,073 bytes (`CLEAR_WIDTH`, `packages/seal/src/formats.ts`), so that the envelope's class never moves with the names. A mark off that
form, a pad with no mark or a mark with no pad, is `clear_refused`, its issue `invalid`; a name the detectors read as a card, an amount
or another value of fixed form, or one of no letter, is `clear_refused` by its kind (`card`, `amount`, `identifier`, `unnamed`); a mark
on a search for its rows, one asked masked, one where the deployment configures no destination, or one in a project whose switches
release no name's family, `rows`, `masked`, `unconfigured`, `unreleased`. An asker reads which names' families the project releases
before it marks one: a key's view, `getCurrentCredential`, says `release`, a name's family each, `on_request` or `forbidden`, beside
`families`, and the list of Spaces, `listSpaces`, says the same `release` beside each Space, under a key and a person's session alike, the
two MCPs' `genesysbrain_spaces` among them -- the project's switches alone: where the deployment configures no destination, a mark not
refused first (`rows`, `masked`) is `unconfigured`, whatever `release` says. Any other member -- a name the asker would write for
themselves among them -- is `envelope_invalid`: the masker reads the question's first person as written. The masker hands the core
what the payload asks beside the question, never the question in clear. The reply is `SearchResult` (`gbcrep/1`, below): the rows,
`partial`, `presentation` -- asked in clear, each family's exit, on request or forbidden by the levels that forbid it, and the
rendering's mode or why the reply is masked --, and for `answer` or `reason` the member `answer` -- `want`, `text`, `stated`, `complete`, `partialReads`,
`reasoned`, `steps`, `restsOn`, `handles`, `from` where its model answered (`memory`, `knowledge` or `unknown`), `noAnswer` where no
answer came, and `marksUnused` where the payload marks names, how many no step showed the answer's model --, or, where the release showed
its model the marked names, the released member, which the frame opens ("The released answer", below) --, masked as the rows are, a value a computation made
written as its handle, `[RESULT_<namespace>_<n>]`; `stated` true only where the model said the answer comes from the memory and the rows
or handles it rests on are ones the search showed, false otherwise -- the text then the model's, from what it knows or that it does not
know it, resting on no row --, and never read off the text; `noAnswer` `{ cause, action }` where the search ended with no answer, `cause`
the one check that ended it, `model_declined` with `action` `fix_request`, the question asked in other words, or `time_ran_out`,
`no_usable_step`, `no_supported_answer` -- an answer said of the memory that no row the search showed nor a computation that read the
memory holds up -- or `unheld_forms` -- an answer that wrote a tag or a handle nothing its model read or computed holds, or a tag copied
wrong -- with `action` `retry`, the text that cause's words, `stated` false, no row and no handle, the rows found beside it;
asked in clear and let out, the masker's rendering beside it (`gbreply/1`, below), which the client puts beside the tags;
`restsOn` each row as `{ documentId, ordinal }`, `{ spaceId, recordId }` or `{ documentId, table, line }`, a document as `{ documentId }`
where the answer rests on what the agent's first context lists of it -- its title, its kind, its period, its day -- or a reply showed of its
brief, a version of the project's catalog as `{ typeId, version }` where the answer rests on what that context lists of it -- its type, its
origin, who created it, its state --, or a computation the agent's step answered in clear as `{ step }`; `complete` true only where the answer rests on a read and every read it rests on read
its set whole -- an answer not from the memory rests on no read, and is never complete --, `partialReads` those that did not, each
`{ step, tool, why, call? }`, step 0 the
request's first search, its first context's list of documents -- `records`, `cut` where the reader may read more documents than it lists --,
its first context's list of the catalog's versions -- `records`, `cut`, its `call` `{ "catalog": true }`, where the catalog holds more versions
than it lists, beside the list of documents' own where both are cut --, and its first context's summaries; and, where a computation it rests on read a unit whose lines give values no
proof orders on its day -- two documents' values stand beside each other until the period one of them covers, after the other's, has
passed --, and so took none of them, `unitsStatedTwice`, each `{ unit, values, valuesTotal? }`, a value its latest line
`{ documentId, table, line, value, day }`, `day` the one its document states or null, and `unitsStatedTwiceTotal` where those
computations count more units than they show, each set of lines once.

A turn's payload (`chat`, `sendMessage`) is the JSON `{ text, speaker?, clear?, pad? }`, read strictly: `text` what its speaker says, in
clear, not empty, which the masker masks once, for the conversation's thread and for the question its search reads in the conversation's
Space; `speaker` `person` or `agent`, as an ingest's; `clear` and `pad` a search's mark and its zeros, of their form. What the turn wants is
its header's `want`, no member of the payload. The reply is `ChatResult` (`gbcrep/1`, below): the conversation's id and the turn's own,
`conversationId` and `message`, beside a search's reply -- its rows, `partial`, `presentation` and for `answer` or `reason` the member
`answer` --; asked in clear and let out, the masker's rendering beside it (`gbreply/1`, below), its places a search's.

An opened tool's payload (`records`, `unit_history`, `entity`, `read`, `record_search`, `private`: the agent's tools opened to outside agents,
`packages/masker-wire/src/tools.ts`) is the JSON `{ spaces, ...its call }`, its envelope's `op` the tool's name, `rpk` required, its
consent a search's: `spaces` as a search's, then the tool's call as the agent writes it, each member of its entry and no other, the
required ones present, each of its kind. Every tool's entry holds `writers` and `source` beside its own members, which narrow its read as
a search's do, of their grammar (`READ_FILTERS`). Where the agent's call holds a tag or masked words, the payload holds names and words in
clear -- an identity as one text, a name or the tag a reply wrote; a role; the values a filter matches and a column's name; a question
--, which the masker masks as it masks a search's question, but the value asked of a field or of a column as its rows write it
(`maskFieldValue`, `services/masker/src/pipeline/question.ts`); an identity's name it takes for no one whole tag reaches the tool as no
text, which the tool refuses. A document's id (`doc_` and 32 hex), a type's or a field's name (snake case), a whole number, a day
(`YYYY-MM-DD`), a choice, a list of writers, a record's id as a reply writes it (`[its Space, its id]`, the Space one of `spaces`) and a cursor (the
keys a reply's `next_cursor` writes) pass as written, each held by the masker to its form:
any other value, an identity written as a list or an object among them, is `envelope_invalid` before the core runs anything. A type's
name, a field's as `field` and `contains` key it, and any other name of `where` pass only where the catalog the core read for the call
holds them -- a type of it or `table_line`, the type's own fields --: a call naming any other reaches the core as its type alone, and
the reply's `{ error }` names the member the name stands in and lists the catalog, never the name. A Space of its `spaces` the reader
may not read refuses the call once the masker read it, as a search's does, after what the masker itself refuses and before that
`{ error }`: 403 `not_a_member` -- 404 `space_not_found` for the project's owner or an administrator, and for a Space of a key's cones that
is gone -- naming its position in `spaces`, from 0 (`spacePositions`), never the Space; the envelope's own, at position 0, is refused before
the masker's call. The tool's
payload schema (`RecordsPayload` and its siblings) publishes the forms -- a field's and a filter's name as `propertyNames`, a cursor's
texts --, and both SDKs and the local MCP host hold a call to it, refusing one off it by its member (`invalid_request`) before it is
sealed; the masker holds a cursor's Space closer, to one the call names, and the tool refuses any other text in its place. At most 16 texts in clear, all together within one question's
length, or 413 `content_too_long`. The reply is `ToolResult` (`gbcrep/1`, below): `data`, the tool's reply masked as stored -- or
`{ error, code, nextStep }`, the call refused by the tool --, and `presentation`; asked in clear, masked all the same (`MODE_UNSUPPORTED`),
but a plan's. `error` is the sentence the product's own agent reads, and reads alone: what the tool cannot read, by its name. `code` and
`nextStep` are a program's (`TOOL_REFUSALS`, `packages/surface/src/problems.ts`; `toolRefusal`, `services/core/src/search/tools.ts`):
`document_not_found`, `type_not_found` and `record_not_found` for what the memory does not hold or the reader may not read, and
`invalid_request` for a call to be written otherwise, a plan's step's among them.

`private`'s payload is `{ spaces, steps }`: 1 to 16 steps (`PLAN_MOST_STEPS`), each the agent's computation by its form
(`packages/masker-wire/src/plan.ts`, `planFault`) -- an operation and the keys it reads, an operand an amount's tag, a plain number or
`{"step": n}`, an earlier step's result, n below the step's own; rows listed, an earlier step's, or a table's lines --, a handle nowhere.
The masker holds the plan to that form, `envelope_invalid` otherwise, and masks its listed rows' ids and labels and its lines' words,
columns' names and cells' texts as a question's, at most 256 texts (`PLAN_MOST_TEXTS`), all together within one question's length. The
reply's `data` is `{ steps, note }`: each step's `result`, a handle `[RESULT_<namespace>_<n>]`, its `kind` and `of` where it depends on
a value, or its `value` or `rows` with `public: true`; a handle names the result of its call alone, and no later call opens it. Asked
in clear and let out, the masker's rendering beside the reply (`gbreply/1`, below) gives each handle's value, or why it stays a handle, in
the section `steps` of its frame.

### A payload off its form

The masker alone opens a payload, and its reader (`services/masker/src/envelope/payload.ts`) refuses one off its form, `payload_invalid`, at
the first place that is wrong. The core answers `400 envelope_invalid` with that place in `issues`, as any refusal names one: `path`, a JSON
Pointer into what the client gives; `code`; `message`, the form that stands there; and `position` where a name is the request's own. The
words are one table's, by operation and place (`PAYLOAD_FORMS`, `packages/surface/src/payloadForms.ts`), which the edge, whose reader is the
same, and both SDKs, for what they hold before they seal, say it from too: one fault reads alike at each. They say every condition that the
reader holds at that place -- what goes with it or never beside it, the unit a length counts, where a count starts, how a number is
written --, so that nobody is told a form their value has already; a lesson breaks each alone (`tools/clients/testing/readerConditions.ts`).

| `code` | What is wrong at `path` |
| --- | --- |
| `payload_invalid` | A member missing or off its form, or an item of its list; `position`, the member under a name that is the request's own |
| `unrecognized_keys` | A member its object does not take, by its `position` |
| `fields_invalid` | A search's `fields`, `payload_invalid` at the edge |
| `consent_invalid` | The consent, at `/consent`: none, one of no form, or one the operation does not take |
| `space_mismatch` | `/spaces/0`, not the Space the envelope binds |
| `mask_input_refused` | A text holding half of a surrogate pair, which the masking cannot take |

**A path holds the names the operation declares, and no other.** The members of a tool's `where`, `contains` and `cell`, a record's fields and
any member an object does not take are names the client wrote, and may be anybody's: such a member is said by `position`, its place from 0 in
the order `JSON.parse` lists its object's, and what is under it is said of that member. What was written is never said, nor its length. So
what the core learns of a payload it cannot open is which place is off its form, and the form; on the core's line, the masker's and the
edge's the place is one of a closed set (`PAYLOAD_PLACES`), a list's place written `*` and a member of the request's own naming `{}`.

The consent is the one of these that the core reads by itself, in the envelope's header, which is in the clear (`readEnvelope`,
`packages/seal/src/gbenv.ts`): one of no form is refused before the masker is asked anything. An envelope that does not open, one malformed or
of another algorithm, and one with no reply key or no operation's key name no place: its sealing is wrong, and not what it says. What has a
code of its own keeps it: a mark's `clear_refused`, at `/clear`, or at `/pad` where its names hold and its pad does not; `zone_invalid`,
`memory_id_reserved`, a copied tag's `tag_not_readable`, a typed record's `records_invalid`.

The content key is RFC 7518, section 4.6.2's Concat KDF for direct agreement, one round of SHA-256:

```
key = SHA-256( u32(1) Z u32(7) "A256GCM" u32(0) u32(0) u32(256) )
```

`Z` the ECDH P-256 shared secret of a new ephemeral key and the ingress key, `apu` and `apv` empty. AES-256-GCM, a new 12-byte
IV, a 16-byte tag, its associated data the ASCII of `base64url(protected)`. A client seals only to a key the anchor's verifier
returned from a verified certificate (`docs/architecture/formats/anchor.md`), and each envelope has a new ephemeral key, IV and `mid`.

The plaintext AES-256-GCM seals is the payload padded to its **class**, the least power of two that holds the payload's bytes, 1 at
the least:

```
plaintext = u32(length of the payload) || the payload || zeros to 4 + class bytes
```

so that the ciphertext the core relays is as long as the class, and the payload's length within it shows nowhere; `cty` names the
JSON the plaintext holds. The masker refuses a plaintext of any other form -- shorter than its length's 4 bytes, a length past its
room, a room other than its payload's class (the payload bare, or padded past its class), a byte past the payload that is not zero --
as it refuses an envelope it cannot open (`envelope_invalid`). A sealed route's bound on its body holds an envelope of its largest
class with its protected segment at its most: a search's or an opened tool's, 256 KiB; an ingest's, 8 MiB, a payload as long as a body
of the plain ingest's 10 MiB holds, whose content the masker refuses past its units (`content_too_long`). Both SDKs count a content
that copies no tag, with no `type` and no `records` beside it, as the masker does, and refuse it past those units before they seal it,
`content_too_long` with no status, naming its length and the bound; one that copies a tag, and a typed write, they leave to the masker,
which counts them once it has made them (`packages/sdk/vectors.json`). The largest payload the masker reads, a content of its most units
each written as JSON's longest escape and a page's provenance at its most, is of 128 KiB.
The vectors' `envelopes` give each payload's class and plaintext beside its bytes sealed, two payloads of one class sealed to one
length and one a byte past it to the next.

## The envelope's detached proof

`GB-Envelope-Proof`, beside the envelope and never in it: its bytes change nothing of `gbenv/1`.

```
protected = { "alg": "ES256", "eu": SHA-256 of GB-End-User, "htu": ..., "kid": thumbprint of the key, "typ": "gbenv-proof+jws" }
proof     = base64url(protected) ".." base64url(signature)
```

The signature is over `base64url(protected) "." base64url(the compact envelope's bytes)` (RFC 7515, Appendix F). `eu` is there
exactly when the request sends `GB-End-User`. The protected header is its canonical JSON, as every proof's: a reader refuses another
spelling. A sealed route declares no query, in the request or in `htu`.

## The reply key

A P-256 key of ECDH, new for each request that wants a reply only its holder opens, kept in the process's memory: never derived
from the ES256 key, never the ES256 key, never exported. Its public half travels in the bytes the request's proof covers:
in a JSON body, `replyKey`, under the request proof's `bh` (`POST /v1/edge-tokens`, an administrator's list of identities); in the
envelope's protected header, `rpk` (the search, a turn, an opened tool). The vectors' `replyKeys` hold a key minted on the file's draw of its pair (`draw`, a key of the file's):
its public JWK and its thumbprint, and each reply the core sealed for it, which it opens. The core reads it before any statement, a P-256 public key of the one grammar above, 256 bytes of JSON at most, and
never the key the request's proof verified with, or 400 `reply_key_invalid`: an import alone takes a coordinate in a second
spelling, the same key under another thumbprint, and the client's own key would pass for another.

## The encrypted reply, `gbcrep/1`

The reply the core encrypts for the reply key, so that whoever repeats a captured request
receives a reply it cannot open. The body is `{ "reply": compact }`, with `Cache-Control: no-store`, and `compact` a compact JWE,
its encrypted key empty:

```
compact = base64url(protected) ".." base64url(iv) "." base64url(ciphertext) "." base64url(tag)
protected = { "alg": "ECDH-ES", "cty": "application/json", "enc": "A256GCM", "epk": the core's ephemeral public key,
              "gbr": "gbcrep/1", "kid": the reply key's thumbprint, "op": the operationId, "rqh": SHA-256 of the proof header's value,
              "typ": "gbcrep+jwe" }
```

These nine members and no other. `rqh` is the digest of the value of the request's proof header as the client sent it,
`GB-Request-Proof`, or `GB-Envelope-Proof` for the search, a turn, a history under its envelope and an opened tool. The content key is the envelope's Concat KDF above, `Z` the agreement
of a new ephemeral key of the core's and the reply key; AES-256-GCM, a new 12-byte IV, a 16-byte tag, its associated data the
ASCII of `base64url(protected)` as it came. The core writes the header as its canonical JSON; a reader takes the segment as it
came, never re-encoded, whatever its members' order. The plaintext is the JSON of the operation's answer (`EdgeTokenCreated` for
`createEdgeToken`, `SearchResult` for `search`, `ChatResult` for `sendMessage`, `MaskedMessagePage` for `readMaskedHistory`,
`HistoryResult` for `readHistory`, `ToolResult` for an opened tool).

The client checks, in this order, each with its own code, a code of the client's and never of the wire's:

1. the form -- the body `{ "reply" }` and nothing else, or, for an operation a rendering answers, `{ "reply", "rendered" }`, `rendered`
   an object of its two members, each a text (below),
   five segments the second empty, the IV 12 bytes and the tag 16, the protected segment at most 1,366 characters, 1 KiB decoded,
   before it is parsed, exactly the nine members --: `reply_malformed`, which a reply in clear is too, where the profile wants it
   encrypted: no answer downgrades it;
2. `alg`, `enc`, `typ`, `cty`, `gbr`, and `epk` a P-256 public key of the one grammar above: `reply_alg_unsupported`;
3. `kid`, the thumbprint of the reply key it minted for this request; `op`, the operation it called; `rqh`, the digest of the proof
   it sent: `reply_not_for_request`, said before anything is opened;
4. the AEAD, with the reply key's private half: `reply_unauthentic`;

and then the plaintext, at most `ANSWER_MOST_DEPTH` (64) lists and objects deep as every JSON text a client reads of the core's,
against what the operation's schema asks of an answer: past either, `response_invalid`. What it asks is what no release of 1.x takes away
(`packages/surface/src/opened.ts`): each member's type, the members required, the form of each id, day and tag, and of a union what every
form requires. A later release adds to the plaintext alone -- a member, a value, a form --, and a client takes that and hands it on as it
came; the body, the header and a rendering's head and frame hold exactly their members, whatever the release. The vectors' `replies` hold
the honest replies byte for byte, for a fixed ephemeral key and IV, and one refused case a check, in this order. What it gives is the
reply's confidentiality against whoever lacks the reply key's private half; its integrity stays TLS's: the reply key and the proof are
public, and whoever sees both can encrypt a reply of their own for them, which the client takes. The profile signs nothing.

## The rendered reply, `gbreply/1`

A request asked in clear, `consent.mode` `clear`, whose project and credential let a family out, is answered with the masked reply
of `gbcrep/1`, its `presentation` `{ "requested": "app_encrypted.v1", "effective": "app_encrypted.v1", "families" }`, and beside it
the masker's rendering of that masked result, sealed for the same reply key: its tags' values, which the core relays and cannot read.
The operations it answers are the search (`search`), a turn
(`sendMessage`), whose reply's places are a search's, a conversation's history (`readHistory`), an opened `private` call's plan
(`toolPrivate`) and an administrator's list of identities (`listIdentities`), whose reply key the masker reads off the body the request's
proof signs with the key the core verified it with. Their body is

```
body      = { "reply": compact of gbcrep/1, "rendered": { "head": head, "piece": piece } }
head      = base64url(protected) "." base64url(payload) "." base64url(signature)
protected = { "alg": "ES256", "kid": the reply-signing key's kid, "typ": "gbreply+jws" }
payload   = { "epk": the masker's ephemeral public key, "gbr": "gbreply/1", "op": the operationId,
              "rd": SHA-256 of the masked reply's plaintext, "rk": the reply key's thumbprint,
              "rqh": SHA-256 of the proof header's value }
piece     = base64url(iv) "." base64url(ciphertext) "." base64url(tag)
```

these members and no other. A reply that renders nothing -- asked masked, or every family held back -- is `{ "reply" }` alone, and so is
a plan whose steps hold no handle, which computes nothing. A search, a turn or a history released in clear carries its rendering whatever it found: a row
whose text holds no tag a section of no slot, no row a frame of no section, its piece's ciphertext empty (`iv..tag`). The head is a
compact JWS (RFC 7515): the masker writes each JSON segment as its canonical JSON and signs `base64url(protected) "." base64url(payload)`,
in ASCII, with its reply-signing key, ES256, r and s of 32 bytes each, big-endian (IEEE P1363), and a reader takes each segment only as the
canonical JSON of what it parses to, byte for byte, as every signed JSON a client reads: one spelling, any other refused; `kid` names that key
(`docs/architecture/formats/anchor.md`, "The reply-signing key, by kid"). `rd` is the SHA-256, in base64url, of the bytes of the gbcrep/1
plaintext beside it, the masked result the rendering completes; `rk`, `op` and `rqh` are gbcrep/1's `kid`, `op` and `rqh`. The piece
is AES-256-GCM under the envelope's Concat KDF, `Z` the agreement of `epk`'s private half, new for each rendering, and the reply key;
a new 12-byte IV, a 16-byte tag, its associated data the ASCII of the head's signing input as it came; its plaintext the frame.

`rendered` an object of exactly its two members, each a text, is part of the body's form, gbcrep/1's first check (`reply_malformed`,
before the reply is opened). Once the reply beside it is opened, the client checks the rendering in this order, each with its own code:

1. the form -- a head of three segments, each JSON one at most 1,366 characters (1 KiB decoded), exactly its members above and the
   canonical JSON of what it parses to, the signature 64 bytes; a piece of three segments, the IV 12 bytes and the tag 16 --:
   `reply_malformed`;
2. `alg` `ES256`, `typ` `gbreply+jws`, `gbr` `gbreply/1`, `kid` the base64url of 32 bytes, `epk` a P-256 public key of the one
   grammar above: `reply_alg_unsupported`;
3. `rk`, `op` and `rqh`, as gbcrep/1's: `reply_not_for_request`;
4. `rd`, the digest of the plaintext just opened: `reply_not_for_result`, a masked result changed after the masker rendered it;
5. the reply-signing key of `kid`, verified with the anchor, its thumbprint `kid`, looked up with one reread of the certificates at
   the most: `reply_signing_key_unknown`;
6. the signature, under that key: `reply_signature_invalid`, a head another key signed or one changed after it was signed;
7. the AEAD, with the reply key's private half: `reply_unauthentic`;
8. the frame, read strictly (below): `reply_malformed`; and between it and the ninth, the plaintext's depth and its schema, as
   gbcrep/1's: `response_invalid`;
9. the masked result, which holds nothing only a rendering gives: where a reader reads a rendering -- at its top, in its `answer`, in
   its `data`, in an item of the list its `data` is or of a list its `data` holds: a search's or a turn's rows; a tool's rows, records, passages,
   steps; a list's identities; a history's messages, and the `answer` of each -- no member `values`, `briefValues`, `nowValues`, `besideValues` or `releasedPart`, whatever it holds, and at any depth none holding, anywhere inside it, an object with
   a member `tag`, a tag beside its value or its reason; at a list's top no member `unsure` or `unsureOf`, whatever it holds; and each
   identity of a list holding its own `tag`, `[<type>_<identity>]`, its `type` and its `identity` each a text, whatever its `forms` and
   whether a frame is beside it: `reply_malformed`. A member of either name deeper that holds none -- the
   operands of a computation's call a partial read names, a record's field -- is the result's own;
10. the presentation -- a search's or a turn's reply whose presentation's `effective` is `app_encrypted.v1` with no `rendered` beside it, whatever it
   found, no row among them; a list's or a history's so, whatever it lists, no identity, no pair and no message among them; a plan's whose
   steps hold a handle with none; a reply of another presentation with one --: `reply_malformed`;
11. the frame's places, exactly the masked result's (below): `reply_not_for_result`.

The ninth and the tenth hold every reply of the search, of a turn, of a history, of an opened tool and of a list of identities, rendered or not, and every
reader holds the ninth as one rule -- the clients, their CLI and local MCP, and the masker's readers of what the core hands it, but for a list's
`unsure` and `unsureOf`, which the clients alone read, and its identities' tags, which the masker's sealed reader does not read, writing
each form beside the tag of the type and id it reads --: a value beside a tag, in the members a
reader takes values from, comes from a frame's section alone, never from the core, and a plan whose steps hold no handle, which computes
nothing, is the one reply rendered with none. The rest of the result is the core's whatever its members' names -- a record's fields and
the filters of a call, which a type may name `tag` and `value` --: shown as it came, and no reader takes a value beside a tag from it. A
step holds a handle where its `result` is one, whatever else it holds. The masked result's text is RFC 8259 JSON, its numbers read
as "The numbers" below says, at most 64 lists and objects deep, its own the first (`ANSWER_MOST_DEPTH`, `packages/seal/src/formats.ts`),
as every JSON text a client reads of the core's -- a problem, a page's answer, an answer in clear --: a true reply nests ten at the
most and the description the core serves nineteen. Python's reader counts a text's brackets outside its strings before it parses it
(`within_depth`), so that its parse never recurses past the bound, whatever the caller's recursion limit or its thread's stack; a
caller with fewer frames left under its limit than the bound gets Python's `RecursionError`, never a verdict. Past it, in both readers,
a reply's plaintext and an answer in clear are `response_invalid`, a reply's body and its header `reply_malformed`, a problem is none,
read by its status alone, and a page's answer no acceptance (`packages/sdk/vectors.json`, at the bound and a level past it; a limit of
100,000 and a stack of 256 KiB, `packages/anchor/python/sdk_test.py`, `CallersStack`). What a reader took it walks off a stack;
the CLI and the local MCP print every value of that depth whole, in text, JSON, NDJSON and the MCP, and refuse one handed them deeper
with `output_too_deep`, never `internal`.

### The frame

The frame holds a section for each place of the masked result it renders, in this order: for the search (`SearchResult`) and a turn (`ChatResult`), each row's
text where the row holds `text` (place 1, its index the row's in `data`, from 0), then each row's brief where the row holds one that
is not null (place 2), then the answer's text where `answer` holds a `text` (place 3, index 0), or a released answer where `answer`
holds `released` (place 5, index 0, below), then a release's part where `answer` holds `part` (place 6, index 0, below), then the
words of what displaces each row where the row's `displaced` holds `now` (place 9, its index the row's), then the values that stand
beside each row's statement where the row lists one that is a text, under `undecided`, `not_compared`, `challenged` and `challenges`, in
that order (place 10, its index the row's); for a
conversation's history in clear (`HistoryResult` of `readHistory`), each message's text (place 1, its index the message's in `data`, from
0), a turn's and a note's as a row's and an answer's as an answer's, then a released answer where a message's `answer` holds `released`
(place 5, its index the message's), which a history opens where the levels read again let it out, its member then beside its note; for a plan
(`ToolResult` of `toolPrivate`), its steps, where one of `data.steps` holds a
handle as its `result` (place 4, index 0); for a list of identities (`IdentityList` of `listIdentities`), each of its identities' form
slots, `forms` of them an identity in `data`'s order (place 7, its index running over the list from 0), each section one slot, the
identity's `tag`: a form its writings hold of it, those the most writings hold first, then one past its family's cap `too_long`, the
rest `not_held`; then the pairs of identities the judge is unsure of, `pairs` of them (place 8, index from 0), each section no slot
and a pair: those whose score the grid of thresholds its calibration chose the threshold on decides otherwise a step on either side of
it, past those an administrator linked or vetoed, nearest the threshold first, then by their ids; past them, none. A section holds a slot for each distinct tag and handle of its place: a text's tags of
gbtag/1's strict grammar (`docs/architecture/formats/tags.md`, "Tags"), a pending tag none, and its handles
`[RESULT_<16 lowercase hex>_<n>]`, `n` from 1 to 999999; a brief's, every text it holds; the values beside a row's statement, every one
of them; a plan's, each step's handle; a released
answer's, each of `released.tags`; a release's part's, each of `part.tags`; a place that holds none, a section of no slot. The slots' order is the masker's, and a client takes
each by its tag.

```
section    = place:u8 index:u16 count:u16 slot{count} [released, place 5 alone] [part, place 6 alone] [pair, place 8 alone]
slot       = length:u8 tag:ASCII[length] code:u8 (tag-value | handle-value)
tag-value    = n:u16 value:UTF-8[n] zero[cap - n]
handle-value = kind:u8 of:u32 result[width]
number     = unread:u32 all:u32 value:f64 unit:UTF-8[8] branch:u8
boolean    = unread:u32 all:u32 answer:u8 branch:u8
rows       = unread:u32 all:u32 row{of} branch:u8
row        = rank:u32 value:f64 unit:UTF-8[8]
pair       = held:u8 of:u32 threshold:f64 score:f64 side side
side       = id:ASCII[16] type:u8 code:u8 n:u16 value:UTF-8[n] zero[128 - n]
```

Integers are big-endian, and `f64` an IEEE 754 binary64, big-endian. `code` is 0 `value`, 1 `not_output` (its family's exit off, or, of a
name, that of the kind of name its project holds it under, which another row's tag may write; of the three kinds where no context has said), 2
`not_held` (not available in this search: no writing its value can come from holds it, for a row its own and for a name any of its Space's;
and to a key whose read cone its issuer did not give the clear, `readClear` in `gb auth status`, each tag of what others wrote, held or
not), 3 `undefined` (a result not defined), 4 `too_long` (a value past its slot's width): a tag's any but 3, a handle's any but 4. With 0 a
tag's `n` is 1 or more, with any other 0. A tag's family is its type, a card's `CARD`, and its slot is as wide as its family's cap. A
handle's `kind` is 1 a number, 2 a yes or no, 3 rows, or 0 for a handle no result stands behind -- its `of` 0, its code 2 --, and `of` the
size of its public input. A handle's `result` is its computed value in typed fields, of its kind's layout, where its code is 0; where it is
3, a result not defined, its counts and its branch, the fields between them zeros; zeros with any other. So a frame's length is fixed by the
masked result and its handles' kinds and sizes, which the core knows before a value opens: no value moves it, and a tag's value past its
width stays a tag, `too_long`.

| Family | Cap, in bytes |   | Family | Cap, in bytes |
|---|---:|---|---|---:|
| `PERSON` | 64 | | `DOMAIN` | 256 |
| `ORGANIZATION` | 128 | | `AMOUNT` | 64 |
| `LOCATION` | 64 | | `ADDRESS` | 128 |
| `EMAIL` | 256 | | `DOB` | 64 |
| `PHONE` | 128 | | `CARD` | 9 |
| `IDENTIFIER` | 128 | | | |

A handle's width: a number 25, a yes or no 10, rows `9 + 20 * of`, none 0. A result's fields:

- `all` the operands or the rows it rests on, an earlier result one operand, and `unread` those of them it could not read, at most `all`;
  for rows, `all` at most `of`; a number's or a yes or no's may pass its `of`, a choice adding its condition's;
- a number, `value` finite and never -0, and its `unit`: its UTF-8, at most 8 bytes, zeros after it and none inside it -- none for a bare
  number, `%`, a currency's ISO 4217 code, or `$` or `¥`, signs that name several currencies, the units a computation writes, which the
  masker writes from one table of them (`packages/seal/src/units.ts`), whatever the unit, and a reader reads as the text they are;
- a yes or no, `answer` 0 no, 1 yes;
- rows, a row for each row of its public input, in its place: `rank` 0 where the result does not choose it, its value 0 and its unit
  none, else its place among those it chooses, 1 to their number, each once, with its `value` and `unit` as a number's;
- `branch` 0, or for a choice whose condition is defined, of a number, a yes or no or rows, 1 its condition's yes, 2 its no.

A result not defined -- a number its computation does not define, a yes or no one side of which could not be read or whose units do
not agree (two currencies, `%` and a currency, a sign and a code it does not name), a choice of a number or a yes or no on a condition
not defined or whose branch gave a result not defined -- is code 3: its `unread`, its `all` and its `branch` as a defined result's, every
other field zero. A choice is the result its branch gave, its counts with the condition's, and names that branch; on a condition not
defined it names none. Rows are always defined: a choice of rows on a condition not defined chooses none, every row unread, `unread` and
`all` its `of`, and `branch` 0; one on a condition read in part counts every row of its input unread, `unread` its `all`.

The text a client and the edge show for a handle is its result's: a number as ECMAScript's `Number::toString` writes it, the shortest
decimal that reads back to it, the nearest to it of those, an exponent at 1e21 and above and below 1e-6, then its unit -- `%` at once,
any other after a space --; `yes` or `no`; rows, the values of those it chooses in their rank's order, each as a number is, apart by
`; `, or `none`, then ` (<chosen> of <of> rows` and `)` around its notes. Its notes, in this order and apart by `, `: `<all - unread> of
<all> read` where `unread` is not 0, `the condition's yes` or `the condition's no` for a branch; a number's or a yes or no's, where it
has one, in ` (` and `)` after it, a rows result's after its count, after `, `.

A pair's `held` is 0 past the pairs the judge is unsure of, every byte of its record zero, or 1: `of` how many it is unsure of in all,
from 1, `threshold` the judge's and `score` the pair's, each a binary64 of 0 to 1 and never -0, and its two sides, the smaller `id` first,
each an identity's 16 lowercase hex, its `type` 1 `PERSON`, 2 `ORGANIZATION` or 3 `LOCATION`, its `code` a tag's (never 3), and its value
where its code is 0, within its family's cap, at 128 bytes whatever its type, the widest cap of a name's: no type and no value moves a
record. Its section holds no slot.

The frame is `reply_malformed` where a section's place is none of the ten, a pair's section holds a slot or its pair breaks a rule above, the sections are not in the order above -- by place, then
by index -- or one is there twice, a released answer's part breaks a rule of "The released answer" below, a release's part's index is not 0 or its part breaks a rule of "A release's part" below, a slot's tag is neither a tag of the grammar, a pending one none, nor a handle, or is twice in its
section, its code is none of the five, a tag's 3 or a handle's 4, a handle's `kind` none of the four, or none with an `of` not 0 or a
code not `not_held`, a tag's value is where its code says none or missing where it says one, is not UTF-8, is past its width, or a byte
after it is not zero, a handle's result breaks a rule of its fields above, one not defined is of rows or holds a byte that is not zero
between its counts and its branch, or a byte is not zero where its code says none, or a byte is past the last section. Its places are
`reply_not_for_result` where its sections are not the masked result's places above, each with exactly that place's tags and handles -- a
search's or a turn's released answer at an index other than 0, a history's at a message's that holds none --, a
plan's handle of its step's `kind` and `of`, a step that writes neither matching none, a list's form beside a tag that is not its
identity's; and where a list's pairs are not of one reading: a record held after a record of none, or held records
whose `of` is not the same in each, or is less than how many are held. A client counts a list's places -- its identities' `forms` and
its `pairs` -- before it makes one, so that no count in the masked result makes more places than its frame holds sections.

### The released answer

A search whose request marks names (`clear`) may show them in clear to a model the masker calls at the answer's last step, the
release. Where that model answers -- from the memory, on the rows shown, or from what it knows, and at the direct answer the whole
question --, what it wrote goes to the reader alone, in the frame, and the masked result the core seals holds none of it. Where it cannot, the core is told that alone and the search reads on masked, its answer one as any other. Its
`answer` is then the released member, every member of which the core knows before a value opens:

```
answer   = { "want", "reasoned", "steps", "marksUnused", "released": { "tags", "restsOn", "partialReads", "unitsStatedTwice", "handles" } }
```

`tags` each distinct tag and handle of the prompt the release showed its model, which may write them; `restsOn` every row the answer
may rest on, `partialReads` every read of the request that is not whole, `unitsStatedTwice` every unit stated twice in a
computation of the request, `handles` every handle of `tags` a computation of the request returned: its candidates, each once, each of
the answer member's shapes, the catalog's versions its first context lists among them, 40 at the most. Its section (place 5) holds a slot for each of `tags`, then:

```
released = from:u8 complete:u8 total:u32 n:u16 text:UTF-8[n] zero[8192 - n]
           rows:u16 reads:u16 units:u16 handles:u16 pick:u8{rows + reads + units + handles}
```

`from` 0 `memory`, 1 `knowledge`; `complete` 0 or 1; `total` the units stated twice its computations count where they count more than
they show, else 0; `text` its model's answer as written, of 1 to 8,192 bytes; then how many candidates each list holds and, for each in
its order, 1 where the answer picks it, else 0. The section is of one length whatever the answer holds. It is `reply_malformed` where
`from` is of no meaning, `complete` is not 0 or 1 or is 1 for an answer that is not the memory's or that picks a read, `n` is 0 or past
8,192, `text` is not UTF-8 or a byte after it is not zero, a pick is not 0 or 1, a row, a read or a unit is picked by an answer that is
not the memory's, an answer of the memory picks no row and no handle, or `total` is not 0 where no unit is picked or is not past the
units picked; and `reply_not_for_result` where its slots are not `released.tags` or a list's count is not its candidates'.

A client opens it as the answer member: `text` the section's; `stated` where it is the memory's; `complete`; `partialReads`, `restsOn`,
`unitsStatedTwice` and `handles` the candidates picked, each in its order, `unitsStatedTwice` and `unitsStatedTwiceTotal` (`total`)
where it picks a unit; `from`; `want`, `reasoned`, `steps` and `marksUnused` the member's; and `values`, beside each distinct tag and
handle of its text in the order it first stands, its slot's value or reason, else `not_held` (`releasedMember`).

The masker signs what a released answer says; the core writes what stands beside `released`, which itself gives way. Of the members it
writes there past those four, a client reads the name. One an answer has and a released one has not (`SearchAnswer` and
`ReleasedSearchAnswer`, `packages/surface`) is the rendering's alone: `noAnswer` for one, or `unitsStatedTwice` where the section picks no
unit. What the core writes under it is no word of the answer's, and is left out -- where it does not refuse the reply: `values` and
`releasedPart` by the ninth check, and in a search or a turn a `text` that is one, or a `part` that holds `tags`, by the eleventh, a place
the frame does not hold. A name no answer of today has is a later release's, and its member is handed on as it came.

### A release's part

Where the search marks names and the model the masker shows them to at the direct answer comes to no answer of the whole question, the
agent reads on for it, masked, and its answer is the reply's; what that model found of the question is not lost. The masker keeps it,
sealed, and puts it beside the agent's answer in the frame, for the reader alone; the core reads none of it, nor whether it found any.
The answer member then holds `part`, `{ "tags" }`: each distinct tag of the prompt that model was shown, which the core knows before a
value opens. Its section (place 6) holds a slot for each of `tags`, then:

```
part     = from:u8 n:u16 text:UTF-8[n] zero[8192 - n]
```

`from` as a released answer's; `text` what that model found, as it wrote it, of 0 to 8,192 bytes, none where it found nothing -- the
section of one length whatever it holds. It is `reply_malformed` where `from` is of no meaning, `n` is past 8,192, `text` is not UTF-8
or a byte after it is not zero, or `n` is 0 and `from` is not 0; and `reply_not_for_result` where its slots are not `part.tags`.

A client opens it beside the answer: the member's `part` gives way to `releasedPart`, `{ "from", "text", "values" }` -- `values` beside
each distinct tag and handle of its text, in the order it first stands, its slot's value or reason, else `not_held` --, and to nothing
where `n` is 0.

### The values beside the tags

The client puts each slot beside its tag in the form of the edge's reply (`TagValue`, `packages/surface`): `{ "tag", "value" }`, or
`{ "tag", "reason" }` with its code's name, a handle not defined `{ "tag", "reason": "undefined" }` with its `result`, `{ "kind",
"unread", "all", "branch" }` alone, its `branch` `yes`, `no` or null, as the edge gives it to the same reader; on the sealed path a
handle's `{ "tag", "value" }` holds its `result` beside its text, which the edge's reply does not -- those four members, and a number's
`value` and `unit`, a yes or no's `answer`, `yes` or `no`, or a rows result's `rows`, each `{ "rank", "value", "unit" }` --. A row's text's go as the row's `values`,
its brief's as its `briefValues`, the words of what displaces it as its `nowValues`, the values beside its statement as its `besideValues`, the answer's as the answer's `values`, a plan's as `values` beside `data.steps`, a listed identity's
forms as its row's `values`, in their order, an empty list where it has none. A list's held records go as its `unsure`, in their order,
each `{ "identity", "other", "score", "threshold", "values" }`: `identity` its smaller id and `other` the larger, the two names a link
(`linkIdentities`) and a veto (`vetoIdentities`) take, so that a caller confirms the pair with the one and discards it with the other;
its score and the judge's threshold; and `values`, its two sides in that order, each beside its tag `[<type>_<id>]`, its value or its
code as `reason`. Beside them `unsureOf`, how many pairs the judge is unsure of in all, the records' `of`, which may pass the records
asked, 0 where records are read and none is held. A list of no record -- its `pairs` 0: none asked, or none read, its newest generation
keeping no judgments or its state and inputs past what the page leaves of the call's bound -- holds neither `unsure` nor `unsureOf`, as
the edge's reply holds neither: pairs not read are never a total of none. A model that reads
them answers with the values and calls the tools with the tags. On a text of the client's own -- its own model's answer on rows it
received --, `render(text, results)` puts the same beside each distinct tag and handle of the text, a pending tag none, in the order it
first stands: the first value the results carry for it, in their order and each in the order of its places -- every row's text and a
listed identity's forms, then every row's brief, then the answer's, a plan's steps', then a list's pairs' sides, then the words of what
displaces each row --, else the first
reason they give, else `not_held`. It makes no request. What a person reads is `shownText(text, values)`, `shown_text` in Python:
each value in its tag's place, a
tag `not_held` as `<tag> (not available in this search)`, and any other tag as it stands -- a pending one, one of another reason, one no
value names --; of a tag given twice the later holds, a reason other than `not_held` giving nothing. Each tag and handle is replaced once,
never by a pattern, so that a value reads as it is written, one that looks like a tag among them.

The vectors' `rendered` hold: the reply-signing keys, test material; each honest rendering byte for byte but its signature, which is
randomized and verified, for a fixed ephemeral key and IV, its frame in hex, its `sections` and the values beside its tags; one refused
case a check at the least, in this order, each built on the first honest rendering, or on the one its `base` names; the frame, its caps
and its widths (`frames.caps`, `frames.widths`) and frames alone, those read (`frames.read`, each its hex and its `sections`, an honest
rendering's) and those refused (`frames.refused`, each its hex); texts
of the client's own with the values `render` puts beside them (`renders`); and texts beside values with what a person reads of them
(`shown`). A section is `{ "place", "index", "slots" }`, its place by name; a
slot `{ "tag" }` with its `value`, its `result` or its `reason` -- `undefined` with its `result` too --, and a handle's `{ "kind", "of" }`
as `handle`; a pair's section its record as `pair`, as the frame reads it: `{ "held": false }`, or `{ "held": true, "of", "threshold",
"score", "a", "b" }`, each side `{ "id", "type", "code" }` and its `value` where its code is `value`. Each rule of a pair's record above
has a frame refused of its own, and each rule of a list's places a refused case.

### The numbers

Every number a reply carries is a binary64, finite, never -0. The core computes in doubles -- a plan's public step on plain numbers,
each read as the double nearest it (`1000000000000000001` is 1e18), a count of rows -- and writes every number as `JSON.stringify`
writes it: the shortest digits that read back to the double, the nearest of those, an integer below 1e21 in digits alone, an exponent
at 1e21 and above and below 1e-6, -0 as 0; a result past a double's range is not defined, `null` beside its reason, so that no reply
carries NaN or an infinity. A frame's integers are of their widths and its numbers `f64`s. Each reader reads a number as `JSON.parse`
reads it, the double nearest its digits, and what it gives and shows rests on the reply alone, never on its process: Python's
`decimal` context, a locale, the digits an integer's text may hold (`packages/anchor/python/genesysbrain_client/reply.py`, `parse_json`;
`packages/anchor/python/genesysbrain_client/frame.py`, `number_text`).

| A number | The core computes | TypeScript gives | Python gives |
|---|---|---|---|
| a public step's `value` | a double, of the operation or a count of rows; `true` or `false`; `null` beside `undefined_because` | `number`, `boolean`, `null` | the same double: an `int` where its text is digits alone, that double's own integer (`1000000000000000100` is the `int` 1000000000000000128), else a `float`; `bool`; `None` |
| a public row's `value` | the operand's text as the plan wrote it | `string` | `str` |
| every other number of a masked result -- `of`, `rows_total`, `step`, `ordinal`, `page`, `line` -- and a row's `score` | a whole number below 2^53; a score a double | `number` | `int`; a score a `float`, an `int` where its text is digits alone |
| a frame's `unread`, `all`, `rank` and a handle's `of` (`u32`) | counts | `number` | `int` |
| a frame's number and row `value` (`f64`) | a double, finite, never -0 | `number` | `float` |
| the text beside a handle | -- | its number as `Number::toString` writes it | the same text: `repr`'s shortest digits laid out as `Number::toString` lays them |

Digits no true reply holds read the same way: past a double's range an infinity in both readers, as `JSON.parse` reads them, and `-0`
the `int` 0 in Python where TypeScript gives -0, equal to it. A number written with a fraction or an exponent, `1.0` or `1E0`, is a
`float` in Python whatever its value, where the table says `int`: equal to TypeScript's `number`, and no true reply writes one.

## A document, page by page

A document is ingested a page at a time: `ingestDocument` (`packages/client/src/document.ts`) and
`ingest_document` (`packages/anchor/python/genesysbrain_client/document.py`), held to the `document` part of the vectors, whose
cases say for each answer what a client does next.

**One envelope a page**, an ingest's (`op` `ingest`, `ph` `create`, `consent` `{ "mode": "masked" }`, `ws` the project, `sp` the one Space),
posted to `/v1/projects/{projectId}/spaces/{spaceId}/memories` with `Content-Type: application/jose`, `Authorization: Bearer <bearer>`,
`Idempotency-Key`, `GB-Envelope-Proof` and `GB-Document-Page`, and `GB-Pages-Follow` on a page sent alone that others follow, the body the
compact envelope. Its payload is the canonical JSON of the page:

```
{ "content": <the page's text>, "memoryId": <32 lowercase hex, its first digit 0 to 7>, "provenance": { "docType": "pdf", "pageNumber": <decimal>, "pages": <runs>, "sourceDoc": "pdf_" <16 lowercase hex>, "version": <32 lowercase hex> }, "publishToSpace": true, "source": "document" | "said", "speaker": "person" | "agent" }
```

- `sourceDoc` is the document's, the same for each of its versions; random, never derived from its name or its content, which the
  core holds in clear.
- `pageNumber` is the page's number in decimal: from 1, each page's past the one before it, at most 2,147,483,647, the core's column.
  A page with no number given is numbered the one before it plus one, the first 1.
- `pages` and `version` are there exactly when the document is sent whole (`whole`), the same on each of its pages, and on none
  of a page sent alone, which says nothing of the other pages.
  - `pages` is the list of the version's pages, as runs: each a page's number, or two joined by a hyphen, the first below the
    second; the runs separated by commas, increasing, and apart by one page at least -- `1-3,5-8`, never `1-3,4-8` nor `1-1` --, so
    that a set of pages has one spelling; each number of `pageNumber`'s grammar; 256 runs at most (`MAX_PAGE_LIST_RUNS`). The
    page's own number is among them. A client lists the pages it is given, by their numbers: pages numbered 1, 3 and 4 are `1,3-4`.
    The list rides on every page, in its envelope, its job and its commit, and the core reads the pages outside it as one range of
    an index each: a version of more runs is refused before anything is sent, and the pages missing, sent empty -- each an empty
    page, which supersedes its own --, join the runs.
  - `version` is the version's id: 16 random bytes in lowercase hex, minted by the client for each version it sends, and never
    derived from the document or its content. It names the version and orders nothing: the order is the core's (below).
- `closes` is there only on a page sent alone, when the caller gives it (`closes`): the id of the version open on the document that
  the page closes, 32 lowercase hex, the same on each page of the call (below, "A version open").
- `publishToSpace` is there, `true`, only when the caller publishes the document to its Space (`publishToSpace`), on every page of
  the call: the core holds a document to the publication its pages ask, all alike. It is where its name sorts, after `provenance`, and
  the one boolean a page holds, written `true`.
- `source` and `speaker` are there only when the caller declares them (`source`, `speaker`), each of its list -- `document` or `said`,
  `person` or `agent`, as one memory's ingest declares them --, the same on every page of the call and every attempt of a page: the core
  refuses a page that declares otherwise than the pages of its version. Unless declared, the door's default; a value off its list is
  refused before anything is sent.
- **A page is never split.** `sourceDoc` with `pageNumber` is a page's supersede key in the core: a second envelope of the same
  page supersedes the first.
- **An empty page is sent empty**: a page of no character, or of white space alone -- the 25 code points of Unicode's White_Space,
  the `whiteSpace` of the vectors, never a pattern's `\s` (which takes U+FEFF) nor Python's `isspace()` (which takes U+001C to
  U+001F) -- is sent with the empty content, which the core reads as a page that holds nothing: no row is stored for it, and no
  model reads it. A PDF extractor gives such a page for a blank one. Any other character is text, sent as it is, an invisible
  one among them.
- The pages go one after another, in their order: a page is sent once the page before it was accepted.
- **`GB-Document-Page` names the page in clear**, as its provenance names it: `<sourceDoc>/<pageNumber>`, and `/<version>` on a
  page of a version sent whole -- `pdf_0123456789abcdef/3/` and the version's 32 hex, `pdf_0123456789abcdef/3` for a page sent
  alone --, on every page and every attempt of it (`packages/masker-wire/src/index.ts`, `documentPageText`). The core reads the
  document's session by it before the masking, so that the page is masked against the names its document's earlier pages
  proposed, and holds the masked provenance to it after: a header that names another page is refused, `400 invalid_request` (its
  issue `page_mismatch`), nothing written, and one outside its grammar the same (`malformed_document_page`). Beside `GB-End-User`
  it is refused before any statement, `400 invalid_request` (`end_user_with_a_page`), and both SDKs refuse the two together before
  any request: a document is its app's. A page sent without it is masked alone.
- **`GB-Pages-Follow: true` says that other pages of the document follow**, in clear, on each page sent alone but a call's last, on every
  attempt of it and in a resumption too; on the last as well where the caller says that a later call sends others (`pagesFollow`,
  `pages_follow`), which is taken only with pages sent alone; and on no page of a version sent whole, whose pages name their list. It is a
  hint of when the document's brief is asked for ([the data](../data.md#the-stages)), which no seal and no proof covers: any other value is
  as none, nothing is refused for it, and no reader, no order and no fingerprint turns on it (`packages/masker-wire/src/index.ts`,
  `PAGES_FOLLOW_HEADER`). A core of 1.0.x passes over it.

**Before anything is sent**, every page is read, and the document is refused, naming every page refused and its length, when a page
is past `MAX_CONTENT_UNITS` UTF-16 code units (20,000; `packages/masker-wire/src/index.ts`), or holds text no row can
hold, a NUL or an unpaired surrogate, in that order of precedence. An empty page is no refusal. The length is in UTF-16 code units, a TypeScript
string's `length`: a character outside the BMP counts two, a combining mark one, and the text is never normalized. A document is
never half sent for a page past that bound, the one the client counts; what to do with the page is the caller's.

The masker reads a page past `MAX_MODEL_TOKENS` (8,192; `services/masker/src/ner/tokens.ts`) of its model's tokens -- the subword
tokens its NER reads the text in, which the masker alone counts -- as it reads any page: whole, its rules, its readings and its
identities over the page, the model reading it in windows of at most 2,304 tokens; and answers it as one page under its number: one
masked text, one dictionary. No page within `MAX_CONTENT_UNITS` is refused for its tokens, whatever its script or its marks; the client
counts units alone. A page is one write: past the identities a page names (`MAX_ENTITY_ANCHORS`, 512; `packages/masker-wire`) it is
refused, `413 content_too_long` naming `too_many_identities`, as any page is. A page whose own work the masker cannot do in its call's
time on its machine -- a page dense in the model's tokens to the units' bound, ideographs or emoji, on a slow CPU -- is refused, `413
content_too_long` naming `content_too_slow` at `/content`, a refusal that lasts (`retryable` false, `fix_request`), given as soon as
the windows it read say so: the client stops the document at that page, to be sent smaller. A page that met a busy masker and ran out of
its time is `503 deadline_exceeded`, sent again to the client's budget of attempts (below), and so is one whose first window alone
outruns its call, on a processor too slow to read one, which the masker cannot tell from its model stopped, and one whose own work
outruns its call by less than its request spent before the call.

**Each page is sealed when it is sent**, and sealed again for each attempt, a new ephemeral key, IV and `mid` each time: `iat` is
the whole second of the client's clock at the sealing, an envelope living 60 s. A page keeps its memory id and its `Idempotency-Key`
across its attempts, both random -- the key a UUIDv4 in lowercase, never derived from the content, as the envelope's section says,
the memory id 16 random bytes in lowercase hex of a client's form (below, "A memory id") --, and no two pages share either: an
attempt after a lost answer is the same request, which the core answers with the job of the first time. A key the caller gives a
page, or that a stop given back names, is of that form, bare: the SDKs refuse one of another -- a quote in it among them, which a
header alone may wrap a key in -- by its name, `malformed_idempotency_key`, before any request.

**What an answer leads to** is read off its status and the problem's `retryable` and `action`, never a list of codes, so that a
code added later is handled by what it says of itself:

| The answer | What the client does |
|---|---|
| 202 with a `jobId`, and its `documentId` and `version` both or neither | The next page; the page's `jobId` and `repeated`, and its `documentId` and `version` where named, go in the result. |
| A problem with `retryable: true` | The same page again, resealed, with the same key, after its `Retry-After`. |
| A problem whose `action` is `reseal` | The same page again at once, resealed, with the same key. |
| Any other answer, a 413 among them, or one that is no problem | The document stops at the page, naming it, its status and its code, and the problem's `openVersion` when it carries one. |

`Retry-After` is read in whole seconds, by its name in any case, spaces and tabs around it aside; an HTTP-date, a fraction, a sign
or none at all is the client's default wait, 1,000 ms unless the caller sets another. A page's attempts, retries and reseals alike,
are within one budget, 5 sends unless the caller sets another: past it the document stops at the page, naming it and the last
answer's status and code, with no wait after the last attempt. A 202 whose `jobId` the client cannot read stops the document too,
rather than pass a page no job is named for, and so does one that names the document received without its version, or the version
without its document, which its contract binds: half a receipt is never read as none. A reseal reads the clock the client is given:
one the server finds ahead or behind is the caller's to correct, by the answer's `Date`, or the page's reseals spend its budget.

**When the document stops**, the error names the page, its memory id, its key, its attempts, the pages accepted before it, the
`speaker` and the `source` the call declared, null for none, and, on a document sent whole, its version, its id and its list; on pages
sent alone that close a version, `closes` as the call gave it; on a refusal whose problem carries `openVersion` (`409 version_open`),
that id; the pages after it were never sent. Sent again from that page, the page given its number, its memory id and its key -- and
the declaration, and the version or the `closes`, the error names, which its payload held --, the document goes on: a page whose answer was lost is answered with the job of the first time, or, once that job's row is gone
(below, "A memory id"), admitted again; without them, the same key with another payload, `422 idempotency_key_reused`. A page given no number would be numbered from 1 again, and would supersede another page. A transport that throws, or answers
no status, stops the document as a refusal does, with what it threw as the cause.

**A document sent whole** (`whole`, false unless the caller sets it) names its version's pages: each of its pages carries `pages` and
`version`, and the version replaces the writer's document in its Space whole, at its first stage (below): it holds each page of its list,
and no page outside it -- before its first page, in a gap between two runs, past its last --, whatever the version before held there. A
document is its writer's, in its Space: another writer's document, or the same pages in another Space, is a document of its own, which no
version of this one reaches. A version whose pages ask another publication to the Space than the document's committed versions, or two,
is refused whole at its first stage, `publication_changed`, and the document stays as it was.

**The order is the core's, taken at each request's receipt, before any masking**, never the client's clock nor what the masking took: each
request takes a ticket at the door, in the order of the calls whatever connection makes them, and a document's writes are ordered by those
tickets ([the data](../data.md#receipts-and-versions) says how). A version's place among its document's versions is its first admitted
page's ticket, whichever page that is; every other page of it takes its number, whenever it comes. The clients send a version's pages one
after another, each after the answer to the page before it, so that a version's first admitted page is its first received; a client that
sent them at once would order the version by whichever of its pages the core admitted first. A page of a version not received whose ticket
is below the ticket of its document's newest received version is overtaken: nothing of it received, held or written, its job succeeding at
once with `written` 0 and `unchanged` `older_version`, and its 202 naming version 0; its version is recorded so, and every later page of it
is overtaken too, whatever its ticket, as is every page of a version that is over (below). A page sent alone and a memory written again are
overtaken alike. A page asked again under its key finds its job as it is; a request sent again after an answer a retry may clear -- a 503
before any job -- is a new receipt, ordered after the versions received in between. Every page of a version names the list the version was
first admitted with; a page naming another list writes nothing, its job succeeding with `written` 0 and `unchanged` `another_list`.

**Of two writes of one page, the one received last wins, whichever job the worker runs first.** A page is its writer's, in its Space:
another writer's page, or the same page in another Space, is a page of its own. The pages of a newer version are newer than every page of an
older one, whenever each was admitted; of two sends of one page of one version, under two keys, the later received; and a page sent alone is
newer than the pages of every version received before it, and older than those of every version received after it. At the commit a write
older than another on its page never writes over it, nor brings back what it retired, whichever commits first; its job succeeds with
`written` 0 and `unchanged` `older_version`. A write that writes nothing takes nothing from the write before it, which is then the page's: a
page refused, a job failed for good, a version refused, a write the order set aside. An empty page, and a version's retirement of the pages
outside its list, are writes of their pages: an older write that commits after them writes nothing there. What the core holds once the
versions received have committed is the same in every order of the jobs, for no two writes of one page share a memory id: the core refuses
the second (below, "A memory id"). Two things alone may go by that order: which publication is the document's, where its writes ask two; and
whether a page outside the list of a version goes, where a page sent alone closed that version short. A page's job says what was done of its
write when the job ended; what the core holds now is read from the core.

**A version open.** A version is open on its document from the admission of its first page until every page of its list has been admitted, a
newer version of the document has been admitted, a page sent alone closes it, or a week has passed with no page held for the document. While
a version is open, a page sent alone received after it is refused, `409 version_open`, with the open version's id in the problem's
`openVersion`, nothing of it written -- one received before it is older than it, and overtaken, above --: the client stops at the page
(`PageRefused`, its `openVersion`). It sends the page again once the version is closed -- its last page sent, or a newer version sent --, or
closes the version itself: the page sent again with `closes` the open version's id. A page sent alone that names in `closes` the version
open on its document closes it and is admitted, a version of its own, complete at once, whose list is the closed version's and its own page:
the pages the closed version received are written with it. One that names another version is refused, `409 version_open`, with the id of the
one open; one that names a version when none is open is admitted. No page of a version is refused for a version open, and one of a newer
version closes the open one.

**A version that is over**, closed in any of these ways short of its last page, takes no page: each page of it that comes after is
overtaken, as above, its 202 naming version 0, so that the pages left never complete it without the first ones. So a client reads the
`version` of each page's answer, above all after a resumption: 0, for a version's page, says that nobody reads that edition whole, and it is
sent again from its first page as a newer one, `whole` with no `version` given. `ingestDocument` goes on to the last page, and gives back
each page's `version`. What is open and what is over is decided from the admissions, and from the pages of the version that wait for the
others -- held, or refused within the day, for their sender goes on --, never from what a first stage came to.

What the core holds of the document, once the first stages of the versions received have run:
- **The moment of the change is the commit of the version's first stage**, not a page's 202, which admits the page alone, its job `queued`
  until a first stage reads it. The stage runs once the version is complete, every page of its list admitted -- a page sent alone is
  complete at once --, and commits the version as one: a version sent whole as its own pages, every one of its list and no other; a page
  sent alone as that page and, of each other page of its list, the newest write that stands of those admitted on it for an earlier version,
  declared as the version is (below), and never older than the write of that page committed last, else the page as the version a reader sees
  holds it, and no page outside the list. Until that commit a reader reads the version before whole, and from it the new version whole; its
  brief and its records follow, each in a stage of its own, the brief of a page that others follow once they have come ([the
  data](../data.md#the-stages)).
- **A page refused at the stage** was held under a key that has ended, or masked before an erasure of a person in its project, before a veto
  of one of its identities or under a masking profile that left more in clear, or is one its contract refuses by then. Sent alone it is
  refused alone: the newest write before it that stands is the page's, and where none does the document keeps its page as it was. A write
  under it that asks another publication than the version does not stand either, and is refused, `publication_changed`. **Of a version sent
  whole it refuses them all**: the document stays as it was, and each page's job ends `refused`, one that does not stand by its own reason,
  the others by that of the first of them, `invalid_request` with no path where that one is a place in a body not theirs. The rule is the
  same where the stage that reads the version first is that of a page sent alone after it: the version stands under that page whole, or not
  at all. Where it is that of a newer version sent whole, the pages held end `older_version`, as above, and one that an erasure had refused
  before keeps its reason: so no one page's job tells how a version sent whole ended, and a client follows them all. A version that a page
  sent alone closed short of its last page is no such version: what it had is written by that page's stage, each page refused by itself, the
  one that closed it too. So a version goes with one key, and one that another key goes on with is sent again from its first page, as a
  newer one; a person's pages are the person's, whichever session sends them. A version refused, or a stage failed for good, leaves the
  document as it was.
- **An empty page** stores nothing, and retires the earlier version's same page, its job succeeding with `written` 0. No model's
  extraction decides whether a page is written: the first stage writes its passages and their vectors, and the brief and the records a
  model extracts follow. A page's job that wrote nothing says why in `unchanged`, `older_version` or `another_list` (above); the third
  reason a job can give, `erased`, is a typed write's last stage's, every record it held taken by an erasure (`UNCHANGED_REASONS`,
  `packages/surface/src/schemas/jobs.ts`).
- **A document stopped partway** leaves its version incomplete: nothing of it is written, and a reader reads the version before whole
  until the version completes -- the resumption (below) sends the rest of its list --, or a page sent alone closes it with what it received;
  a newer version admitted meanwhile ends it for good. Once a week has passed since the newest page held for its document was admitted, each
  page held for no first stage to come fails, `version_incomplete`, nothing of it written, and the version open on the document is over with
  them: its other pages, sent after that, are overtaken.
- **A version declares one writer**: every page of it declares the speaker, the source and the host its first page did, and a page
  sent alone, which keeps the pages of the newest version, declares as they do: a page declaring otherwise is refused, `400
  invalid_request` (`writing_mismatch`, the member by its place), nothing of it written. A version declared otherwise than the version a
  reader sees carries none of its pages: each page of its list it does not write -- one not sent before a page sent alone closes it, or
  one refused at its stage -- is retired at its first stage's commit, never read under another writing.
- **The resumption** is the page the stop names, given its number, its memory id and its key, the pages after it, `whole` again and
  the stop's `version`, its id and its list: each page carries the same list and the same id, so that the pages are the same
  version's, and a page the core had is answered with the job of the first time. The pages given are the list's pages from the first
  given to its last, none skipped; a page past a gap is given its number. Without the stop's `version` the pages are another version,
  newer, whose list is the pages given: it would retire the pages before them.
- **Two versions sent interleaved**, two syncs of one document: the version received last -- by the first of its pages the core admitted,
  whichever -- is the newest, and closes the other, whose pages that come after are overtaken: the newest is written whole once every page
  of its list has been admitted, whichever job runs first, and the other's pages its first stage reads end `older_version`. Written one
  version after the other, the later is whole once its first stage has committed.

## A memory id

A memory id names one write's family in its Space. It is 32 lowercase hex of one of two forms, which the top bit of its first digit
tells apart (`packages/masker-wire`, `CLIENT_MEMORY_ID` and `MEMORY_ID`): a client's, its first digit 0 to 7, and the reserved form, 8
to f, the product's own, in which it mints every other family's id: `stageJobOf` (`services/core/src/ingest/contract.ts`), for one,
derives the id of a version's stages from the document's id and the version, and [the formats](../formats.md#ids-and-cursors) list
each. A write binds a client's form alone: one whose memory id is of the reserved form is refused, `400 memory_id_reserved` (its
`action` `use_new_memory_id`, `retryable` false), nothing of it written, on every route that takes a write's memory id. No id is of both
forms, so no id a write names is one the product minted, whatever a client computes. A search's row names its passage by its document,
`documentId` (`doc_` and 32 lowercase hex), and a job its `documentId` and its `version`, never the memory id its write bound. A turn's
reply carries memory ids, among them its own, `message`, of a client's form, and, of the reserved form, the id of each fact it remembered,
`memoryId`, and a publication's `memoryId` and `from`; a reply names a record by its Space and its id, of the reserved form too.

The first write the core admits under an id binds it, in its Space, to that write's writer and to what it names -- a page, or its memory
alone, a write of no source --, whatever its job does after (`core.memory_ids`, `services/core/src/repositories/maskedIngest.ts`). A
page's memory id is that page's write alone: the client mints a new one for every page and keeps it across the page's attempts with its
key (above, "Each page is sealed when it is sent"). Another write under the id is refused at the route, nothing of it written, `409
memory_id_taken` (its `action` `use_new_memory_id`, `retryable` false), when the id is another writer's, when a page took it, or when
the write names a page itself: another page, the same page under another key, another writer's write, a memory of no source under a
page's id. So no two pages of a Space, and no two writes of one page, share a memory id. The core admits under an id taken one kind of
write alone: a memory of no source -- its payload with no `provenance` -- under the id a memory of no source of its writer took, the
memory written again under its id, a version of its own that replaces the one before whole. Of two such writes the one received last
wins, whichever job the worker runs first, as of two writes of one page. A request under a key that names a job already is answered by
its key, never by what its memory id is bound to: asked again, the same request is no other write, answered with the job of the first
time; another request under that key is refused, `422 idempotency_key_reused`, nothing of it written either. Once that job's row is
gone, a retention after its end (24 hours), the same request is still no other write under its memory id: the core admits it again, a
job of its own. What the request alone decides comes before its key, as a body of no grammar does: a memory id of the reserved form is
refused, `400 memory_id_reserved`, whatever its key names -- on the sealed route by the masker, whose reading of the envelope comes
before any comparison of its fingerprint, on the masked route before any statement --, nothing of it written.

A client mints a page's memory id in its form, 16 random bytes in lowercase hex, the top bit of the first digit cleared and the rest as
it is (`inClientForm`, `in_client_form` in Python, which refuse a text of no memory id's grammar; the vectors' `memoryIds.clientForm`,
each first digit beside what it becomes), and refuses a caller's memory id of the reserved form, as one of another grammar, before
anything is sealed or sent: a `TypeError`, a `ValueError` in Python, that names the page. At `409 memory_id_taken`, and at `400 memory_id_reserved`, which
only a client that mints its ids its own way can meet, a client does what the answers table says of any other answer: the document
stops at the page, naming it, its status and its code (`PageRefused`), the pages before it accepted and those after it never sent.
Sending that page again is the caller's decision, with a new memory id of a client's form: the refusal left nothing, so its key may
stay. A resumption gives the page its memory id with its key, as the stop names them: once the core had the page, its memory id under
another key is a second write of it, and is refused.

## Each function, in both clients

Each function of this text a client calls, by its name in each client's package, `packages/client/src/index.ts` and `genesysbrain_client`
-- a name in bold on its SDK's entry too, `packages/sdk/src/index.ts` and `genesysbrain` --, beside the groups of
`packages/client/vectors.json` that prove it, each a path of the file's members. A row's names pair in their order, the two of a pair
in bold alike. Both clients' suites read this table (`tools/clients/parity.test.ts`, `packages/anchor/python/client_vectors_test.py`)
and are red where a name is no function of
its entry, a function an SDK's entry takes from its client's package is not in bold, a path is not the file's or holds nothing, or a group
of the file -- each of its members but its keys and its warning, or, where one is an object of lists or objects, each of those -- is no
row's. Each group's proof runs its cases through the client's entry it is handed, a function that draws the platform's randomness -- a
key, a salt, a memory id, an envelope's ephemeral key, IV and `mid` -- on the file's draw where the file holds one, what it wrote compared
with the file's; each client runs every proof with the table's functions recorded where it calls them
(`packages/client/src/vectors.test.ts`, `packages/client/src/document.test.ts`, `packages/anchor/python/client_vectors_test.py`), and is
red where a row names no group, a group a row names has no proof, a proof calls a function no row of its group names, a row's
function no proof of its groups calls, or a group's proof calls none of its row's functions: so that a function one client lacks, a
row left out, or a group a row names that proves another function, cannot pass. The steps inside them, a frame read and a handle's
text among them, the vectors hold through the functions that take them; what an SDK does around them, the `Date`'s correction, the
mark's pad and a payload held to its grammars before it is sealed, `packages/sdk/vectors.json` holds.

| What | TypeScript | Python | Vectors |
|---|---|---|---|
| Base64url, in its one spelling | `toBase64url`, `fromBase64url` | `encode_base64url`, `decode_base64url` | `base64url` |
| A key's thumbprint | `thumbprintOf` | `thumbprint` | `thumbprints` |
| The client's key, and its PKCS#8 | **`generateClientKey`**, **`importClientKey`**, **`importClientKeyPkcs8`**, **`exportClientKey`** | **`generate_client_key`**, **`load_client_key`**, **`load_client_key_pkcs8`**, **`export_client_key`** | `pkcs8` |
| A credential's digest, `sid` | `credentialDigest` | `credential_digest` | `envelopes` |
| `htu`, and an origin's one form | `htuOf`, `originProblem` | `htu_of`, `origin_problem` | `origins` |
| The commitment | **`newNonceSalt`**, **`nonceCommitment`** | **`new_nonce_salt`**, **`nonce_commitment`** | `commitments` |
| The exchange's proof | `exchangeProof` | `exchange_proof` | `exchangeProofs` |
| A request's proof | `requestProof`, `effectHeadersDigest` | `request_proof`, `effect_headers_digest` | `requestProofs` |
| The rotation's two proofs | `rotationProofs` | `rotation_proofs` | `rotationProofs` |
| The proof of a key at its issue | `keyProof` | `key_proof` | `keyProofs` |
| The envelope, `gbenv/1` | `sealEnvelope` | `seal_envelope` | `envelopes`, `ids` |
| The envelope's detached proof | `envelopeProof` | `envelope_proof` | `envelopeProofs` |
| The reply key | `generateReplyKey` | `generate_reply_key` | `replyKeys` |
| The encrypted reply, `gbcrep/1`, opened | `openReply` | `open_reply` | `replies` |
| The rendered reply, `gbreply/1`, opened | `openReply` | `open_rendered` | `rendered.signers`, `rendered.frames`, `rendered.honest`, `rendered.refused` |
| The values beside the tags | `rendered` | `rendered` | `rendered.honest`, `rendered.refused`, `rendered.members` |
| A text's tags and handles | **`tagsIn`** | **`tags_in`** | `rendered.renders` |
| A text of the client's own beside the values received | **`render`** | **`render`** | `rendered.renders` |
| What a person reads | **`shownText`** | **`shown_text`** | `rendered.shown` |
| A document, page by page | `ingestDocument`, `newDocumentId` | `ingest_document`, `new_document_id` | `document` |
| A memory id | `newMemoryId`, `inClientForm` | `new_memory_id`, `in_client_form` | `document.memoryIds` |
