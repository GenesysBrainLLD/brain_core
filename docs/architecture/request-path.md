# A request's path

This page covers a request's path from a client through the edge, the core and the masker to the model provider and back: where a
credential and a key are checked, where a Space's read and write are decided, and where the clear is given. The map of the repository
and its dependency rules are in [repository.md](repository.md); the schema and the ingest's stages in [data.md](data.md); what each
format on the wire and in the store holds in [formats.md](formats.md); the gates and how the lessons run in
[building-and-checking.md](building-and-checking.md). What the masking does for a user, and what it leaves, is the guide's:
[masking](../guide/masking.md) and [limits](../guide/limits.md).

## The processes and their doors

| Process | Entry | Serves | Calls |
| --- | --- | --- | --- |
| The core's API | `services/core/src/process/apiMain.ts`, which runs `api.ts` | the public plane, HTTP behind the deploy's proxy; the internal plane, on the channel's mTLS | Postgres, the masker, the vectors' model, the identity provider |
| The core's worker | `services/core/src/process/workerMain.ts`, which runs `worker.ts` | no client: the ingest's worker, and the runners of erasures, identity steps, deletions and upkeep | Postgres, the masker, the models of the ingest's stages and of the vectors |
| The masker | `services/masker/src/server/main.ts` | the core, on the channel's mTLS; a client that does not seal, at the edge | the core's internal plane, for the edge; the NER and the judge; the chat model; the release's destination |
| The NER runtime | `services/masker/ner-runtime/server.py` | the masker, on a Unix socket or the loopback: `POST /v1/detect` | nothing |
| The judge runtime | `services/masker/judge-runtime/server.py` | the masker, likewise: `POST /v1/score` and `POST /v1/propose` | nothing |

A client reaches the product by one of two doors:
- A client that seals -- the SDKs, the CLI, the local MCP -- calls the core's public plane. Its envelope goes on to the masker unopened:
  the core holds no key that opens it, and its configuration names no secret of the masker's (`tools/custody/coreHoldsNoKey.test.ts`).
- A client that does not seal -- a plain HTTP client, a hosted MCP's host -- calls the edge, a listener of the masker's process, which
  asks the core on the internal plane.

The masker owns no table and holds no database credential (the invariant `masker-owns-no-table` in `index/invariant.jsonl`, and
`./tools/check-grants`). What it needs of the core arrives over the wire. The core writes what it keeps, and stores sealed what the
masker must find again.

Each service's start judges the files its settings name with one module, `packages/masker-wire/src/settingFiles.ts`. A secret's file
is opened without following a link, and refused where another than its owner may reach it. A TLS identity is checked as its peers'
handshake checks it, then by a handshake the identity makes in memory with itself (`heldToItsHandshake`). A refusal names its setting
and a closed reason (`SettingRefused`). Neither service starts outside UTC.

## The client's side

The SDKs, the CLI and the local MCP call no operation written by hand: each calls through a table generated from the surface's
declaration, which [building-and-checking.md](building-and-checking.md) says how to make again. What a client adds to an operation is
read off its declaration -- `x-gb-secret`, `x-gb-repeatable`, `x-gb-cli-output` -- never off its name (`tools/clients/generate.ts`,
`apps/cli/src/output.ts`).

The CLI (`clientOf` in `apps/cli/src/context.ts`) and the local MCP (`apps/cli/src/mcp/server.ts`) call through the TypeScript SDK's
client, `GenesysBrain` (`packages/sdk/src/client.ts`). The signing, the sealing, the retries and the checks of an answer are the SDK's;
the CLI has none of its own.

## The core's boundary

`services/core/src/http/server.ts` is the boundary of both planes, and `createCoreListeners` (`services/core/src/http/application.ts`)
composes their two listeners.

### Routes

A listener's routes are its plane's operations whose `x-gb-stability` is not `planned`, each served by the handler of its operationId.
When it builds a listener, `compiledRoutes` refuses:
- a handler for an operation the plane does not serve, and a served operation with no handler;
- a route's own deadline outside 1 ms to `LONGEST_DEADLINE_MS`;
- a route that reads a body and bounds no structure;
- a form read where the declaration takes none, or none where it takes one;
- a path segment in braces that names no declared parameter;
- two routes of one method whose templates take the same paths.

That refusal fails the process's start. The index's route table (`tools/indexer/routes.ts`) is generated from the same composition and
declaration, and fails its generation the same way.

### Before a route runs

Node's parser refuses some requests before the listener sees them: 400 for a malformed request, 431 for headers past `maxHeaderBytes`,
413 for chunk extensions past Node's bound, 408 for headers that never finish. The core answers them, and so does the edge, as Node would
(`clientError`; `answerUnread`, `packages/line-writer/src/requestId.ts`), with the request's id beside and its line in the log: they carry
no problem and no `no-store`.

Then the listener, in this order:
1. A connection's requests reach their routes one at a time. No request read behind an answer that closes the connection reaches one.
2. A request whose socket cannot be written reaches no route and gets no answer (`http_unanswered`).
3. An HTTP/1.1 request with no `Host` is 400 `invalid_request`, its issue `no_host`, its connection closed: the listener's own refusal
   (`requireHostHeader: false`), a problem of the table. A request with two `Host` fields is served, Node keeping the first, and so is
   one with an empty `Host`: no route of the core reads the `Host`.
4. An `Expect` other than `100-continue` is 417.
5. A path no route takes is 404; a method the path does not serve, 405 with `Allow`; `OPTIONS`, 204 with `Allow`. `HEAD` is the GET
   route without its body.
6. A header's text the store cannot hold, a NUL or an unpaired surrogate, is 400 `unstorable_text`.
7. A path or query parameter outside its grammar is 400 `invalid_request`; one the operation does not declare is named by its place.
8. `Handler.refuseUnread` applies what the route refuses from its headers and its channel's peer alone, before any statement: a bearer
   of no credential's shape, or a peer that is not the masker on an internal route.

An answer made before the body is read discards the body as it comes (`discardedFor`). A body declared or arriving past the route's
bound is 413 `body_too_large`, and the connection closes once the answer is out. A connection the boundary closes is read on after its
answer, its bytes discarded, for `LINGER_MS` (5 s) and at most `LINGER_MAX_BYTES` (16 MiB): destroyed with bytes unread, it would be
reset under a client still sending, the answer lost.

A JSON body's depth, values and keys are counted on its bytes before it is decoded (`services/core/src/http/bodyStructure.ts`).
`JSON.parse` makes every value before anything can refuse it, and brackets nested millions deep exhaust the heap inside the parse. Each
route bounds that structure at twice its largest valid body's, the masked ingest's at twice a page's at its bounds (`LARGEST_INGEST_BODY`,
`services/core/src/http/ingestBody.ts`); a body past it is 400 `body_too_complex`. A body that is not JSON is 415; a malformed one,
`malformed_body`.

### Deadlines

A request's deadline starts once its headers are read and it has its turn on its connection: `REQUEST_DEADLINE_MS`, 20 s. A route may
move it once (`extendDeadline`), up to `LONGEST_DEADLINE_MS`, 90 s, for a search or a turn that asks for an answer. The deadline bounds
the body's arrival and the route's work.

At the deadline, or when the client goes away, the request's signal aborts. A route hands that signal to everything it starts: its
statements through `database.forRequest(signal)`, each model call through its `signal`. What a statement does then is in
[A request's end and the database client](#a-requests-end-and-the-database-client).

The answer is 503 `deadline_exceeded` with `Retry-After: 5` (`DEADLINE_ANSWER`), or 408 `request_timeout` where the body had not
arrived (`RECEIPT_TIMEOUT_ANSWER`). A route that does not end at its signal is answered by the boundary alone one second later
(`DEADLINE_GRACE_MS`), its outcome `route_did_not_end`. `createCoreListeners` refuses a request deadline longer than the server's
`statement_timeout`, a route's own longer deadline aside: the server would end a statement before its request's deadline.

The listener's own bounds are `SERVER_BOUNDS`:

| Bound | Value |
| --- | --- |
| `headersTimeoutMs` | 10 s |
| `requestTimeoutMs` and `socketIdleTimeoutMs` | 10 s plus `LONGEST_DEADLINE_MS` |
| `checkIntervalMs` | 1 s: how late Node's 408 can come |
| `keepAliveTimeoutMs` | 5 s |
| `maxHeaderBytes` | 16 KiB |
| `maxConnections` | 1,024 |

### Answers and lines

Every refusal of the core is `application/problem+json`, made in one place from the problem table (`PROBLEMS`,
`packages/surface/src/problems.ts`), but where an operation declares a status's refusals in OAuth's own form: there -- the 400 of the
hosted MCP's authorization, of the identity provider's return, of the consent and of the token endpoint, and the token endpoint's
401 -- a refusal is JSON of OAuth's members, `error` and `error_description`, and a problem of the table, the boundary's own among
them, is written as OAuth's `invalid_request`, its title the description (`inForm`). The boundary serializes a route's refusal once
and holds those bytes to the declared Problem schema and to the table (`asWritten`), or to that form. A refusal that is not a problem
of the table, at its status and with its members, nor in that form, is answered 500 `internal`, its outcome `not_a_problem`.

An issue names where a request is wrong, in the schema's words, never with a value the request carried. A member or a query parameter
the operation does not declare is named by its place alone. An answer carries at most `MAX_ISSUES` (16) issues, within
`MAX_ISSUES_BYTES` (2,048) of JSON (`services/core/src/http/problem.ts`). The route suites' harness
(`services/core/src/http/testing/refusals.ts`) holds every answer of 400 and more to the table, and to the codes its operation declares
or the boundary's own (`BOUNDARY_CODES`).

Every answer carries `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`; a page also carries `PAGE_POLICY` and
`X-Frame-Options: DENY`. Each request writes one line, `http_answered`: its plane, operation, method, status, duration, caller, problem,
outcome and pool. A refusal's reason is its route's `outcome`, written on that line and never sent. The `caller` is the client of the
product's own that the request's `User-Agent` names, a name of a closed set and its release's numbers (`clientNamed`,
`packages/surface/src/userAgent.ts`), and the id of the API key it called with, which each route a key may call tells the boundary as soon
as its first statement found the key holding (`calledWith`, `services/core/src/http/server.ts`), with no statement for it. A session tells
nothing, and where no key calls the client is left out beside an id of the outcome's (`OUTCOME_IDS`, `services/core/src/log/events.ts`),
whose row says whose request it was.

## The edge

