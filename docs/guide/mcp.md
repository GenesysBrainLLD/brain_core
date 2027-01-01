# The MCP

This page covers the two MCP servers through which an agent's host uses GenesysBrain: the local one, which the CLI runs, and the hosted
one, at the masker's edge; how a host connects to each; the tools each gives; and what the credential behind them lets those tools do. The
tools are the API's operations, each described as its operation is ([The CLI](cli.md), [What an operation promises](promises.md)).

## The protocol

Both servers take a host of either of the protocol's two eras, and tell which one each message is of ([the protocol's page on
it](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)). A host does nothing for it: the tools, their arguments and
their answers are the same.

- **`2026-07-28`**, the stateless revision. Nothing opens the server: every request carries in its `_meta` the protocol's version,
  `io.modelcontextprotocol/protocolVersion`, and the client's capabilities, `io.modelcontextprotocol/clientCapabilities`. `server/discover`
  describes the server, and its `supportedVersions` lists the five revisions of this page.
- **The older revisions, `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`**, which most hosts of today speak. A host opens with
  `initialize`, and is answered with the revision it asks for where it is one of the four, else with `2025-11-25`, which it takes or leaves;
  none of its requests names a version in its `_meta`. A `ping` is answered.

The two methods of `tools`, `list` and `call`, give each tool with the arguments it takes and call one, for both. A result to a host of
`2026-07-28` carries besides what that revision alone has: `resultType`, the server's name and release in its `_meta` and, on the server's
description and on the list, `ttlMs` and `cacheScope`.

Two things an older revision has are not served. A message is one request: a list of them, which `2025-03-26` alone allows, is refused,
-32600. And the hosted server takes the streamable HTTP transport alone, never the HTTP+SSE of `2024-11-05`: a host that speaks no other
opens with a `GET`, which is answered HTTP `405`, and does not connect. Neither server sends a request of its own, or a notification.