The edge (`services/masker/src/edge/`) is a listener of the masker's process for a client that does not seal. TLS ends there, never in
the core: a WebPKI certificate of the edge's name, TLS 1.2 at the least. The edge shares the masker's custody, model turns, NER, clocks
and logger, and asks the core on the internal plane (`services/masker/src/edge/core.ts`, TLS 1.3, the core's identity checked). It
serves the ingest, a job's state, the Spaces, the search, the identities' list, its served document, the hosted MCP's Protected Resource
Metadata (RFC 9728) and the hosted MCP (`services/masker/src/edge/mcp/server.ts`). Anything else is 404, 405 with `Allow`, or 204 to
`OPTIONS`.

Before the body, in this order (`services/masker/src/edge/server.ts`):
1. Two `Host` or two `Authorization` fields: 400 `invalid_request`, its issue `repeated_field`, before anything else (`repeatedField`,
   `services/masker/src/edge/request.ts`).
2. The limits per address and in total, failing closed.
3. The route, the MCP's `Origin` and the query.
4. The credential's form (`presentedCredential`), then any `GB-End-User`, 400 `invalid_request`, its issue `end_user_of_a_key`: an end
   user is an API key's, and no key's request gets past the credential's form.
5. The media type.
6. The operation's idempotency key; at the hosted MCP, an `MCP-Protocol-Version` that names none of the protocol's revisions it speaks.

Then the body, its structure counted, and the work (`services/masker/src/edge/work.ts`), where the core decides whether the credential
is live. A client that sends `Expect: 100-continue` is invited there and no sooner.

| Bound | Value |
| --- | --- |
| `CONNECTIONS_PER_ADDRESS` | 64 connections of one address |
| `FIRST_REQUEST_MS` | 10 s for a connection's first request |
| `EDGE_BODY_MAX_BYTES` | 256 KiB |
| `EDGE_DEADLINE_MS` | 25 s |
| `EDGE_ANSWER_DEADLINE_MS` | 25 s plus `ANSWER_REQUEST_MS` (90 s), for a search that asks for an answer |

A request past its deadline is 503. A 401 carries its challenge; at `/mcp` a refusal is JSON-RPC's. Each request writes one line, with
no bearer, address or content. What the core refused passes on as its code where the operation declares it; a ticket the core refused,
or the peer at a call that reads one (`channel_refused`), and the channel's own failure, are 503 `unavailable`. An answer, or its
reason, takes a bucket of its own -- a subject's and a host's -- before its question is masked (`services/masker/src/edge/limits.ts`).

### The two eras of the MCP

Both MCP servers take a host of `2026-07-28`, whose every request names its revision in its `_meta`, and one of an older revision, which
opens with `initialize` (`packages/surface/src/mcp.ts`, the revisions and how a message says which it is of). The revision chooses how a
message is read and how its answer is dressed, in each server's one handler; nothing below it is told, and each tool has one path. The local
server (`apps/cli/src/mcp/server.ts`) is an older host's from its `initialize` to its process's end, and answers a request of `2026-07-28`
as such all the same. The hosted one keeps nothing between two requests, no session minted: each says its revision by its header, or by none
where an older revision has none. Both read a message's id by the same function (`idWritten`), as its host wrote it, a number past what a
double holds among them, and every message of JSON-RPC's names it so, the edge's own refusals around the hosted server too, once the body is
read (`rpcRefusal`).

Every request the hosted server answers with anything of the installation's is admitted by its credential, which the core reads:

| A host's request | Calls to the core |
| --- | --- |
| `server/discover`; `initialize`, `notifications/initialized` and `ping`; the list of tools; any other notification | 1, `/v1/edge/credential` |
| A call of `genesysbrain_get_job` or `genesysbrain_spaces` | 1, its read |
| A call of `genesysbrain_ingest` or `genesysbrain_search` that passes the edge's checks | 2, its admission, then the enqueue or the search; an ingest whose Space's epoch turned between them, or whose key was written under meanwhile, both again, once for each; the same call of the ingest made again, its admission alone ([the same call](#the-same-call-at-the-hosted-mcp)) |
| A `GET` or a `DELETE`, 405; a refusal of the protocol; a tool's arguments off its schema or refused by the edge's reader; a write that copies a 65th tag | none |

So an older host connects in three calls, its opening, its notification and its list, where one of `2026-07-28` makes two or one, and a
tool's call makes the same for both.

## Credentials and keys

### Sign-in: the session exchange

The identity provider is asked only where a person signs in, never at a data-plane request:
- at `POST /v1/sessions`, the exchange (`services/core/src/http/authenticationExchange.ts`);
- at the hosted MCP's authorization server: its sign-in, and its token endpoint, which asks the user's state at every mint
  (`services/core/src/oauth/tokens.ts`);
- in the operations on a subject's sessions, which are the account's and never a request's (`services/core/src/session/subjectSessions.ts`):
  a logout everywhere ends the subject's sessions at the provider first.

The exchange, in order:
1. The provider's token travels in the body, never in `Authorization`, which every other route reads as a session's bearer.
2. What needs no provider is checked in memory first, so a request that cannot bind costs the provider nothing: the body (400), the
   client's key and nonce salt (`exchange_key_required`), and the client's proof over the method, the target, the token and the key
   (`exchange_proof_invalid`, `exchangeProofHolds`).
3. The identity port's `admit` is asked once: the token verified locally, then one question to the provider, RFC 7662 introspection of
   that token.
4. The token's `nonce` must be the commitment to the client's key (`commitmentRefusal`, `packages/seal/src/commitment.ts`): the client
   opens the provider's flow with a hash of its key's thumbprint and a 16-byte salt, and the mint recomputes it. Whoever saw the token
   cannot bind a key of its own to it, nor lower it to no key.
5. The mint's one transaction (`services/core/src/session/mint.ts`) inserts the session with the key in its INSERT. The bearer is
   answered once: 201, with `pragma: no-cache` beside the boundary's `no-store`.

A refused token or subject is one answer, 401 `unauthorized`, its reason in the outcome. The request's signal stops the provider's
question, never a begun transaction: a client gone after the insert gets no answer for a session that commits, and that session ends at
its lifetime. A session lives at most `SESSION_LIFETIME_SECONDS_MAX`, an hour; the body's `use` asks the data plane's session or an
administrator's, which lives at most `ADMIN_SESSION_LIFETIME_MAX_SECONDS`, 15 minutes. An exchange that closes a compromise
(`closeCompromise`) ends the subject's sessions at the provider first (`endAtProvider`), then, under the subject's exclusive lock,
revokes its sessions and keys and closes its families.

Three rules of `.dependency-cruiser.cjs` keep the provider off the request path:
- `session-mint-only-in-the-exchange`: only the exchange imports `services/core/src/session/mint.ts`;
- `session-reader-without-the-identity-port`: `services/core/src/session/sessions.ts`, the read interface every request path is handed,
  reaches no module of `packages/auth-server`;
- `account-operations-off-the-request-path`: `services/core/src/http/` reaches no `services/core/src/session/subjectSessions.ts`,
  through any module between.

### The identity port

`packages/auth-server` is the only module that knows which provider is behind the issuer. Its `src/index.ts` is its only importable file
(`auth-server-single-entry`), and only its `src/oidcVerifier.ts` and `src/jwks.ts` import an identity library
(`oidc-only-behind-the-server-barrier`).

The constructors that entry exports (`createTokenVerifier` and its siblings) close over the system clock and the bounded HTTPS
transports, none of them a parameter. A clock a caller supplied would make every token valid for ever; a transport would point the root
of trust elsewhere; a POST would answer for the provider. Only the package's own suites reach the inner factories that take those seams
(`createOidcTokenVerifier`, `VerifierDependencies`), to drive a key's rotation, a stale key set and the provider's answers with no
network and no sleep; `auth-server-single-entry` keeps every module outside the package from them.

Its port returns a closed record, `VerifiedSubject` (`packages/auth-server/src/verifiedSubject.ts`): the subject, the e-mail, whether
the e-mail is verified, and the nonce. No claims bag reaches the application, so authorization cannot move into the provider's tokens:
what a subject may do is decided by `packages/kernel-authorization`, from the core's tables.
`packages/auth-server/src/providerAgnosticPort.test.ts` scans the shipped code for the names of authorization claims, and mints a token
stuffed with them to prove none survives.

Its configuration (`packages/auth-server/src/configuration.ts`; variables `GENESYSBRAIN_OIDC_*`, their names asserted in
`configuration.test.ts`) closes a verifier's traps:
- the issuer and the audience are pinned, a token's `iss` compared byte for byte;
- the key set's address, and the provider's introspection, token and end-sessions addresses, are pinned and https, never read from a
  token or a discovery document;
- the algorithms are a non-empty subset of `signingAlgorithms.ts`, so `none` and HMAC cannot be asked for;
- the clock's skew, a retired key's freshness, the refetch's cooldown and the token's age each have a ceiling;
- the client's secret is no property of the configuration (`clientCredentials.ts`), so no serialization of it carries the secret.

The key set is fetched once for every verification in flight, bounded by its own 3 s and 64 KiB, following no redirect, and never
cancelled for one caller (`packages/auth-server/src/jwks.ts`). `packages/auth-server/src/testing/hostileTokens.ts` mints the tokens a
verifier must refuse with the platform's primitives, never the verifier's library.

### A session's reads

`services/core/src/session/sessions.ts` is the interface a request is handed: `prove`, `resolve`, `logout`, `rotate`. A request reads
its session in the statement it makes anyway; the read asks no provider and writes nothing. A session's bearer is `gbs_` and 43
base64url characters (`SESSION_BEARER`); a bearer of another shape is refused unread, `malformed_bearer`, with no statement. Nothing is
cached, and every refusal is 401.

`services/core/src/repositories/sessionPredicate.ts` holds the one predicate of a live session: the digest presented, not revoked, its end
after the instant and, under a request's proof, bound to the key that proof verified with.

### The bearer secret

| Prefix | Credential | Minted in |
| --- | --- | --- |
| `gbs_` | a session | `services/core/src/session/mint.ts` |
| `gbk_` | an API key | `services/core/src/keys/apiKeys.ts` |
| `gbe_` | an edge credential: a session's child, or an MCP host's | `services/core/src/http/edgeTokenRoute.ts`, `services/core/src/oauth/tokens.ts` |
| `gbr_` | an MCP host's refresh token | `services/core/src/oauth/tokens.ts` (`REFRESH_TOKEN_PREFIX`) |

The first three are `BEARER_PREFIXES` (`packages/masker-wire/src/edge.ts`). Every bearer secret of the product is drawn and kept by
`services/core/src/bearer/bearerSecret.ts`, the authorization code and the sign-in's values among them
(`services/core/src/http/oauthRoutes.ts`):
- `mintBearerSecret` draws `BEARER_SECRET_BYTES` (32) of `randomBytes` and writes them in base64url, 43 characters. Never in hex: 64
  hex characters have a digest's shape, and a secret stored in clear by mistake would pass a hash column's CHECK, `^[a-f0-9]{64}$`.
- `bearerSecretHash` is the SHA-256 of the whole secret as presented, prefix included, its UTF-8 in lowercase hex: one secret has one
  accepted spelling. It is no slow hash: 256 bits from a CSPRNG leave no dictionary to search.
- Its type, `BearerSecretHash`, is returned by `bearerSecretHash` and `presentedDigest` alone, and a session's and a key's columns take
  it: a secret in clear, or a digest computed elsewhere, does not typecheck there.
- The digest is computed in the process and sent in the secret's place, so no statement, and no log of one, holds a bearer.
  `presentedDigest` reads the digest the masker presents at an edge's admission, in place of the bearer it never forwards.

A contributor adding a credential keeps the same rules: a prefix of its own; a secret from `mintBearerSecret`, shown once and never
stored; a column that holds `bearerSecretHash` of the whole presented string and nothing else of the bearer; a bearer of another shape
refused before any statement; the credential read by its digest, in the statement that reads its facts. Each writer owes two tests of
its own on Postgres (`services/core/src/bearer/bearerSecret.test.ts`), as the session's (`services/core/src/session/sessions.test.ts`)
and the API key's (`services/core/src/repositories/apiKeys.test.ts`) hold theirs: the row read back holds the bearer in none of its
columns, only the digest of the whole string; and the stored digest, presented as the bearer, is refused. Both suites add a third: one
bearer, one spelling.

### The client's key and its proofs

A session and an API key are bound to a client's key. Two proofs hold a request to it.

`GB-Request-Proof`, on every route that declares `x-gb-proof: request`, is checked by the core's one verifier before any statement
(`services/core/src/http/requestProof.ts`, over `verifyRequestProof` in `packages/seal/src/requestProof.ts`):
- its `htu` is compared byte for byte with a configured public origin followed by the request's target as received, never with `Host`
  or `X-Forwarded-*`; an origin that is not canonical is refused at composition (`OriginConfigurationError`, `packages/seal/src/htu.ts`);
- it is taken from 5 s before its `iat` to 65 s after (`PROOF_WINDOW_SECONDS`, `PROOF_SKEW_SECONDS`,
  `packages/seal/src/formats.ts`);
- it binds the method (`htm`) and the SHA-256 of the bearer (`ath`), of the body (`bh`) and of the effect headers (`hh`:
  `Idempotency-Key`, `If-Match` and `GB-End-User`, `EFFECT_HEADERS`).

A proof missing is `client_proof_missing`; malformed or badly signed, `client_proof_invalid`; made for another request or outside its
window, `client_proof_stale`, with the response's `Date`; and so where the masker, which holds the proof of a list of identities to the same
window on its own clock (`services/masker/src/calls/identityList.ts`), reads one that the core took a moment before the window's end. The
verifier returns the key's thumbprint. A session's statement carries it:
under another key's proof it reads nothing and writes nothing (`services/core/src/repositories/authenticationSessions.ts`). An API key is
read by the bearer's digest alone, and its row's key compared with the thumbprint in memory (`keyRefused`,
`services/core/src/repositories/apiKeys.ts`), so no client's thumbprint is a statement's parameter. Either case is the uniform 401
`unauthorized`, `client_proof_invalid` in the outcome alone.

`GB-Envelope-Proof`, on a sealed route, is the envelope's detached proof (`services/core/src/http/envelopeProof.ts`; its format
`packages/seal/src/envelopeProof.ts`). What the request alone decides comes before any statement. The signature depends on the row, so
it is verified after the statement that reads the credential and its keys: with a session's current key or, inside a rotation's overlap
(`KEY_OVERLAP_SECONDS`), its previous one; with an API key's one key. A proof no key verifies is the same 401. The masker verifies the
signature again, with the key the core brings it.

An API key's caller (`ApiKeyCaller`, `keyCallerOf` in `packages/kernel-authorization/src/spaceRead.ts`) carries two cones: the Spaces it
reads and the Spaces it writes. A request in an end user's name (`GB-End-User`) reads its write cone alone: her rows, and nothing published.
A key's operations are its own (`KEY_OPERATIONS`, `keyMayDo`), decided before anything about the project it names, so a key refused an
operation learns nothing else. What each call of the API asks of them is one table (`KEY_OPERATION_OF`, beside them): the routes refuse a
key by it, and `./tools/emit-clients` writes it beside each tool of the clients' table, by which the local MCP server lists the tools its
key may call (`toolsOfCaller`, `apps/cli/src/mcp/server.ts`), so that the list and the refusals cannot part
(`tools/clients/mcpCaller.test.ts`). No client loads the table's own package, which the licence does not name among the client software
(`tools/clients/clientSoftware.test.ts`).

### The edge's credential and its ticket

At the edge the masker reads a credential's form alone (`presentedCredential`, `services/masker/src/edge/request.ts`): none is 401; a
`gbs_` or a `gbk_` is 401 `bound_credential_requires_request_proof`, as a bound credential takes the sealed path's proofs; anything
but `gbe_` and 43 characters is 401. The core is sent the bearer's SHA-256, never the bearer.

The core's edge routes serve the internal plane (`services/core/src/http/edgeRoutes.ts`, `services/core/src/http/edgeSearchRoutes.ts`).
`notTheMasker` refuses, before the body, a peer whose certificate is not the masker's: 401 `unauthorized`, its reason
`no_service_identity`, which the edge passes on with `Bearer error="invalid_token"`; the call after an admission, which reads its
ticket, refuses such a peer 401 `channel_refused` (below). Each admission reads the credential by its digest in one statement
(`services/core/src/repositories/edgeAdmission.ts`), through the one predicate of an edge credential
(`services/core/src/repositories/edgeCredential.ts`), which adds no round trip, lock or write:
- an `edge-rest` credential, a session's child, holds while its parent session does;
- an `edge-mcp` credential, an MCP host's, holds while its refresh family is open (`familyOpen`);
- each holds only for its route's audience (`EDGE_AUDIENCES`).

The digest of a bound credential is refused `bound_credential_requires_request_proof`; any other dead one, 401 `no_live_session`. An MCP
host's `gbe_` lasts 15 minutes, and its refresh token is rotated at each use.

The admission answers a ticket (`services/core/src/http/admissionTicket.ts`): form `gbtk1`, an HMAC-SHA256 under the core's ticket key
over its canonical claims, its domain `gbtk/1`, valid `TICKET_LIFETIME_SECONDS` (300 s). It names the subject, the credential's digest,
its audience, the project and its incarnation, and the operation. An ingest's ticket adds its Space, the idempotency key's digest, the
erasure mark and the logout clock; a search's, the Spaces the read gate admitted, the registry's generation and the profile. The call
after the admission reads the ticket and no credential, checked before a byte of its payload is parsed (`no_ticket`, `ticket_forged`,
`ticket_expired`, `ticket_scope`).

An ingest at the edge (`services/masker/src/edge/work.ts`) is the admission, the limits, then either the request's fingerprint compared with
the job its key holds, or the masking and the enqueue. An admission's body is bounded by the largest the masker sends, 64 copied tags, the
first admission's ticket and the 32 keys of a hosted MCP's call in it (`LARGEST_EDGE_ADMISSION`, `services/core/src/http/edgeRoutes.ts`).
The masking is `maskWithoutEnvelope` (`services/masker/src/calls/ingestMask.ts`), the function `ingest.mask` runs for the sealed route,
under the same bounds. The enqueue reads the ticket:
- Its 401 `channel_refused` belongs to the channel: the peer, or a ticket absent, forged, expired or another request's. The edge answers
  503 `unavailable`, never `invalid_token`, which would tell a client holding a live credential to get another; its line names
  `enqueue_unauthorized`.
- Its 401 `unauthorized` is the credential's: a kill of its subject after the admission, read off the subject's logout epoch. The edge
  passes it on as 401 with `Bearer error="invalid_token"`.
- Its `stale_epoch` means the Space's epoch turned between the two calls: the edge admits and masks once more, and a second is 503
  `unavailable`, its line naming `epoch_not_current`.
- Its `idempotency_key_reused` is passed on to a REST client, whose key it is. A hosted MCP's host has none to change: the same call was
  written meanwhile under the key drawn of it, and the edge admits it once more, where its job is found. A second, or an admission that
  gives a job whose fingerprint is not the call's, is 503 `unavailable`, its line naming `idempotency_key_reused`: nothing was written by
  that call, and the key is another later.
- An enqueue sent that has no answer, or one of 5xx, does not say whether the write was made: the edge's refusal is marked so
  (`EdgeAnswer`, `unconfirmed`), the one its deadline answers among them. A REST client asks again under its key; the hosted MCP tells its
  host, which holds none, to make the same call again, and how long that is the same write (`services/masker/src/edge/mcp/server.ts`).

### The same call at the hosted MCP

An MCP host gives its ingest no key and no memory id, and calls again after an answer it lost. The masker draws both of the call
(`services/masker/src/edge/mcp/sameCall.ts`): its project and its Space, and its payload as the edge's reader made it, each default in its
place. Every replica draws the same, so nothing is kept between two calls. The ids are drawn of the call's MAC under a key of `K_cont`'s
ring (`callMacs`, `services/masker/src/custody/custody.ts`), so nobody tries a text against them without the masker's secrets.

Who makes the call is part of it too, the subject and the host, never the credential, which is renewed; and only the core knows it, which
reads the credential as it admits the call. So what the masker drew is made the caller's own after, by a digest over it, the host's client
id and the subject (`callersOwn`, `packages/masker-wire/src/edge.ts`): the key's by the core, in the admission's statement, whose ticket
names it and whose job keeps it; the memory id's by the masker, from the caller that the admission's answer names. No two callers share
either, and the core takes no word of the masker's for whose a call is.

Time is cut in steps of `MCP_KEEPS_SECONDS`, 300 s (`packages/surface/src/mcp.ts`). The key is drawn of the steps two by two, the memory id
of them two by two the other way, one step on: so two calls less than a step apart share one of the two at the least, wherever in the clock
the first falls, and two calls two steps apart share neither.

| The second call, by the first's step | They share | The first answered | The first still under way |
| --- | --- | --- | --- |
| the same step | both | its job, found at the admission | the core answers the second's enqueue with the first's job |
| the next, the memory id turned | the key | its job, its fingerprint compared under either memory id | the core refuses the second's enqueue, `idempotency_key_reused`; the edge admits it again and finds the job |
| the next, the key turned | the memory id | its job, found under the key before, which such a step's admission names too | two writes of one memory, each its job |
| any later | nothing | another write | |

One admission looks under every key that the same call may have been written under (`sameCall`, `EdgeCallKey`): its step's, with the two
memory ids that share it, and, where the key turned at its step, the key before, with the one memory id of that step; and so for each key
the masker's ring still accepts, as many as sixteen, the nearest the current one in its list, so that a ring turned between the two calls
changes nothing. The statement probes the jobs' operation index once for each (`calledJob`,
`services/core/src/repositories/edgeAdmission.ts`), and answers with the first whose job has one of its memory ids, taking no receipt's
ticket then. A job of the key before with another memory is an older write of the same arguments, and none of this call's. The masker holds
the job to the request by its fingerprint, as any retry's. So a write is two calls to the core wherever in the clock it falls and whatever
the ring holds, and the same call made again one. The key itself goes to the core by its digest alone, and the memory id as any client's;
what was drawn of them is kept by nobody.

For some minutes of an upgrade a masker stands beside a core of the release before, whose admission knows one key alone and refuses a body
with another member whole. The masker then asks whose the credential is, `/v1/edge/credential`, and is admitted by each key in turn, its own
last, by the digest that the core of this release stores it under (`storedKey`): the same call is one write whichever core took the first.
Nothing tells it of such a core but that refusal, and nothing is asked twice of a core that knows a call by its keys.

### The ticket key

The core's ticket key (`ticketKeyOf` in `admissionTicket.ts`, at least `TICKET_KEY_BYTES`, 32; composed in
`services/core/src/http/application.ts`) keys four things:

| Use | Key | Where |
| --- | --- | --- |
| The MAC of the edge's admission and search tickets, which the masked ingest checks again | the ticket key | `admissionTicket.ts`, `macOf` |
| The root of the MCP hosts' digests | HKDF, label `gb/1/host-digest` | `admissionTicket.ts`, `hostDigestRootOf` |
| The sign-in's state cookie | HKDF | `services/core/src/oauth/stateCookie.ts`, `stateKeyOf` |
| Each feed cursor, `gbfc1` | HKDF-SHA256 over the key and 16 random bytes of salt, label `gb/1/feed-cursor` | `services/core/src/http/feedCursor.ts` |

A cursor is sealed by the core's one seal: AES-256-GCM with a fresh 12-byte IV and a 16-byte tag (`services/core/src/http/sealedBytes.ts`).
A cursor alone also opens under the key before the last rotation: `ticketKeys`, the current key and the previous one, go to
`createFeedRoute` alone.

## Where a Space's read and write are decided

### The read gate

The core decides which Spaces a read may name; the masker never does. An authorization rule has one copy, the kernel's
(`packages/kernel-authorization`):

| Module | Decides |
| --- | --- |
| `spaceWrite.ts` | whether a subject may write into a Space: ownership, an administrator's grant, live membership, the project's and the Space's lifecycle, the epoch |
| `memoryRead.ts` | whether a reader may read a stored row (`decideMemoryRead`): its own rows where it reads its own (`ownSpacesOf`), rows published to their Space where it reads those (`publishedSpacesOf`), and through a key's read cone, in clear at its level alone |
| `spaceRead.ts` | in which Spaces a reader may read: the request's read gate, one decision on one read of the facts |
| `groundingBody.ts` | which names an extracted field may not carry |

The publication a writer stamps on its rows is built in the kernel too, where the rule that reads it parses it (`spacePublicationOf` in
`memoryRead.ts`), so that no writer stores one no reader reads.

`src/index.ts` is the kernel's only importable file (`kernel-authorization-single-entry`). `no-authorization-outside-the-kernel` refuses
an import, from outside, of a file named after one of the kernel's modules or after one of the predicate names it lists. Both lists are
written by hand in `.dependency-cruiser.cjs`, so a module the kernel adds is watched there only once it is named. The invariant
`kernel-authorization-single-copy` (`./tools/codemap check kernel-authorization-single-copy`) fails where a name the kernel exports is
declared elsewhere. Both compare names: a copy under another name passes them.

The request's read gate is `decideRequestRead`, with the scope's normalization, `normalizeReadScope`, at most `MAX_READ_SCOPE_SPACES`
(50). A refusal is the first that applies of: the scope's; `operation_not_permitted`; `project_not_found`; `not_a_member`;
`project_not_active`; `space_not_found`. Of a Space's own row the gate reads whether it is live, and nothing more, so that it is open
through a rekey and a new epoch. Facts read for another request throw `ReadFactsOfAnotherRequest`.

A read's facts come from its first statement, one statement whatever the number of Spaces
(`services/core/src/repositories/spaceReadFacts.ts`): the credential by its digest; the project with the reader's ownership and grant;
every candidate Space -- each live Space of the project with whether the subject is a live member of it, which the gate does not ask
of the owner or an administrator, or the Spaces of a key's two cones, its write cone's then its read cone's -- with its current epoch
and its parts' generations; and what the masker's call carries. One snapshot, no lock, and no Space bound. A tombstoned project, Space,
grant or membership reads as none.

`decideSpaces` (`services/core/src/http/readGate.ts`) compares the Spaces the request names with the candidates in memory, and asks
`decideRequestRead` once. A named Space that is not a candidate reads as none. The admitted scope is the candidates' own ids: no later
statement binds a Space a client wrote, and none asks again. A refusal names Spaces by their positions in the request's list
(`spacePositions`), never by their text. A scope's refusal is 400 with an issue at `/spaces`; five codes travel as their own; any other
refusal is 500.