A JSON-RPC answer names its request by the id the host wrote, a number's digits as they were sent, however many. A refusal the hosted server
makes before it reads the request's body names none, nor does one of a message whose id does not read; and its `401`, which tells a host to
be authorized again, is an HTTP answer and no message of JSON-RPC's. A host shows nobody an answer's headers: so a refusal of the hosted
server's holds the HTTP request's id too, `requestId`, in an error's `data` or in the text of a tool's result, and one of the local
server's the id of the answer the core refused its call with. Whoever runs the installation finds the request's line in the log by it
([Refusals](promises.md#refusals)). A refusal of the protocol is a JSON-RPC error, its next step in its `data.nextStep`:

| The request | The error |
|---|---|
| At the local server, its `_meta` names a version that is not `2026-07-28`, the client's capabilities beside it; at the hosted one, its `MCP-Protocol-Version` names none of the five, or an older one that its `_meta` names too | -32022. `data.supported` lists the five revisions; `data.requested` says back the version named where it has the protocol's form, `YYYY-MM-DD`, and is `""` otherwise |
| At the hosted server, its header names `2026-07-28` and its `_meta` lacks the version or the client's capabilities; at the local one, it is no `initialize` and its `_meta` names a version, whichever it is, and lacks the client's capabilities; or it has no such `_meta`, is no `initialize` and no `ping`, and no `initialize` came before it | -32602, with `data.supported` |
| An `initialize` that names no version in `params.protocolVersion` | -32602, with `data.supported` |
| An `initialize` whose header names `2026-07-28`, at the hosted server; one whose `_meta` names a version, whichever it is, at the local one | -32022: `2026-07-28` has none, and an older one's names none there |
| A method the servers do not have | -32601 |
| A tool's call whose `params.name` names no tool of the server | -32602 |

## The local server

`gb mcp serve` is the local server, on its standard input and output: it writes nothing but MCP on its standard output, its logs on its
standard error. It runs in a working folder, whose manifest (`gb init`) gives each input a call names none of, as [The
CLI](cli.md#the-working-folders-manifest) says -- an ingest that names no Space goes to the manifest's first, and where it names several the
tool's result says so, in a text after its answer's --, and calls, at each call, with the credential the CLI would, as [The
CLI](cli.md#which-credential-a-command-calls-with) says: where it finds no key, the session of the person who signed in, with their whole
reach. Check the caller with `gb auth status` in the host's environment before a host's agent is given the tools: with a key, the server
asks the core the same each time a host asks for its tools, and lists those the key may call ([What a key lets them
do](#what-a-key-lets-them-do)). It seals for the masker each call of a sealed operation -- an ingest, a search, a tool --, as the CLI does;
the job's state, the Spaces, the catalog and the feed are signed calls. It reads one message a line from its standard input, with no bound
on a line's length: a host that never ends a line grows the server's memory until the host ends it.

**How it ends.** At its input's end, and at a `SIGTERM`, a `SIGINT` or a `SIGHUP` though that input is left open, it reads no more. It gives
up the calls that only read, which get no answer, waits three seconds at the most for those that may write, answers each, and ends once the
host has read its output, or, after a signal, a second later at the most. A second signal ends it at once. A write whose own answer has not
come in those three seconds is answered as a call refused, `interrupted`, whose next step says whether it may have been made. So a host that
holds no answer to a write, or that one, looks before it sends it again: its agent searches for what the write says, since the server,
started again, would send the same call as another write.

A host runs it as a command in that folder, the key's file in its environment, and a `PATH` that holds the folders of `gb` and of Node and
the system's own, `/usr/bin` and `/bin`, whose tools `gb`'s launcher calls. In a host's configuration, that is:

```json
{
  "command": "gb",
  "args": ["mcp", "serve"],
  "cwd": "<the working folder>",
  "env": { "GB_CREDENTIALS": "<the key's file>", "PATH": "<the folders of gb and node>:/usr/bin:/bin" }
}
```

The working folder of an agent, its manifest naming the project and its Space, made once:

```sh
mkdir -p "$HOME/agent" && cd "$HOME/agent"
gb init --project <projectId> --space <spaceId>
```

A host of a few lines of Node, which starts the server and sends it three requests of the stateless revision, `2026-07-28`, one a line, with
the key of [The two SDKs](sdks.md):

```sh
cd "$HOME/agent"
GB_CREDENTIALS="$HOME/keys/agent-one.env" node --input-type=module -e '
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
const _meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
const requests = [
  { jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta } },
  { jsonrpc: "2.0", id: 2, method: "tools\/list", params: { _meta } },
  { jsonrpc: "2.0", id: 3, method: "tools\/call", params: { name: "genesysbrain_search", arguments: { question: "Who manages the depot?" }, _meta } },
];
const server = spawn("gb", ["mcp", "serve"], { stdio: ["pipe", "pipe", "inherit"] });
const unanswered = new Set(requests.map((request) => request.id));
const late = setTimeout(() => { console.error("no answer to", [...unanswered].join(", ")); process.exitCode = 1; server.stdin.end(); }, 120000);
createInterface({ input: server.stdout }).on("line", (line) => {
  console.log(line);
  unanswered.delete(JSON.parse(line).id);
  if (unanswered.size === 0) { clearTimeout(late); server.stdin.end(); }
});
for (const request of requests) server.stdin.write(JSON.stringify(request) + "\n");
'
```

The server answers a line a request: its description, its tools, and the search's rows as the tool's text content, each matched to its
request by its id. A host gives a call up with `notifications/cancelled`, the call's id its `requestId`: the call is answered nothing, and a
write the core has taken goes on to its job. At its input's end the server stops, as above: a host keeps that input open until it holds an
answer to each request, as this one does, which closes it then -- or after two minutes, naming the ids left unanswered, exit 1. A method's
slash is written `\/` here, as JavaScript allows. A write through `genesysbrain_ingest` has its operation's key and its memory id minted by
the server, never the model, and kept in that process's memory 300 seconds from their minting for the same arguments, each one left out
taken as its default: the same call asked again of that process within them, its answer lost, is the same write; other arguments, past them,
or after the server's restart, another. So a write whose job failed, or whose memory has been deleted, is sent anew past them: within them,
the same call is given that job back, and once the job has ended the result's text says so, in a `nextStep` beside it, as [the hosted
server's](#the-hosted-server) does, with 300 seconds in place of its ten minutes. It counts an untyped memory's text -- no `type`, no
`records` -- before sealing it, as the SDKs do: one past 20,000 UTF-16 code units that copies no tag is refused before it leaves, naming its
length and the bound; one that copies a tag, and a typed write, the masker counts once it has made them, naming neither
([Limits](limits.md#writes)).

Where a refused call may be made again, its next step says so in the server's words, by the tool to call, since no tool takes a key, an id
of a write or a header. Of a `genesysbrain_ingest` that the core refused before it wrote it says that nothing was written, and has it called
again however long after, unless a call of the same arguments within those 300 seconds may have written. Of one that may have written it
says for how long the same call is the same write, while the server goes on running, and that any other is another write, before which the
first is looked for with `genesysbrain_search`: found, it need not be written again; not found, it may still be waiting to be indexed, where
no search finds it, so the step has the model look again later, or stop and tell its person, as a caller that may not search does. Where the
answer of any of the call's tries was refused or never came, was a proxy's page or a failure of the core's own, or, before the last, its
`deadline_exceeded` or `unavailable`, the step says that the write may have been made.

## A host's MCP client

Most hosts connect to the local server as they are; the hosted one takes a host that has a client document of its own ([The hosted
server](#the-hosted-server)). The official SDKs' clients were tried with both servers, each at its last stable release of 2026-12-24 and in
every mode it has -- the connection, the list, a write, a search, a call that is refused, a call given up --, and each connects:

| The client | Its mode | What it speaks here |
|---|---|---|
| TypeScript, first line: `@modelcontextprotocol/sdk` 1.32.3 | its one | `2025-11-25` |
| TypeScript, second line: `@modelcontextprotocol/client` 2.6.0 | the default, or `legacy` | `2025-11-25` |
| | `auto`, or a pin of `2026-07-28` | `2026-07-28` |
| Python, first line: `mcp` 1.30.0 | its one | `2025-11-25` |
| Python, second line: `mcp` 2.4.1 | the default, `auto`, or a pin of `2026-07-28` | `2026-07-28` |
| | `legacy` | `2025-11-25` |

At the hosted server each takes its streamable HTTP transport, on `https://<the edge's host>/mcp`, and signs its person in by its own OAuth,
where its host gives it the address of its client document: `clientMetadataUrl` in TypeScript, `client_metadata_url` in Python ([The hosted
server](#the-hosted-server)). An answer, or a reasoned one, may take 90 seconds at the local server and 115 at the hosted one: the two lines
of TypeScript end a call after 60, unless the call is given a longer `timeout`.

A client of the second line of TypeScript, started by a host of its own, at the local server:

```ts
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
const client = new Client({ name: '<host>', version: '<version>' }); // or, for 2026-07-28, a second argument: { versionNegotiation: { mode: 'auto' } }
await client.connect(new StdioClientTransport({ command: 'gb', args: ['mcp', 'serve'], cwd: '<the working folder>',
    env: { GB_CREDENTIALS: '<the key\'s file>', PATH: '<the folders of gb and node>:/usr/bin:/bin' } }));
```

With that transport, `auto` and the pin start the server twice for each connection: first for a probe of the revision, which the client
closes once answered, then for the session. In Python, the second line's is
`async with Client(StdioServerParameters(command="gb", args=["mcp", "serve"], cwd=..., env={...}))`, both names from `mcp`, and it starts
the server once.

A host that does not connect reports why. The error -32022 says that a request named, in its `_meta` or its header, a version not served
there, `data.requested`, or that an `initialize` named `2026-07-28` there, which has none: `data.supported` lists the versions served, the
older ones each opened with `initialize`, and a client that speaks a later one alone is to be brought to one of those above. At the hosted
server, the HTTP `405` of a first `GET` says that no stream is opened there, which a host of streamable HTTP may ask for too, and does
without: where a `POST` follows, what that was answered is the reason; where none does, the host speaks the HTTP+SSE transport alone ([The
protocol](#the-protocol)). A local server that ends at once says why on its standard error, as any command of `gb` does. A host that fails
to register itself, at its person's sign-in to the hosted server, was given no client document, or takes none.

## The hosted server

The hosted server is at the masker's edge, `https://<the edge's host>/mcp`, over streamable HTTP. Any host with a client document on the
public internet may sign a person in, and then has that person's reach, every reply masked. An administrator registers a host in a project,
to approve it for the clear and, with `--limits '{"requestsPerMinute":<n>}'`, to hold its calls to a rate there:
`gb --admin apps create <name> --kind mcp_client --mcp-client-id <the document's address>`, an app of the kind `mcp_client`, then
`gb --admin apps update <appId> --if-match <revision> --approval approved`, the revision the app last answered. A host signs its person in
by OAuth 2.1, with PKCE (S256) and the resource indicator, at the core's authorization server, and calls with the edge credential it is
given (`gbe_`, of the audience `edge-mcp`; the one `gb auth edge-token` mints is the REST edge's). Each request is a `POST` of
`application/json` with that credential as its bearer, no end user's header, and no `Origin`, since the edge refuses, `403`, any request to
`/mcp` that carries one, on every method, and no setting allows one; and in a tool's arguments the project and the Space it asks for: the
host's agent is told the project's id (`gb projects list`), since no tool lists the projects. The installation's front passes the edge's TLS
through ([`deploy/README.md`](../../deploy/README.md)). A local installation on a Mac has none of it ([A local installation on a
Mac](install-mac.md), "What it does not do that a server does").

Its headers say which revision a request is of:

- **`2026-07-28`**: `MCP-Protocol-Version: 2026-07-28`, as its `_meta` says; `MCP-Method`, its method; and on a tool's call `MCP-Name`, the
  tool. A request whose `_meta` names a version and that has no `MCP-Protocol-Version`, or another's, is refused, HTTP `400`, with the error
  -32020; so is one whose `MCP-Method` or `MCP-Name` is not its own. Of the refusals of [The protocol](#the-protocol), a method the server
  does not have comes under HTTP `404`, a tool it does not have under `200`, any other under `400`.
- **An older revision**: `MCP-Protocol-Version` with the revision its `initialize` was answered with, on every request after it; the
  `initialize` has none, nor does any request of `2025-03-26` or `2024-11-05`, which have no such header. No session is opened: the server
  gives no `Mcp-Session-Id` and ignores one sent, and a `GET` or a `DELETE` is answered `405`, which these clients take for a server that
  opens no stream. Of the same refusals, a method or a tool the server does not have and an `initialize` that names no version come under
  HTTP `200`, where these hosts read a JSON-RPC error, any other under `400`.

A header naming any other version is refused, HTTP `400`, with the -32022 of [The protocol](#the-protocol). A call is given up by closing
its connection, as a host of `2026-07-28` does, which ends the work, but for a write the core has taken, whose job goes on. An older host's
`notifications/cancelled` is accepted and ends nothing, since no request here knows another: the call goes on to its end, a write to its
job.

A host finds the authorization server from the edge's `401`, which carries
`WWW-Authenticate: Bearer resource_metadata="https://<the edge's host>/.well-known/oauth-protected-resource/mcp"`, with
`error="invalid_token"` where the core refused the credential. That document names the core as the issuer, whose metadata is at
`<the core's origin>/.well-known/oauth-authorization-server`. It takes a host by its client document alone,
`client_id_metadata_document_supported`, and registers none that asks: its metadata names no `registration_endpoint`, so a host that can
only register itself signs nobody in. The host is a public client: the token endpoint refuses a request with an `Authorization` header,
`401 invalid_client`. The client id is the https address of the host's client document: printable ASCII, 2,048 characters at most, written
as a URL parser writes it, with a path and no user, query or fragment. The core fetches the document at every authorization, following no
redirect, reading 5,000 bytes and spending 5 seconds at the most, and takes only a `200` answer of `application/json`; where any address the
name resolves to is not on the public internet, the fetch is refused. The document is a JSON object: its `client_id` matches the client id
byte for byte; its `client_name` has 1 to 200 characters and no control character; it lists 1 to 20 `redirect_uris`, each 2,048 characters
at most; it has no `client_secret`; and its `token_endpoint_auth_method`, where present, is `none`. A request's redirect matches one of
those addresses exactly, a loopback one at any port, and is either https on the client id's own origin, or http on `127.0.0.1`, `[::1]` or
`localhost`, of which the consent page warns. An https redirect on another origin is refused. The scope is `genesysbrain`, or none. The
person has 10 minutes from the authorization request to the consent, and a code lasts 60 seconds. A request refused before the person signs
in is answered in the browser, never redirected to the host.

A host's sign-in is a refresh family. Its access token, a `gbe_` of the audience `edge-mcp`, lasts 15 minutes and never past the family's
end; its refresh token, `gbr_`, is replaced at every use, and one presented a second time closes its family -- a retry after a lost answer
among them --, so that the host's person signs in again. A family ends after a day with no renewal, and seven days after its grant
whatever its use. Each mint, from a code or a refresh, asks the identity provider for the person's state: a person disabled or unknown
there renews nothing, `invalid_grant`. A renewal fetches no client document, and the family keeps the client id, redirect, resource and
scope it was granted with.

A write through `genesysbrain_ingest` has its operation's key and its memory id drawn by the server of the call itself, never by the model:
of its person and its host, of the project and the Space, and of its arguments, each one left out taken as its default. So the same call
made again within 300 seconds of the first is the same write, and is answered with the first's job, `repeated` true: whether the first's
answer was lost or not, whichever replica takes the second, the server started again or the host's token renewed between them. The server
keeps nothing for that. Where the first is still under way, the two may each be answered with a job of its own, of the one memory. Ten
minutes after the first, the same call is another write; between the five minutes and the ten it is either, by where in the clock the first
fell. Any other argument makes another write at once, and so does another person or another host. A write whose job failed, or whose memory
has been deleted, is sent anew ten minutes on, since the same call may be given the first's job back until then. Where that job has ended,
the result's text says so, in a `nextStep` beside it: how the job ended, that the memory of one that succeeded may have been deleted since,
to look for it with `genesysbrain_search`, and to call again ten minutes after the first to write it anew. The result's
`structuredContent` is the job alone.

A write refused with `unavailable` or `deadline_exceeded` says in its next step what is known of it, in the tool's result, or, where the
request's deadline passed, in a JSON-RPC error, HTTP `503`:

- **It may have been made**, where it was sent to the core's queue and no answer said whether it was, nor gave its job's id. Call again with
  the same arguments, after the seconds the step says: within 300 seconds of the first call it is the same write. Past them, look for it
  first with `genesysbrain_search`: found, it need not be written again; not found, it may still be waiting to be indexed, where no search
  finds it, so look again later, or stop and tell your person before any other call. A failure of the core's own at its queue, `internal`,
  says the same, and to report it where it comes again.
- **This call wrote nothing**, where it reached no queue, or the core refused it there: it may be made again, after the seconds the step
  says, since a tool's result has no `Retry-After`. The step says nothing of a call before it that may have written.

Its writes are an agent's, said, unless the call says otherwise, and carry its person's mandate; it serves no turn of the chat. It counts no
write before the masker does: a memory past the masker's bound, its body within the edge's 256 KiB, reaches it and is refused,
`content_too_long` in the tool's result, without its length and the bound ([Limits](limits.md#writes)); a larger body the edge refuses
itself, HTTP `413`, a JSON-RPC error whose data names `body_too_large`.

**The edge's limits come first.** Before it reads the path, the credential or the tool of a request, the edge counts it against the address
it came from, 120 a minute with a burst of 30, and against all addresses together, 6,000 a minute with a burst of 600. Past either, whatever
was asked, the answer is HTTP `429` with `Retry-After`, a JSON-RPC error whose data names `rate_limited`, never a tool's result. The address
is the one the connection comes from: behind the installation's front, that is the front's, one for every host and every client of the edge,
which so share those 120 a minute (the installation's guide, [section 7](../../deploy/README.md#7-what-the-processes-ask-of-the-deployment),
"The client's address"). A host of `2026-07-28` connects in two requests, `server/discover` and `tools` `list`, or in the list alone; an
older one in three, its `initialize`, a notification and the list, or four where it tries a `GET`. An address holds 64 connections at once,
one more is closed: behind the front, those too are everyone's.

Then the host's own. A host's calls that name a project are held to the limit of that host's app in the project, where an administrator sets
one. Its calls that name no project are held to the strictest such limit among the projects its person owns, never one they were only added
to; where the person owns none, or none of them sets a limit, only the edge's own limits apply. Every call of a host that the core admits
takes a token from a bucket: its app's, at the rate an administrator set, or else the host's own for its person, 120 a minute with a burst
of 30; one that asks for an answer, or a reasoned one, takes one besides from a second bucket, 12 a minute with a burst of 10. Past either,
a tool's call is answered HTTP `200`, its result `isError` and its text naming `rate_limited` and the seconds to wait; every other method
and a notification, `initialize`, `ping` and `server/discover` among them, HTTP `429`, with `Retry-After` and a JSON-RPC error.

A tool's call that the server could read answers every refusal its work meets before the request's deadline so, in its result -- the edge's
of its arguments, the masker's, the core's --, but the core's refusal of the credential, the `401` above. An unknown tool, a version or a
header refused, the request's deadline, answered by the refusal its work names for it or HTTP `503`, and a failure of the edge's own, HTTP
`500`, are JSON-RPC errors.

## The tools

| Tool | Local | Hosted | What it does | Its operation, local; hosted |
|---|---|---|---|---|
| `genesysbrain_search` | yes | yes | The passages nearest a question in the Spaces named, and an answer where it asks one. | `search`; `edgeSearch` |
| `genesysbrain_spaces` | yes | yes | The Spaces the caller may read, and which names' families each releases to an answer's model. | `listSpaces`; `edgeListSpaces` |
| `genesysbrain_ingest` | yes | yes | A memory written into a Space, or records of a declared type (local alone); answers its job. | `ingestMemory`; `edgeIngestMemory` |
| `genesysbrain_get_job` | yes | yes | An ingest job's state; with `fields` `state,outcome,laterStages`, how far its version's brief and records have come. | `getJob`; `edgeGetJob` |
| `genesysbrain_types` | yes | | The project's catalog, a page of its types' versions. | `listTypes` |
| `genesysbrain_records` | yes | | The units of a type that pass its filters, a page at a time, each with what holds of it by its sources. | `toolRecords` |
| `genesysbrain_unit_history` | yes | | The statements of one unit, the latest first. | `toolUnitHistory` |
| `genesysbrain_entity` | yes | | Where the memory holds one identity, or one of its class. | `toolEntity` |
| `genesysbrain_read` | yes | | A page of a document whole, in its order. | `toolRead` |
| `genesysbrain_record_search` | yes | | The records of any type nearest a question by meaning, the best 12. | `toolRecordSearch` |
| `genesysbrain_private` | yes | | A computation on the values the memory holds masked. | `toolPrivate` |
| `genesysbrain_changes` | yes | | The feed: what changed in the Spaces followed since the last call's cursor. | `readChanges` |

A reply masks what its masker found, as [Start here](start-here.md#5-a-search-and-its-answer) says of every reply, with the clear asked
by the call's `consent`.

**A tool's output schema** (`outputSchema`), which a host may hold the tool's structured content to, lists the members, the values and the
forms its server's release answers, and takes any other: it asks for the members every answer has, their types and the form of their ids,
days and tags. So a host that read the schema of one release takes the answers of a later one, and whatever chooses on a value -- the agent,
a program of the host's -- gives that choice a default ([What a later release may answer](sdks.md#what-a-later-release-may-answer)). The
local server of 1.0.0 may refuse such an answer itself, `response_invalid`, in the tool's result, since its schemas are closed in most
places to what they do not list, and so may a host that holds the answer to them: bring the `gb` a host runs to 1.0.1 or later before its
installation goes to 1.1.0 or later. `server/discover`, and to an older host the answer to its `initialize`, name each server's release: the
local one's is its `gb`'s, the hosted one's the installation's.

## What a key lets them do

A local server's tools do what its key may: the key's operations, its two cones of Spaces and its levels of the clear ([Projects, Spaces and
keys](spaces-and-keys.md)). Its list holds the tools that key may call, and no other:

| The key's operations | The tools the server lists |
|---|---|
| `ingest`, without `search` | `genesysbrain_ingest`, `genesysbrain_get_job`, `genesysbrain_spaces` |
| `search`, without `ingest` | every tool but `genesysbrain_ingest` and `genesysbrain_get_job` |
| Both; or no key, and a person's session | the twelve |
| Neither: `chat` and `history` add no tool | `genesysbrain_spaces` |

With a key, the server asks the core at each list what that key may call, a request of the key's own rate, and never at a tool's call, which
the core decides by itself: a tool called without its right is refused in its result, `403 operation_not_permitted`, or `not_a_member` by
`genesysbrain_types`. The list is its caller's: a host of `2026-07-28` may keep it five minutes, for that caller alone (`ttlMs`,
`cacheScope`), and an older host is told no time, nor that the credential changed: it keeps the list it has until it asks again, as when it
connects anew. Where what the key may call is not known within two seconds -- a keychain that fails or does not answer, a key file that does
not read, a key the core refuses, a core busy or not at its address --, the list holds the twelve, and may be asked again at once: a
connection does not fail for it. Where no key is found, the list holds the twelve and the core is not asked, since a person may call them
all; one not signed in yet is told so by the first call. The hosted server lists its four tools to every host, since its person may call
each of them, in one project or another.

A list so opens the system's keychain only where the working folder's manifest names an app and neither a variable nor a file gives the key,
and for that app's key alone. Where the keychain is locked, its tool may ask for the password as the host starts: it is given those two
seconds, or until the host ends the server, and is then ended, the twelve listed. Unlock the keychain before the host starts, or give the
key in a file.

- **`ingest`**: `genesysbrain_ingest`, in the key's write cone alone, and `genesysbrain_get_job` of the jobs its lineage wrote: its own,
  those of the keys it replaced, and, while it still holds after its rotation, its heir's. It reads neither the catalog nor the list of its
  Spaces: its agent is told the Space, where the manifest names none, and, for a typed write, the type's id, its version and its fields.
- **`search`**: `genesysbrain_search`, the agent's tools and `genesysbrain_changes`, in both cones -- its app's own rows in its write cone,
  and what others published in its read cone --; `genesysbrain_spaces`, the Spaces the key may search, none for a key without `search`;
  and `genesysbrain_types`, the project's whole catalog.
- What it reads of others in its read cone stays masked unless its issuer gave that cone the clear (`--read-clear on_request`).

A call naming a Space the key may not read is refused, naming its place among the call's Spaces, never the Space. On the hosted server a
person reads their own rows and what is published in the Spaces they may read -- every Space of the project for its owner and its
administrators, the Spaces they belong to for anyone else --, never another's rows that are not published.