Who asks:
- `decideSpaces`: the sealed reads (`services/core/src/http/sealedRead.ts`), the edge's search admission (`edgeSearchRoutes.ts`), the
  conversations (`conversationRoutes.ts`) and the feed (`feedRoute.ts`);
- `decideRequestRead`: also once a candidate, in the reader's view (`services/core/src/search/readerView.ts`), and once the Space of
  each holder of a tag a write copies (below).

A write's copied tags are read as a read naming their Spaces would. The write's first statement finds, for each tag it copies, the first
writing that holds it of a row its writer reads in clear in a live Space, a Space marked deleted left out before the statement's limit -- of
a name's tag that no such writing holds, one that holds it under another of its types, which stands for the copy where the exit of that type
too lets it out --, and reads beside it the facts the gate reads of that Space (`services/core/src/repositories/copiedMaterial.ts`).
`copiedOf` asks `decideRequestRead` on each holder's Space for the write's caller as a read of its request takes it, a key's asked for a
search, or for a chat where it may not search (`keyReadOperation`), so that a key that may do neither copies no tag in clear; then it
decides the holder's row in the scope admitted (`decideMemoryRead`, `readInClear`). The masker is handed those holders' material alone. A
sealed write that copies costs its two statements and four round trips all the same (`tools/sealed/copiedTags.test.ts`).

The codemap invariant `search-reached-through-its-doors` (`index/invariant.jsonl`) holds the store reads and the search to six doors:
`searchRoute.ts`, `toolRoute.ts` and `turnRoute.ts` through their one entry, `sealedRead.ts`; `edgeSearchRoutes.ts`;
`sealedIngestRoute.ts`; and `ingestRoute.ts`. Only `edgeSearchRoutes.ts`, `edgeRoutes.ts`, `ingestRoute.ts` and `application.ts` may
import `admissionTicket.ts`.

### The read rule

`services/core/src/repositories/readRule.ts` writes `decideMemoryRead` once as SQL, for every store a reader reads, and evaluates it
where the rows are. A rule applied to the rows a read returns would let an unreadable neighbour take a place among them; in the
statement, the rule lets a `LIMIT` reach the index's scan. It names no table: each store hands it its facts as columns
(`ReadFactColumns`). It is a second copy of the kernel's rule, held to it by `services/core/src/repositories/storeReadRule.test.ts` and
the suites its head names, and every read that uses it decides each row it returns again with the kernel. Every name it binds passes
`checkNames` first (`InvalidCandidateQuery`).

### A sealed read

A sealed read -- a search, an opened tool, a turn of the chat -- enters through `sealedRead.ts`:
1. Before any statement: the bearer; `GB-End-User`; the envelope's proof; the reply key; the envelope, its kid one of the ingress keys
   served; its header against the request's (`envelope_header_mismatch`); its session id (`session_mismatch`); a turn's idempotency key.
2. One statement under the API key or the session (`spaceReadFacts.ts`). A credential bound to no client key is
   `unbound_credential_edge_only`; then the proof (`client_proof_invalid`); then an administrator's session, `data_session_required`.
3. The limiter.
4. The gate on the envelope's Space, before the masker's call: a reader of none pays no masking, and the call names that Space alone.
   The other Spaces a payload names are decided once the masker hands the payload back masked, before anything runs.
5. The reader's view's summary, then the masker's budget: the time left less `AFTER_THE_MASKER_MS` (3 s). Under 1 ms, the route answers
   503 `deadline_exceeded`, its outcome `deadline_passed`, and makes no call.

### A sealed write

A sealed write (`ingestMemory`, `services/core/src/http/sealedIngestRoute.ts`) runs first every refusal that costs no statement: the
bearer before the body, the `Idempotency-Key`, the envelope's proof (`GB-Envelope-Proof`), the envelope's header. Then one statement
(`services/core/src/repositories/sealedIngestFacts.ts`) reads the credential with its client keys, the write's facts, every root of the
project in service (one per kid), the wraps of the Space's current epoch, any job already under the operation's key, the known names,
and, for a typed write, its type's version with the keys the project's rows of that type hold, masked
(`services/core/src/repositories/writtenKeys.ts`, off the index `memories_unit_words_idx`: `WRITTEN_KEYS_BOUND` forms of their words at
most, each tag in them one place, as many rows of those that hold a tag, and whether some may be missing). The proof and the write gate are
decided in memory. Then one call to the masker, and one statement that enqueues: two statements and four round trips
(`tools/sealed/sealedIngest.test.ts`).

Where the operation's key already holds a job, the route calls `ingest.fingerprint` instead: no model, no epoch key, no second
statement. An envelope of another idempotency key is `idempotency_key_mismatch`; a fingerprint other than the job's,
`idempotency_key_reused`; else 202 with the job.

The core never opens the envelope. The masker opens it with its ingress key, in its order of admission
(`services/masker/src/envelope/admission.ts`); verifies the client's detached proof with the client key the core brought; opens the one
wrap it holds the key of (`services/masker/src/calls/wraps.ts`, else `wrap_key_unknown`); and hands back the masked form. Whatever
recognition missed crosses as text. The idempotency fingerprint is an HMAC under `K_idem` (`services/masker/src/envelope/fingerprint.ts`),
never written to a line.

A sealed write's provenance holds a page's members alone -- `sourceDoc`, `pageNumber`, `docType` `pdf`, `version`, `pages`, `closes`
(`provenanceFault`, `packages/masker-wire/src/index.ts`). The masker refuses any other member, inside the envelope and in the edge's
body by the one reader: `payload_invalid`, at its place under `/provenance` (`services/masker/src/envelope/payload.ts`). The core's ingest
contract has members for a connector's item -- `source`, `externalId`, `container`, `sourceUrl`, `titleBlob`, `connectorKind`
(`services/core/src/ingest/contract.ts`) -- which no sealed write carries: they are text a client wrote, and no detector reads them.

### The write's one door

An ingest's write ends in one statement, through one door: `enqueueAdmitted` (`services/core/src/http/ingestWrite.ts`), which the sealed
route and `POST /v1/ingest` both call after the masker's call. A chat's turn writes through `writeTurnAdmitted`, beside it. The door
refuses a memory id of the reserved form (`CLIENT_MEMORY_ID`, `memory_id_reserved`) before any statement, whatever reader its route used.

The statement claims, receives and enqueues at once. It raises every refusal it reaches from inside itself, with `core.raise_gb` and the
codes that function lists (`services/core/db/ddl.sql`): `GB005` `version_open`, `GB007` `idempotency_key_reused` and `GB008`
`memory_id_taken` among them. So a refused request leaves nothing written: no document row moved, no version opened, no memory id bound,
no identity claimed. `GB006` means a document's receipts or a memory id moved after the statement took its snapshot: the statement runs
again, three times in all at the most (`MAX_ENQUEUE_ATTEMPTS`, `services/core/src/repositories/maskedIngest.ts`), and then the request
is answered 503, to be sent again.

A document's pages are one session in the masker, named by `documents.session_id` (`services/core/src/schema/core-hierarchy.ts`): 32
lowercase hex digits from a CSPRNG, which the core mints at the document's first receipt (`mintSessionId`, `maskedIngest.ts`). It is
never the client's document id or version id, which two clients may repeat: a session two documents shared would let the masker's cache
tell, by how fast it answers, that another document of the Space holds the same text.

### Answers after a read again

Some routes answer after reading again: a delegation that wrote nothing, and a replacement that met another's heir (`afterNothing`,
`afterLostRace` in `services/core/src/http/keyRoutes.ts`); a creation whose operation another request took, or whose COMMIT's answer is
lost (`answerTaken`, `answerUnknown` in `services/core/src/http/creationRoutes.ts`); an app's creation that lost the race to its
operation (`readAppOperation` in `services/core/src/repositories/apps.ts`). Each answers the caller's refusal first, as the route's first
read would answer it at that moment: 401, then 404 `project_not_found`, then 403 `not_a_member` or `operation_not_permitted`
(`administrationRefusal`, `services/core/src/repositories/administration.ts`). Only then does it answer the conflict or the winner's
answer. The read again carries the caller in the statement that reads the row, so the rule adds no statement.

One case answers otherwise. A write of one statement that waits on a row another write holds reads its caller on its snapshot from
before the wait, and decides on the row it waited for. So a caller that signed out or lost its role during that wait gets the write's own
refusal: an app's update 412 (`updateApp`), or 404 behind a removal; the sealed ingest's second statement a stale epoch's or a
collision's 409, or a reused key's 422.

## The killers and the subject's lock

A kill is a write that ends what a subject holds: a session, a key, a grant, a refresh family, a code or a flow in flight, the logout's
epoch or its clock. `services/core/src/repositories/sessionPredicate.ts` holds the subject's advisory lock (`subjectLock`): a mint takes
it shared (`pg_advisory_xact_lock_shared`), as the edge's enqueue and the people writes do, and a kill takes it exclusive
(`pg_advisory_xact_lock`). So no mint interleaves with a kill of its subject: the mint reads the subject's standing under the lock
(barred, `begun_before_kill`) before it inserts.

A kill's steps are `PostgresSubjectTransaction`'s (`services/core/src/repositories/authenticationSessions.ts`): `bar`, `revokeAll`,
`revokeKeys`, `kill`, `endGrant`, `closeFamilies` and `endAccount`. Each first calls its guard, `#exclusive`, which refuses a
transaction whose lock is not the exclusive one (`KillerWithoutExclusiveLock`). A revocation chooses its rows by what it revokes, never by
its clock.

The killers' census (`tools/census/killers.ts`) reads every product module -- each source of a service's `src/` but the `.d.ts` files,
the suites and `testing/` -- through the TypeScript compiler, and finds every site that writes a death (`DEATHS`):

| Tables | Writes that count |
| --- | --- |
| `api_keys`, `project_admins`, `oauth_refresh_families`, `logout_epochs`, `logout_clock` | update, delete, merge, truncate, upsert |
| `projects` | update, merge, upsert |
| `authentication_barriers` | insert, merge, upsert, copy |
| `oauth_codes`, `oauth_authorizations` | delete, truncate |

Each site is declared a killer (`DECLARED`) or none, with its reason. The lesson, `tools/census/killers.test.ts`, holds that every killer
that exists takes the subject's exclusive lock, so that the next one someone adds is red until it does. It refuses a site no
declaration names, a killer step without its guard, a killer no guarded step calls, a killer referenced as a value, a declaration that
names no site, and a form it cannot read. Its companions run the census on the tree changed and on each form a death's write takes:
`killerEscapes.test.ts`, `killerForms.test.ts`, `killerEpochForms.test.ts` and `killerSqlForms.test.ts`.

`endGrantStatement` (`services/core/src/repositories/people.ts`) is a declared killer. It ends a subject's grant in a project, under that
subject's exclusive lock, with the caller read again, the tombstone and its audit line in one snapshot. It never ends the owner's
grant: the owner administers by none. From its commit no key the subject holds in the project holds (`administersLiveProject` in
`services/core/src/repositories/apiKeys.ts`), and none is revoked. Its one caller is the `endGrant` step;
`services/core/src/http/secondDoorsHttp.test.ts` holds it.

A project's owner never changes. It is set when the project is created, and no statement of the product sets `core.projects.owner_id`:
the writes to `projects` set a project's settings (`settingsWritten` in `projects.ts`), its name at an erasure (`administeredWritten`
in `storeErasure.ts`) and its deletion's columns (`deletions.ts`), each declared in the census with its reason. Every write to
`projects` is a site of the census, so a statement that changed the owner would be red there until declared.

## The call to the masker

The core reaches the masker on the internal channel alone (`services/core/src/masker/channel.ts`): one HTTPS request a call
(`agent: false`), TLS 1.3, each side's certificate checked by its common name (`SERVICE_IDENTITY`, `packages/masker-wire/src/index.ts`).
The core calls only `genesysbrain-masker`. The masker (`services/masker/src/server/server.ts`) serves only `genesysbrain-core`, checked
when the connection is made and again on each request.

A call is a POST of JSON on a path of `MASKER_PATHS`, its body and its answer each at most `MASKER_CALL_MAX_BYTES` (32 MiB). The masker
answers in one of three ways:
- 200 with the call's JSON;
- 422 `{ refusal }`, a code of the wire's closed set and no word of content (`MASKER_REFUSAL_STATUS`);
- an empty answer with the channel's own status: 400, 404, 405, 413, 415, 500 or 503.

The core takes a wire value as a value, a closed refusal as `MaskerRefused`, and anything else as `MaskerUnavailable`, which its route
answers 503 `masker_unavailable`, or `unavailable` for a turn of the chat already written by then (`writtenAlready`,
`services/core/src/http/turnRoute.ts`), since the first says that nothing was written. There is no fallback.
`services/core/src/masker/refusals.ts` classes each refusal: a problem the client can correct, answered as its own code; a defect of the
core -- a refusal that says the core mixed requests, scopes or epochs up, as `wrap_unopenable` or `scope_mismatch` -- answered 500 with an
alarm and never on the wire; the masker unavailable; or the budget run out.

A request's time is decided at the core. A route gives the masker the request's time left, less what it keeps for after the call, in
`gb-budget-ms`: `AFTER_THE_CALL_MS` (1 s) for a sealed write, `AFTER_THE_MASKER_MS` (3 s) for a sealed read. With no time left it makes no
call. `gb-budget-full-ms` carries what the call would be given had its request spent none of its time before it, which the masker weighs a
page's own work against. The masker arms the call's deadline at the budget, from the moment the call's headers are read, never past
`CALL_DEADLINE_MS` (20 s; a completion's and a release's is `AGENT_STEP_MS`, 25 s). At that deadline it answers with what its work has named
by then, without waiting for the rest: 422 `content_too_slow` for a page whose own work would not fit that full budget; for a release whose
names were sent, its answer that it could not answer; or else 422 `deadline_passed`. The stages are synchronous code on the masker's one
thread (below), so the deadline is met only once the stage under way ends. The core answers `deadline_passed` and `ner_timeout` as 503
`deadline_exceeded`, kept apart from `masker_unavailable`, so that a text that misses its deadline every time is not tried again for ever;
and `content_too_slow` as 413 `content_too_long`, its issue `content_too_slow`, a page to send smaller.

Every answer of the masker declares in `gb-masker-places` how many ingest calls it serves and holds at once. The worker
(`services/core/src/worker/ingestWorker.ts`) keeps what it sends at once to that number (`places()`). The trace id travels in
`gb-trace-id`.

Nothing on the wire is content the core does not hold already: an envelope it cannot open, wraps, ciphertexts, masked texts with what
they show in clear, opaque ids and the vocabulary's entries. Every masking call names the registry's generation its request's first
statement read (`registryGeneration`), and the masking's stamp carries it. What each call carries is in [formats.md](formats.md).

Some operations take several calls. An erasure's keeping of names, and its reading of the names beside an administrator's text, run
under an operation id the core mints, a version-4 UUID (`underOperation`, `services/core/src/repositories/erasureMaterial.ts`): a
registration as part 0, parts of at most 1 MiB (`STEP_PART_BYTES`), and a last call.
- The masker keeps what each part found in its process's memory under that id, for 60 s past the registration or the last part
  (`HELD_MS`, `services/masker/src/calls/erasureBook.ts`; past `BOOKS_MOST_BYTES` in all, `masker_busy`). It answers what the parts
  found only at the last call, so the core learns no part that held a name. The identity step's staged parts are held the same way
  (`STAGED_MS`, `services/masker/src/calls/identityStage.ts`).
- A call that finds no book -- another masker, a restart, the time passed -- is refused `step_parts_missing`. The core begins the
  operation again from part 0 under a new id, three times at the most (`BOOK_ATTEMPTS`), then counts the masker unavailable.
- Nothing is written before the last call answers. The channel opens a connection for each call and names the operation in the body
  alone, so every call of an operation must reach one masker process.

## Inside the masker

### Its folders

| Folder of `services/masker/src/` | What it holds |
| --- | --- |
| `server/` | the internal listener (`server.ts`), the channel's strict readers (`readers.ts`), the timers (`scheduler.ts`), the process (`compose.ts`, `main.ts`) |
| `calls/` | a module for each call of `MASKER_PATHS`; the model's turns (`turns.ts`); a document's session (`sessions.ts`); the one wrap the masker opens (`wraps.ts`); each family's exit (`exit.ts`) |
| `envelope/` | `gbenv/1`'s opening: the order of admission (`admission.ts`), the opening (`open.ts`), the payloads' strict readers (`payload.ts`), the idempotency fingerprint (`fingerprint.ts`) |
| `pipeline/` | `mask()` and its stages (`mask.ts`, `spans.ts`), the names read alone (`alone.ts`), a typed record's key (`recordKeys.ts`), the masking of a question (`question.ts`) and of a derived text (`derived.ts`) |
| `detectors/` | the deterministic rules, run on the whole text |
| `ner/` | the NER's client (`adapter.ts`), its pinned model (`model.ts`), the token count (`tokens.ts`), the windows (`windows.ts`), the double the suites run on (`testing/nerDouble.ts`) |
| `judge/` | the identity judge's client (`adapter.ts`) and its double (`testing/judgeDouble.ts`) |
| `identity/` | the identity step: who is who in a project |
| `tags/` | `gbtag/1`: the keys a root gives (`keys.ts`), the vocabulary (`vocabulary.ts`), the erasure's keys (`erasure.ts`) |
| `codec/` | `gbc/1`, every value in a slot of its kind's width |
| `custody/` | the masker's keys, the continuation `gbcap/1` (`gbcap.ts`), and what it seals for one request (`requestSealed.ts`) |
| `compute/` | a computation's plan, its amounts and its semantics |
| `edge/` | the edge |
| `model/` | the chat model (`chat.ts`) and the release's destination (`release.ts`) |
| `log/` | the masker's table of events |

Only the server writes a line (`src/log/`). A module's work reaches it through the hooks the module's header names: counts, never content.

### The pipeline

`mask()` (`services/masker/src/pipeline/mask.ts`) takes one clear text and answers its masked form with what the core needs, nothing in
clear but what the codec seals. Its stages, in order:
1. the escape, before anything reads the text;
2. the detectors, on the whole text;
3. the NER, on windows, in one call;
4. each number a span cuts made whole, the gates on the model's names, their propagation, then each span's extension over its affixes
   (`services/masker/src/tags/extend.ts`);
5. the profile's decision, the addresses, the second reading and the precedence (`services/masker/src/pipeline/spans.ts`);
6. a name or a value past 1,024 bytes redacted;
7. the canonicals, the types and the coreference;
8. the identities, the tags and the counters;
9. the dictionary, the pairs, the anchors, the keys of the names left in clear, the personal marks and `masked_by`.

A text that is not well-formed UTF-16 is refused before the escape (`MaskInputRefused`). A failure of the model rejects the call: no
masked text is given with a name the model did not read. The masking of a question and of a derived text share the first stages with it
(`planMask`).

The stages are synchronous code on the masker's one thread; only the model's requests are awaited. A call's deadline ends its model's
request, not the stages, and a call that arrives meanwhile waits for them whole.

After the windows, one call more reads names alone (`services/masker/src/pipeline/alone.ts`): each run of capitalized words around an
organization's or a place's reading, each stretch read as a card with no card's number in it, and each free label of a table, asked
whether it names money. Each text is read once, a document session's cache answering what its earlier pages read. Where the registry
knows no name, a profile that leaves organizations and places in clear has no run read, and one that leaves persons in clear too no card.

A typed write's records are masked as one text, and the values of its type's key -- the fields its unit's key names, and its reference, but
for days -- then take one writing each, in every record (`services/masker/src/pipeline/recordKeys.ts`, `keyWritings`): the tag of the whole
value that the type's rows hold; else that by which a record's own reading hides the whole of it, where none reads another type's, whose
exit in clear is its own; else the word. Where the rows hold two, a record keeps the one it reads, and one that reads none takes the same
one of theirs. A value that the rows show as a word, in any case, stays as each record reads it (`staysAsRead`), so that no filter by it
loses a record; so does one of which a record or a row hides a part alone, which a question of the value may not read; any where the words
told may not be all, a bound having cut them or a row's unit key leaving the field out (`keyOf`,
`services/core/src/repositories/writtenKeys.ts`); and, where a bound cut the rows under a tag, one whose tag was not told. Never less than a
record's own reading hides, and never a tag that no other write could give: a value that its record reads as an amount, an address, a date
of birth or a card, or inside a link, stays as that record reads it. The word `self`, by which the core reads a key as its writer's own
([What holds now](../guide/what-holds-now.md#a-records-unit)), is under no tag. What a key hides so is hidden wherever else the write's
values of words write it whole, but a name in small letters (`writtenAgain`), whatever the project's profile leaves in clear. What the
records then show in each field of the key goes with the write's vocabulary, by entries of its own
([the entries](formats/tags.md#the-vocabularys-entries)).

### Turns, tokens and windows

The model's requests take turns (`services/masker/src/calls/turns.ts`). The ingest's calls and the interactive ones each have their own
queue and bound, and reach the runtime through one gate (`createRuntimeGate`), one request at a time, the interactive queue served first.
So a question waits for no ingest call, and at most for the one request in flight before each of its own. A full queue is refused
`masker_busy`. A completion's wait for the chat model holds no turn; its masking takes the interactive class's.

The masker counts the model's tokens itself, with no request to the runtime (`modelTokens`, `services/masker/src/ner/tokens.ts`). A word
that is ASCII once lowercased is counted exactly, over the vocabulary's ASCII pieces (`services/masker/src/ner/pieces.txt`); any other
word counts one more than the code points of its lowercase decomposed form, never fewer than the real tokenizer. One text the model
reads holds at most `MAX_MODEL_TOKENS` (8,192): a question or a derived write past it is refused `content_too_long` before a rule or the
model reads a word.

A page is bounded by its units and masked whole, in windows (`services/masker/src/ner/windows.ts`). A window holds at most 3,000 UTF-16
units and 2,304 tokens, the next starting 384 back (`WINDOW_PLAN`, `services/masker/src/ner/model.ts`). So a page in a script beyond
ASCII, counted at a token a character or more, is read in more windows than an English page of the same length.

### Sessions, keys and what the masker keeps

A document's pages are one session (`services/masker/src/calls/sessions.ts`), named by the core's `SESSION_ID`. Its pages share the
second reading's cache (`services/masker/src/pipeline/secondaryCache.ts`, at most `SECONDARY_TEXTS_MOST`, 1,024 texts): the model's
spans of each text, never a decision, so a page is masked exactly as without it. A session ends at the page the core marks `last`, once
answered; idle past `SESSION_IDLE_MS` (10 minutes); past `SESSIONS_MOST` (64), the one called least recently; at the masker's `forget`
of the workspace; and when the masker stops. A session lost costs the model's time again, never a page masked otherwise.

The masker's keys (`services/masker/src/custody/`):
- `K_wrap`, 32 random bytes only the masker holds, seals a workspace's root and a Space's epoch keys (`gbwrap/1`,
  `docs/architecture/formats/custody.md`), its associated data binding the workspace the masker works under, never one the core names:
  a wrap the masker did not write does not open. The rings of `K_wrap` and `K_cont` name each key by a kid that is its HMAC
  (`keyring.ts`). The custody (`custody.ts`) mints the roots and the epoch keys from fresh entropy, opens them, wraps them again when
  `K_wrap` turns, and holds the ingress and reply-signing keys. The start refuses a key in service without a certificate of its
  environment (`masker_key_uncertified`, `start.ts`); `backup.ts` seals a copy of `K_wrap` for an offline recovery key.
- A root gives seven keys by HKDF-SHA256, one label each (`TAG_KEY_LABELS`, `services/masker/src/tags/keys.ts`): `K_tag` for the
  identities' ids, `K_lookup` for the lookup keys (`ml1_`) and the classes' name keys, `K_idem` for an operation's fingerprint,
  `K_erase` for the keys of the names left in clear, `K_vocab` for the vocabulary's entries, `K_judge` and `K_archive` for the identity
  step's archives. The epoch keys are no function of the root: fresh entropy for each Space, so a member removed who kept the root does
  not derive the next one.
- `K_cont` seals the continuation, `gbcap/1` (`gbcap.ts`): a search's capability, binding its scope (the workspace and the Spaces the
  client signed, the envelope's first), its consent, the reply key's thumbprint, the epoch, the masked question's digest, a results
  namespace of its own and the question's dictionary, padded to its families' caps. Its phase is `rehydrate` or `compute`, alive 21 s,
  or `answer`, alive `ANSWER_REQUEST_MS` and a second. `K_cont` also seals what the masker keeps for one request and reads again itself
  (`requestSealed.ts`), its associated data the profile, the key's kid and the request's envelope id. And a key made of it is the MAC's of a
  hosted MCP's call ([the same call](#the-same-call-at-the-hosted-mcp)).

The masker keeps nothing in a database. In its memory alone: the opened keys, for 5 minutes, each served only for the very bytes of the
wrap it opened from (`services/masker/src/custody/cache.ts`); the sessions; an operation's book; and the release's ledger
(`ReleaseLedger`, `services/masker/src/calls/release.ts`). What it must find again across calls, the core keeps sealed and cannot open:
the continuations and what `requestSealed.ts` seals, carried with each request; the identity step's archives, sealed under `K_archive`,
each row found by its HMAC alone and padded (`services/masker/src/identity/archives.ts`).

### The runtimes and the identity step

The NER runtime holds the pinned model and answers `POST /v1/detect`. The judge runtime answers `POST /v1/score` and `POST /v1/propose`.
Its model runs in a process of its own, and a request whose client leaves, or whose deadline passes, during the model's pass ends that
process; a new one loads. Each runtime runs beside the masker on a Unix socket or the loopback, logs nothing a text could reach, and
answers 503 until its model is loaded. The NER's client checks each span's reading against the model's manifest
(`services/masker/src/ner/adapter.ts`). The masker's suites run on the doubles (`services/masker/src/ner/testing/nerDouble.ts`,
`services/masker/src/judge/testing/judgeDouble.ts`).

The identity step (`services/masker/src/identity/`) runs a slice at a time under the core's runner
(`services/core/src/worker/identityRunner.ts`), through the calls `identity.stage`, `identity.step` and `identity.runtime`, never on a
request's path. A slice runs under a lease the core registers first (`identity.stage`), which a person's erasure puts down. The step's
other calls are made where their work is asked: `identity.classes` on an administrator's link, veto, unmerge or unmerge's removal
(`services/core/src/http/identityRoutes.ts`), its identities sent first through `identity.stage` where they pass one call's bound, and
with `identity.archives` under the runners of erasures and deletions; `identity.unlinked` on an erasure's proposal and confirmation, on
the request's time (`services/core/src/http/erasureRoutes.ts`).

### A question, a derived text and a completion

`question.mask` masks a search's question (`services/masker/src/pipeline/question.ts`): `mask()`'s first stages under the project's profile,
the registry read and never written, no session and no cache. Then it reads the question by the summary of the reader's view of the
project's clear vocabulary, which the core hands in: the entries that the masker answered for the texts of that view, counted by the core,
the most shown first, in three lists of their own bounds -- the phrases', 65,536, one-word entries first; the records' keys', 32,768 and
what the phrases leave of theirs, those that say how a value is written first; and the ids of the tags, 65,536, a letter beside each, the
type under which the registry holds it where it is a name's, without which a rare name would be asked by the word that no row shows
(`services/core/src/repositories/vocabularySummary.ts`, held to `summaryOf` in `packages/gbtag/src/testing/summary.ts`; the bounds in
`packages/gbtag/src/vocabulary.ts`). A reading, but one of the floor, whose words the stores show and whose tag they do not hold leaves the
question. Then a writing of one to three words that the stores hold and show nowhere in clear takes its tag there, whether nothing covers it
or a reading of the model's does whose own tag they do not hold (`services/masker/src/pipeline/heldTags.ts`): words become tags, never a tag
words. The names past the 2,048 most shown (`VOCABULARY_NAMES_FIRST`), told apart where the summary is read (`heldNamesOf`), are read last, of
the words that every other tag leaves, so that a rare one takes no other's place. Words stay as the question reads them where they may be its own: a number, read as nothing or as a sum or a
day, but for one that a typed write's key writes with a sign, which its tag hides too and which makes no quantity of it, as `#78938`; and,
where nothing covers them, words that a space parts, of a value's tag, as `in 2026` beside a code `IN-2026`, and a word of letters among
words that the stores do not show, another language's. An identity takes its tag at every place that writes it, or at none: beside the tag,
the word would tell what it hides. The core is not told which phrase a question holds; what one that changes the summary may learn is in
[the security model](../guide/security-model.md). Of a list cut at its bound a missing entry tells nothing, but for a phrase one of whose
words is missing where every word is told; an entry left out keeps its reading masked.

`tool.mask` masks a tool's names and words the same way, but for a value asked of a field -- `field`, `contains` by field, `cell` --, which
takes the writing of that field's rows where their entries say one (`maskFieldValue`, `services/masker/src/pipeline/question.ts`): the tag,
where none says the word; the word, where none says a tag of it, or holds the very text that a question of it alone would ask; and one of
two tags, or another spelling's, where the stores hold not all of that question's. A line of that field, `field: value`, among the stores'
phrases is a row's that says nothing of its key, as those of 1.0.2 and before are: beside one, where the entries say both, or where they
are of rows not told to the end, the value is asked as a question of it alone, unless the stores hold no tag of that question's and show
the value, or hold a tag of the whole of it and show not even the words it begins with. So is a part of a value, in `contains`, that the
stores show anywhere. Where the store looks for a text inside another -- `contains`, `contains_any`, a cell's text, in a filter and in a
computation's lines --, a name past the 2,048 most shown is asked by its letters (`within`, `services/masker/src/calls/toolMembers.ts`): its
tag would take the place of letters that longer words hold too. So is it in every other text of that call, where its tag beside the letters
would tell the core what it hides (`maskQuestionTexts`, `services/masker/src/calls/questionMask.ts`).

The masker keeps no summary between requests. The core keeps each reader's view's summary in its process, bounded by bytes, the least
recently used out, and reads it again only where a commit moved one of the view's parts (`services/core/src/search/readerView.ts`).

Each masking call reads one Space's material. A sealed envelope names one Space (`scope_malformed`,
`services/masker/src/envelope/admission.ts`). `derived.mask`, which masks a text a stage's model generated from masked text
(`services/masker/src/calls/derivedMask.ts`), refuses a source write or a key of another Space than the call's before it opens any key
(`material_scope_mismatch`), so no write of another Space is opened and its forms sealed into the derived write's dictionary. The core
sends it every piece of each source write's dictionary: `core.family_tier3_dictionaries` does not say which part a piece holds, so the
core cannot tell the forms' pieces from the values'. The masker opens only the forms, never a value's piece (`openFamilyForms`), so
nothing a derived masking reads or writes depends on a value.

Every completion the core asks for an answer carries the request's continuation, which the masker sealed when it masked the question
(`services/masker/src/calls/completion.ts`). The masker opens it for the phase `answer` before any key is used, and refuses another
workspace or first Space (`capability_scope_mismatch`), a source write or key of a Space it does not bind (`material_scope_mismatch`),
and a question other than the one it bound by its digest (`source_unauthentic`). The core classes each as a defect, and the search
answers 503 `answer_unavailable` (`answerFailure`, `services/core/src/http/searchRoute.ts`); a model unavailable or deferred is 503
`unavailable`. So the core composes the masked prompt, but cannot have the masker answer outside the request it masked. The masker calls
the chat model, and masks what the model wrote before the core reads any of it. A completion stores nothing.

## Where the clear is given

The core never opens a value. For a request asked in clear, it reads once more the writings its rows name, the wraps of their Spaces
and the levels of the clear. It reads them in the statement that reads the rows (`searchPassagesInClear`,
`services/core/src/repositories/passageSearch.ts`) or, for an answer, in one statement after the model (`readAnswerMaterial`,
`services/core/src/repositories/storeReads.ts`). That statement writes the audit line `served_in_clear` where those levels let a family
out, before a value opens (`SERVED_IN_CLEAR`, `services/core/src/repositories/clearMaterial.ts`). A credential or a membership withdrawn
meanwhile gets nothing in clear and no audit line (`CredentialWithdrawn`: `no_live_key`, `no_live_session`, `not_a_member`). It reads
too, of each name its texts tag, the type the registry holds it under where a row may write another (`heldNames`): one held in part, or
typed by a context after such a reading ([the masked registry](data.md#the-masked-registry-and-the-codes-of-raise_gb)).

The masker renders the values: at the edge, in its own TLS (`tls_clear`, `services/masker/src/edge/render.ts`); on the sealed path,
framed and sealed for the client's reply key (`app_encrypted.v1`, `gbreply/1`, `services/masker/src/calls/replyRender.ts`), which the
core relays. It holds each material to the request's workspace and Spaces. Each family's exit follows the policy the first statement
read -- the project's switches, the key's and the app's levels, an MCP host's approval -- and each level only narrows, none making a
consent (`services/masker/src/calls/exit.ts`). The masker narrows the first read's policy by the second (`narrowedPolicy`,
`packages/masker-wire/src/policy.ts`): a family forbidden by either, a family released by both. A later read never widens. A name's value
leaves where the family its tag writes and the one the registry holds it under both do, and where the three families of names do while no
context typed it (`leaving` in `services/masker/src/edge/render.ts`). Its two tags show one id: the one let out would say whom the other
keeps. The statement of a release holds its tags to the same (`releasedTags`).

A turn asked again, a history in clear and an answer's second read show a displaced row only where they read every link of what
displaced it, each link's passage and record, at that read (`allowedFound` in `passageSearch.ts`, `stillRead` in
`services/core/src/http/clearRendering.ts`, `supportOfFound` in `services/core/src/answer/tools.ts`). A row with a link its reader cannot
read is left out, never shown standing or displaced by another link, and an answer resting on it does not stand.

What a model is told of a row's values that no longer hold (`toldIn` in `storeReads.ts`) is no member of the row a reply shows, nor of the
one a thread keeps (`keptRowOf` in `services/core/src/repositories/conversationTurns.ts`), and is read for a model alone. The answer keeps
what it was told by. Each statement that says what holds now, since when, or that a value ended or never held, is among what its row rested
on, by its record and its document (`supportOfFound`, `besideDocuments` in `answer/tools.ts`), so an answer in clear does not stand on the
row where its second read no longer reads one. And each is among the answer's sources, by its document's version and its write
(`movedFragments` in `search/rows.ts`), so the deletion of any of them retires the answer, with every later one of its thread ([What an
answer goes with](#what-an-answer-goes-with)).

A model is told, too, which of the tags that a prompt shows are one thing (`oneThings` in `answer/prompts.ts`): once, past everything that
shows them, by those tags alone and no other of their class. The classes are those of the request's generation. The first prompt's are read
in the search's own statement (`classesShown` in `passageSearch.ts`), those of a name that a tool's reply shows an agent first by one small
statement at its next step (`readClasses`). None of it stands in a reply. A request that marks a name is told it at no prompt, and its
release's prompt lists no entities of the question, whose summaries say as much (`contextText`): the release shows the name in its tag's
place, and whoever read that prompt, or a masked one beside it, would hold another tag for the name. So where that prompt leaves another
tag of the name or of its class, whose identities the statement before the release reads (`releasedNames` in `readAnswerMaterial`), it is
composed again without what of the agent's steps ties the two (`stepsUntied` in `answer/releasedSteps.ts`). Each member of each tool's reply
has its rule there (`RULES`), held to the reply's own type, so that one added to a reply compiles only with a rule. What says whose a row is
goes: the part of a call that names one of the two, a key's member, an entry of a list of tags, the documents where a tag stands, a step's
place in a path and what it was reached through; and, in a row or a call, the address of a record, a document or a line that the prompt writes
by the other. The rows, how many there are, what a read left out and a computation's result stay; `"..."` stands in the place of what a call,
a key or a row lost; and a step of which nothing stays is left out. A row's or a page's own words are no step's doing, and are not touched.

That second read, and each read of a completion's source past the first search's (`RequestSource` in `answer/source.ts`), hold what they
read to the reader's rule alone: a search's filters narrowed the rows it found, and what stands beside a row, displaces it or holds in its
place was shown whoever wrote it. The second read reads the write of each value the answer's text gives by a tag of its own, an amount's,
an address's or a date of birth's (`namespaces` in `readAnswerMaterial`); the write of each record that stands beside a row the answer
shows, whatever the text names (`beside`); and, of the other records its rows rested on, the write of those that name an identity the text
names, and of no other (`identities`). By these each is rendered, in the reply, for the turn asked again and in the thread's history.

A released answer a thread keeps is sealed by the masker for its workspace, Space, answer, conversation, turn, owner and the families its
release showed, of each name its tag's and the one the registry holds it under (`releasedFamiliesOf`, `packages/masker-wire/src/policy.ts`;
`gbc/1` kind 7, `services/masker/src/codec/gbc1.ts`). It opens (`keptTail`, `replyRender.ts`) only for the conversation the reader's
envelope names, at a turn asked again for that turn too, and only where the levels it is handed let out every family it showed. What the
envelope does not prove rests on the core's word: the owner, read of the credential (`ownerOf` in `services/core/src/http/turnRoute.ts`),
the answer's id, a history block's place in its thread, the levels it hands on, and the released answer's member. A core in error could so
show one of a thread's answers at another of its places, never another thread's or another owner's.

A history page asked in clear is read in two statements (`createHistoryRoute`, `turnRoute.ts`): the page, in the sealed read's entry;
then what each message names, with the levels and the audit line (`readAnswerMaterial`); then one `reply.render`. The levels are the
second statement's, so a change that narrows them between the two narrows what the page shows (`tools/sealed/historyClear.test.ts`). One
statement reading both would read the page's names by a second path in SQL.

A search's marked names leave the masker only for the release's destination, in the one prompt of the answer's last step
(`services/masker/src/calls/releaseCall.ts`, `services/masker/src/model/release.ts`). `release.admit` ties the marked names to the
request's tags with no model called, and holds the request's one release (`ReleaseLedger`). `release`, once the core wrote its audit
line, shows the prompt to the destination once, with no tool, and seals what its model answered for the reader, one length whatever it
holds; where it cannot, it answers that alone, one bit, and the request reads on masked. The core relays what is sealed and reads none
of it.

A reply rendered in clear carries a head signed by one of the masker's reply-signing keys, which a client takes only from a certificate
its anchor verified (`ReplyKeyDirectory`, `packages/anchor/src/replyKeys.ts`). A kid it holds no usable key of is a rotation: the client
reads again the certificates the core serves (`GET /v1/masker/certificates`), never a store's, at most once every `REREAD_INTERVAL_S`
(60 s), and takes the key or refuses `reply_signing_key_unknown`. The SDK's client starts with no certificate taken
(`packages/sdk/src/client.ts`): a process that sealed nothing reads them at its first reply in clear, as each run of
`gb identities list --consent clear` does.

## The answer and its second read

The agent (`services/core/src/answer/agent.ts`) holds every tag its model's answer writes to what the request showed it. A tag that no
text shown to it holds sends the answer back once, its note naming the tag; a second such answer ends the agent with no answer
(`unheld_forms`). In an answer of the memory, a tag the masker wrote for the model's own words in clear counts so, unless the request's
sources hold those words (`sourced`). An answer given before any read of the memory is sent back once, with a note that it rests on the
first search alone (`FIRST_SEARCH_NOTE`), whatever it rests on: an answer resting on the catalog's versions, which the first context
lists, takes a second step, the same answer given again.

An answer is complete where it rests on a read and on none that is partial (`services/core/src/answer/reads.ts`). A list is read whole
only from its first page, through each `next_cursor` the page before gave, to a reply that says `complete`. A read that starts from
another cursor -- a graph's `cut_at` (`services/core/src/search/tools.ts`), or one the model wrote -- reads its set whole only once its
first page is read too, so an answer resting on it alone is partial.

The second read reads again what each row an answer shows rests on (`stillReads`, `shownWith` in `reads.ts`):
- A record's `closed_by` names its closer by its id alone, the kernel's standing carrying no Space (`markOf` in `search/tools.ts`). So the
  second read reads the closer's document again, not the record: a closing record withdrawn while its document is still read leaves the
  answer resting on the record it closed.
- A record's mark names the documents of what stands beside it and of what closed it with no version, so the second read takes each at
  the version it finds (`[document, null]`), where a search row's documents are held to the version read.
- A record's mark names, to the model, what holds now in the place of each of its values that no longer does (`no_longer_holds`), with its
  record and its document, and the other statements that say so (`proved_by`): the second read reads each again, the document at the version
  it finds. Each record that states what holds now is a source of the completions after it.
- The version of each document a record's mark names in a list -- of what says that a value no longer holds, of what stands beside the
  record, of what closed it -- is among those the request's reads saw, as a search's rows' are (`markedVersions` in `search/rows.ts`). So
  is that of each statement by which a records unit row tells an end, or the day of one to come, which the row names in none of its members
  (`endedBy`, `frontOfUnit` in `storeReads.ts`).
- A records unit row names its front's `said_by` and each list's newest records. A front formed of more records than those
  (`said_by_total`, a list's `count`) is held to the records the row names alone.
- A `unit_history` row's `[Space, id]` is read again whole.

## What an answer goes with

A thread keeps with each answer the sources a deletion or an erasure finds it by (`walkOf` in
`services/core/src/repositories/derivedAnswers.ts`): the writes and the documents' versions its model was shown, the facts its thread
listed, and the catalog's versions it rests on. A document's deletion walks by its versions and its writes. A person's erasure walks by the
writes that name them, and by the versions before the current one of each document that names them, in its rows or among the names its pages
proposed (`earlier` in `erasePersonRows`, `storeErasure.ts`): which of those versions named them nothing kept says. A change of the masking
profile walks by the versions it withholds, those before them, and their writes (`settingsWritten` in `projects.ts`). So what a reply shows
is kept by both, whether the answer uses it or not. A table's line that a computation only counted is kept by its document's version alone:
the count holds none of its words, so the document's deletion takes the answer, and the erasure of a person whom the line names leaves it,
unless the document was sent again since.

The walk looks a long list up a part at a time (`restingOn`, `LOOKED_UP_AT_ONCE`): the index holds each answer it finds against every value it
was asked, so that a list asked whole would cost its length at every answer.

Each tool of the agent tells what its reply shows, once the reply is written and cut to its room (`onShown`, `ToolOptions` in
`services/core/src/search/tools.ts`; `agentTools` in `answer/tools.ts`; `privateTool` in `answer/private.ts`), and the first search's rows
are told alike. One telling says of each fragment -- a passage, a record, a table's line, a role, another form of a name, an end, what
closed a record or stands beside it -- where it is written (`Fragment` in `search/written.ts`): its document, the version read, the write
its words were masked in, and their writer, by its namespace and the speaker its document declares (`SaidIn` in `storeReads.ts`), which a
read looks up for a model's reply alone (`SaidAsked`). So of what a reply shows, what an answer goes with and whether its thread was shown
an agent's text (`agentWrote`) are told in one: the words of an agent mark the thread, and so does what they did to a record it shows, as the
one that closed it. The version a row was read at is told with it (`onVersions`), of the rows the reply shows alone. The next
completion, whose prompt shows the reply, takes both into the answer's sources (`sentOf` in `answer/serve.ts`), whatever the completion's
own source had room for: that one holds the newest rows' texts, within the masker's bounds. A reply no completion was shown adds nothing.
What is cut from a reply is not told; a row given in parts is told with its first part, and a line of what no longer holds that is left to
its field's name for want of room (`no_longer_holds_more`) with its row, since the name says that it moved.

- **Each record a reply names is told.** Of what a reply gives with no record named, one that says it is: a role by a record that writes it,
  a form of a name by the passage that writes the two as one, for each pair that leads to it, a candidate by a passage of each of the two for
  each word they share.
- **What marks a record is told where its own words do not say it** (`marksOf`, `readUnitHistory`): what closed it, found it wrong,
  challenges it or stands beside it; the value of a challenger found wrong, which is that of what took its place (`stood` in
  `frontOfUnit`); each word said by the day that an occurrence is over, where it is over or challenged (`over`); and, in a unit's history,
  the day it holds from where another statement says it (`begun`), as a correction holds from the start of the one it corrects. A list gives
  no such day: a statement of a covered period that a dated change within it puts off to a day to come is marked `planned` there, and told by
  its own words alone.
- **A records unit row says more than the records it names** (`ToldOfUnit`, `frontOfUnit`): the unit's words, the day a value holds since or
  is attested until, the day of the next change or of an occurrence, an end, what closed, found wrong or challenges a record its lists name,
  and, with `held_in`, each value of the period, with what gave it there and what closed it. The store tells a statement that says each, in
  no member of the reply. It asks the kernel again for a period's values, and, where a statement the row does not name may have closed or
  challenged a record its lists name (`hidden`), for which did: each item by itself at a day past every other (`alone`), since the standings
  at the day set each value in front beside every other, which a unit of hundreds of amounts pays by their square. What challenges a record
  is read off those standings alone, asked of the statements that may challenge one (`contested`): a plain claim does not.
- **How many there are is nobody's words**: a list's `total`, a unit's `count` and `said_by_total` tie an answer to no document, and
  neither does a document named beside a count alone: where an identity stands (`places`), a table no record holds the lines of
  (`table_lines_no_record_holds`), or a text not read whole for its records (`documents_not_read_whole`, `notReadWhole` in `storeReads.ts`):
  none of its words is shown. Nor does what a page of records says of its rows' keys (`key_note`, `keyNoteOf`), read off the rows it
  shows. A computation is made of its lines, and tells the document of each it read for its result (`onMadeOf` in
  `answer/contract.ts`): of each it took, with a value or none, of one that repeats a unit, with the line taken in its place, of one of a
  later day, and of each value of a unit stated twice; those of an earlier result it computes on were told with that one's reply. A line
  that a later value of its unit superseded is counted among those that repeat the unit, where the unit holds one value, and so ties the
  computation to its document. One that the conditions leave out, one of another shape than its table's first line, which the reply numbers,
  and one superseded in a unit stated twice tie it to nothing unless the reply shows them, as a unit that a filter leaves out ties a page of
  records to nothing. The write of a line is told too where the reply shows the line, as one of a unit stated twice, or where the line's
  value was taken into the result: of a line only counted, its document's version alone.
- **What the agent's first context lists is not told**: a document of that list, or a version of the catalog, is a source where the answer
  rests on it or names it (`rested`, `restedVersions`).

What a reply shows is bounded, its 12,000 characters and the values of 2,000 lines that a computation takes at the most, and what is told of
it is not by that: a count of lines tells the document of each line it counts, hundreds of thousands of them too, a period asked of a unit
each statement that makes a part of it, and an end, or an occurrence over or challenged, each word that says so.

The versions kept stand in two runs, first those the request's reads saw of what a completion was shown (`SeenVersions`), then the
others its replies showed words of or counted a line of; `versionsSeen`, beside the answer's member, says how many the first are where there
are others (`answerKept` in `services/core/src/http/turnRoute.ts`). The first alone say at which version a fact the turn remembers replaces
a document (`shownOf`), and which rows a turn asked again and a history in clear read again (`versionsSeen` in `conversationTurns.ts`). A
deletion walks by both.

## The search's words and ties

The search is one statement under the read rule (`services/core/src/repositories/passageSearch.ts`). Its two channels, BM25 for the words
and HNSW for the vectors, read each Space in a branch of its own, through that Space's partition and index, each to `CHANNEL_K` (40)
rows, and the two are fused by reciprocal rank.

A question's words reach BM25 through `core.lexical_query` (`services/core/db/lexical_query.sql`). It keeps the first written token of
each lexeme once, so a repeated word counts once, and a hyphenated compound whole without its parts, which BM25 reads again inside the
compound. A URL has no such rule: the english configuration reads the URL, its host and its path as three tokens, so a host written once
in a question counts twice.

Each Space's lexical branch orders by its score alone before its `LIMIT` (`lexicalBranch`), and its vector branch by its distance alone
(`vectorBranch`). The passage's address -- its document, then its place -- breaks ties only after the branches' union; only the exact
order a Space takes where its HNSW scan gives fewer than K rows orders by the address. Where more than K passages of a Space share a
score, which of them reach the fusion is the index's choice, and it can change when rows are written again, vacuumed or merged.

The search expands a question's identity tags to their classes by the id alone (`expansionOf`). The store's tools expand a tag where its
id is saved in the tag's class, and read any other as written (`askedClassCte`, `services/core/src/repositories/storeReads.ts`). Both look
for a name under each type a name takes, since a row may keep a type that a card's line gave it before a context gave it its own
(`nameTags.ts`, [the masked registry](data.md#the-masked-registry-and-the-codes-of-raise_gb)). For the same reason what compares two rows'
texts -- two values of a field, a line's unit, a path's identities, one writer's equal passages -- compares them with each name's tag in
one writing (`inOneWriting`, `oneWriting` in `packages/gbtag/src/grammar.ts`). Of a name that they write two ways a reply gives one
(`asShown`): the tag of the type that the registry holds, where one of them writes it, else one of a kind that the request may show its
reader (`leaves` of a `StoreRead`), since a name leaves in clear only where its tag's kind and the registry's both may. Equal passages whose
latest writes a name otherwise than the registry holds it stay each a row (`passageSearch.ts`, `asRegistered`). And of two columns of a
table headed by two tags of one name, the one that writes the tag asked is read (`columnAt`, `cellHolds`).

A filter by a part of a value looks for it in what a row shows, a tag's letters none of it but a card's last digits; for one that holds a
tag, in what the row stores (`holds` in `storeReads.ts`).

## The model provider

`packages/model-client` is the one copy of the code that calls a model, for every process that does: the core's API for the vectors,
its worker for the ingest's stages and the vectors, and the masker for an answer's completion and the release. In the masker only
`services/masker/src/model/chat.ts` and `release.ts` reach it (`masker-reaches-no-model-client`); `no-package-reaches-the-model-client`
keeps any package between out of it; the composition alone imports those two (`masker-composes-its-chat-model`), and the process's entry
alone imports the composition (`masker-composition-is-its-entry`). It uses Node's own modules alone.

- It calls two surfaces: `POST /v1/chat/completions`, buffered, and `POST /v1/embeddings`.
- The JSON completion (`packages/model-client/src/json.ts`) is what the core's stages and the masker's completion build on: one user
  message, asked for as JSON and held to a schema where the call gives one, read by `parseJsonAnswer`, and asked once more where the
  answer is not JSON (`JSON_ASKS`, two asks in all).
- A chat message may go in parts, and a part that ends a prefix later calls repeat carries a cache breakpoint (`ChatTextPart`), where
  the provider writes its cache. An answer's usage counts the input read from the cache and the input written to it
  (`packages/model-client/src/usage.ts`). A chat request may bound its answer (`maxOutputTokens`, sent as
  `max_completion_tokens`).
- It calls OpenAI's address with a key, or a gateway compatible with OpenAI's API. With `GENESYSBRAIN_MODEL_GATEWAY_HEADERS` on, a
  gateway receives the call's project, purpose, idempotency key and attempt's budget in headers; OpenAI receives none.
- A call that does not answer comes to one of five outcomes, each a class of its own (`packages/model-client/src/outcomes.ts`): retry,
  deferred, refused, configuration, stop. An answer is read up to `ANSWER_LIMIT_BYTES` (64 MiB). Its failure says besides whether the
  provider took a request of it, in any of its attempts, and may have it paid for (`taken`); and, where another try may get past the last,
  whether the provider was away for any call alike (`away`). The ingest's queue waits by the two ([The queue and the
  worker](data.md#the-queue-and-the-worker)). A request larger than all that an account grants in a minute is refused with the 429 of any
  other, for good, and the sentence that says so is not read. What tells it apart (`largerThanItsMinute`) is what the answer says is left,
  by the headers that OpenAI documents -- the whole of the minute's tokens, `x-ratelimit-remaining-tokens` no less than
  `x-ratelimit-limit-tokens`, the project's own limit whole too where the answer names one, and some requests --, beside the request's own
  length: at five characters a token, more than a text has in any language, it still asks for more than the smaller of those limits. The
  length is needed, since a limit of the day leaves the minute whole. Such a 429, of the code `rate_limit_exceeded`, of no rate of requests
  by its `type` and with no `retry-after`, is no provider away. An answer that says less, as a gateway's may, is read as any rate: nothing
  else that an answer holds tells such a request from one that waits its turn.
- A question whose vector does not come is refused by what its call came to (`noVector`, `services/core/src/http/answers.ts`), whichever
  route asked: a configuration or a stop is 503 `model_provider_refused`; every other outcome 503 `unavailable`, a refusal's with the detail
  `QUESTION_REFUSED` (`packages/surface/src/problems.ts`). A configuration or a stop that an answer's agent meets in a search of its own
  ends the request the same way; at any other outcome the agent is told that the search read nothing, and goes on. The outcome, the
  provider's status and its code, one of `PROVIDER_CODES`, go to the request's line alone, as `outcome.provider`.
- Its settings are refused at the start by their names (`packages/model-client/src/settings.ts`), and the root's `.env.example` names
  each. No model is written in the code; each process reads the models of its own purposes alone. The release's destination has settings
  of its own and no default (`RELEASE_SETTINGS`).
- Its suites run on two doubles on the loopback, OpenAI's and a gateway's (`openaiDouble.ts`, `gatewayDouble.ts` in
  `packages/model-client/src/testing/`). A suite of a JSON completion runs on a double that stands where the client stands
  (`transport.ts`).

The client calls through Node's global `fetch`, with no dispatcher of its own (`packages/model-client/src/client.ts`). Node's transport
ends a call whose answer has not begun within 300 s (undici's default `headersTimeout`), whatever the call's budget, and the client reads
that end as its budget's (`ModelCallTimedOut`). A call that names no budget takes `GENESYSBRAIN_MODEL_TIMEOUT_MS`, 60 s unless set; a
call's budget is bounded only by Node's longest timer. No answer is streamed: it begins once the model has written the whole of it, so a
call is as long as its answer, and a connection dropped before it begins does not say how far the model had come. The client reads one
dropped within `UNDER_WAY_MS` (1 s) of its request as a call the provider did not take, and one dropped later as a call it did.

A call that was cut -- its budget spent, the transport's 300 s, a 408 or a 504 (`wasCut` in `outcomes.ts`) -- is sent again as the client's
next attempt, the first answer paid and lost, except where its caller goes on past its failure (`callerGoesOn` in `json.ts`): the same call
would be cut again, and the caller asks for a shorter answer. The budget such a caller gives is the whole call's, its attempts and the waits
between them, where any other call's is each attempt's. The worker gives a brief's and a schema step's call what is left of its job's 10
minutes where that is longer than their own budgets, 120 s and 180 s (`BRIEF_TIMEOUT_MS`, `SCHEMA_TIMEOUT_MS` in
`services/core/src/ingest/document/`): their answers are short. A document's records are the long answers. They are asked for 25 a call at
the most (`PART_RECORDS`), which at 90 tokens a second come in one to two minutes, so that at half that speed each still comes within the
300 s ([The stages](data.md#the-stages)).

The client keys the provider's prompt cache with an HMAC of the project's id and incarnation, under 32 random bytes each process draws
at its first key (`cacheKeyOf`). The key is opaque and ends with its process: each process writes its own copy of a project's repeated
prefix, and a restart writes it again. The deploy's front sends one project's requests to one API process (`deploy/kubernetes/front.cfg`,
a consistent hash on the project's id). A process withholds the provider's key and every cache key it drew, by runs of `KEY_RUN`
characters, from what it keeps of an answer or an error (`Withheld`, `drawnRuns`; `holdsRun` in `settings.ts`); a key another process
drew it does not know.

The release's destination (`services/masker/src/model/release.ts`) sends one request of one attempt: a single message opened with a
random value drawn for it alone, so no text another composes shares its first bytes in a provider's cache; its answer bounded; no cache
breakpoint, no cache key and no header of the product's.

## What the core can learn from the masker

The masker answers in forms whose lengths and counts follow what the core holds already: slots as wide as their kind (`gbc/1`), frames
as wide as the masked result shows (`packages/seal/src/frame.ts`), keys answered to their most. What still follows the content, and
the core can observe by timing a call or counting its rows, is below; a change near one of these keeps it from widening.

| What the core can observe | What it follows | Where |
| --- | --- | --- |
| A computation's time | steps its operation and size fix, but a whole number read by other steps than a fraction, and an amount's text read into a number in a time that follows the text; every reading handed in one shape (`Inputs`) | `services/masker/src/compute/evaluate.ts`, `amounts.ts` |
| A rendering's time | each row's dictionary opened and every value read, a longer value a little longer; rows that mix values of no unit with values of a unit, a text of no unit read through a stored source (`readText`) | `services/masker/src/codec/content.ts`, `packages/seal/src/units.ts` |
| The identity step's rows | a name's form past its family's cap is held `too_long`, and its page writes the identity's canonical in its place, whose words the judge and the proposer read: `core.identity_judgments` and `core.identity_roots` can show that a name is past its cap | `services/masker/src/identity/pages.ts`, `FAMILY_CAPS` |
| An erasure's time | the pieces' keys of each of her names made word by word (`piecesOfWord`): as many keys whatever her names hold, but a time that follows their words and bytes | `services/masker/src/tags/erasure.ts` |
| The proposals' count | the proposer asked only where a pair of a page's names stays open (`open`), which the masker decides on how the names are written: `core.identity_proposals`' rows and a slice's counts follow it | `services/masker/src/identity/step.ts` |
| The judgments' count | a pair of names that their writing alone parts, but for two persons that a space does, or of organizations of which one has words more at an end, and that no passage shows side by side, is read twice more, with what the judge is told of it (`toldOf`), where the judge does not join it untold: `core.identity_judgments`' rows and a slice's counts follow it | `services/masker/src/identity/step.ts` |
| A list's time | `unsurePairs`: how many scores one padded length holds, how often a pair it keeps is nearer than the farthest held, and each held record's two values, written at their UTF-8 length | `services/masker/src/calls/identityList.ts` |
| A question's name key | one key sent: what the name writes alone, else its node's own (`askedText`); a short text's key meets no class where two classes claim it, and two names of one short text send one key | `services/masker/src/identity/names.ts` |
| A step's time | the keys it publishes laid out in steps the nodes, their types and their classes count (`publishedNames`, `CLASS_KEYS`, `CLAIM_STEPS`, `WALK_STEPS`), but each step's work follows its name | `services/masker/src/identity/names.ts` |
| The tags around a value | the NER reads a word in its context, so the tags it gives the words beside a value may differ with the value; the two worlds compare the core's reads on the NER's double, which reads such words alike | `tools/sealed/testing/twoWorlds.ts` |

## A request's end and the database client

The core's Postgres client is `packages/db/src/index.ts`, over the driver `postgres` 3.4.9 (`package.json`). Its statement policy
(`STATEMENT_POLICY`) bounds each statement by `statement_timeout`, 20 s, and a pause inside a transaction by
`idle_in_transaction_session_timeout`, 60 s.

A route's statements end with its request (`forRequest`):
- a statement asked for once the request has ended is never sent;
- one waiting for a connection leaves the queue;
- one the server runs is cancelled there, its connection kept until its own answer says how it ended, or the policy's bound passes, then
  closed and never handed to another request;
- a transaction ends with its request only while it waits for its connection: once begun, it runs to its end under the server's bounds;
- a statement outside a transaction refused for a serialization failure or a deadlock (`40001`, `40P01`) is sent once more while its
  request lasts.

So the session exchange stops the provider's question when its request ends, never the mint's transaction.

The driver has four behaviours the client works around, each read again at an upgrade of it:
- A connection whose opening statement is cancelled is lost by the driver: once logged in, it skips the statement and never tells the
  pool the connection is open. The client keeps the driver's cancel mark on such a statement, so it is never sent, and closes the
  connection once the driver reads that mark (`endedWithItsRequest`; `closedOnceReached`, a getter on the driver's `cancelled` field,
  which is not its API). The connection keeps its place in the pool until then. `services/core/src/repositories/statementPolicy.test.ts`
  says whether the defect and the workaround still hold.
- The driver reads the array types on each new connection in a promise it drops (`fetchArrayTypes`, with `fetch_types` on): any failure
  of that read is a rejection nothing holds, which ends the process (`packages/line-writer/src/process.ts` writes a closed line and exits
  1). The client never closes a connection during that read, and holds such a rejection only while a pool closes (`heldWhileClosing`).
- The driver opens a connection again at once, and for ever, when its server closes it cleanly during the startup, with no error
  (`closed`, `reconnect`). The client keeps such a connection in its place in the pool until the driver reaches its statement, so at most
  the pool's size of them loop. A proxy in front of the database that accepts and closes while the database is down makes every place
  loop.
- A connection reset while an answer it has not read waits on its socket rejects the statement in flight, but the ROLLBACK its
  transaction then queues on the dead connection is neither sent nor failed. The transaction's error reaches its caller only when the
  request's signal ends the connection at the deadline, answered 503 `deadline_exceeded`; a connection closed in an orderly way fails its
  statements at once (`services/core/src/repositories/testing/heldRelay.test.ts`). Every transaction of the core is exposed to it. A
  creation asked again with its operation's key answers what committed (`services/core/src/http/creationRoutes.ts`).
