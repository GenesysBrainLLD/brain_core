# The MCP

This page covers the two MCP servers through which an agent's host uses GenesysBrain: the local one, which the CLI runs, and the hosted
one, at the masker's edge; how a host connects to each; the tools each gives; and what the credential behind them lets those tools do. The
tools are the API's operations, each described as its operation is ([The CLI](cli.md), [What an operation promises](promises.md)).

## The protocol

Both servers speak the protocol's stateless revision, `2026-07-28`, and no other: there is no `initialize`, and every request carries in
its `_meta` the protocol's version, `io.modelcontextprotocol/protocolVersion`, and the client's capabilities,
`io.modelcontextprotocol/clientCapabilities`. `server/discover` describes the server, and the two methods of `tools`, `list` and `call`,
give each tool with the arguments it takes and call one. A request without them is refused with the error -32602, its message and its
`data.supported` naming `2026-07-28`, beside its next step. A request of another revision is refused with the error -32022: on the
local server an `initialize`, whatever it names, and a `_meta` naming another version; on the hosted one an `MCP-Protocol-Version`
header naming another version, and an `initialize` under a header of `2026-07-28` ([The hosted server](#the-hosted-server)). Its message
names `2026-07-28` and its `data.supported` lists it; its `data.requested` says back the version the request named -- the
`initialize`'s `protocolVersion`, the `_meta`'s, the header's -- where that is a text of the protocol's form, `YYYY-MM-DD`, and is `""`
otherwise.

## The local server

`gb mcp serve` is the local server, on its standard input and output: it writes nothing but MCP on its standard output, its logs on its
standard error. It runs in a working folder, whose manifest (`gb init`) gives each input a call names none of, as [The
CLI](cli.md#the-working-folders-manifest) says, and calls, at each call, with the credential the CLI would, as [The
CLI](cli.md#which-credential-a-command-calls-with) says: where it finds no key, the session of the person who signed in, with their whole
reach. Check the caller with `gb auth status` in the host's environment before a host's agent is given the tools. It seals for the masker
each call of a sealed operation -- an ingest, a search, a tool --, as the CLI does; the job's state, the Spaces, the catalog and the feed
are signed calls. It reads one message a line from its standard input, with no bound on a line's length: a host that never ends a line
grows the server's memory until the host ends it.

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

A host of a few lines of Node, which starts the server and sends it three requests of the stateless revision, one a line, with the key
of [The two SDKs](sdks.md):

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
request by its id. At its input's end it cancels what is in flight and stops: a host keeps that input open until it holds an answer to
each request, as this one does, which closes it then -- or after two minutes, naming the ids left unanswered, exit 1. A method's slash is
written `\/` here, as JavaScript allows. A write through `genesysbrain_ingest` has its operation's key and its memory id minted by the
server, never the model, and kept in that process's memory 300 seconds from their minting for the same arguments, each one left out
taken as its default: the same call asked again of that process within them, its answer lost, is the same write; other arguments, past
them, or after the server's restart, another. It counts an untyped memory's text -- no `type`, no `records` -- before sealing it, as the
SDKs do: one past 20,000 UTF-16 code units that copies no tag is refused before it leaves, naming its length and the bound; one that copies
a tag, and a typed write, the masker counts once it has made them, naming neither ([Limits](limits.md#writes)).

## A host's MCP client

A host connects to `gb mcp serve` only if its MCP client speaks `2026-07-28`. Its client may be code of its own, as the host above is,
or one of the official SDKs. Of those, the second line speaks it. These versions were tried with the local server:

- **TypeScript**, `@modelcontextprotocol/client` 2.0.0 and 2.6.0. They connect only when the host asks for the new revision, with the
  option `versionNegotiation`: `auto`, or a pin of `2026-07-28` (tried on 2.6.0). Left at its default, the client sends `initialize`.

  ```ts
  import { Client } from '@modelcontextprotocol/client';
  import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
  const client = new Client({ name: '<host>', version: '<version>' }, { versionNegotiation: { mode: 'auto' } }); // or { mode: { pin: '2026-07-28' } }
  await client.connect(new StdioClientTransport({ command: 'gb', args: ['mcp', 'serve'], cwd: '<the working folder>',
      env: { GB_CREDENTIALS: '<the key\'s file>', PATH: '<the folders of gb and node>:/usr/bin:/bin' } }));
  ```

  With this transport, `auto` and the pin start the server twice for each connection: first for a probe of the revision, which the
  client closes once answered, then for the session.
- **Python**, `mcp` 2.0.0 and 2.4.0, at their default. In 2.4.0, `async with Client(StdioServerParameters(command="gb",
  args=["mcp", "serve"], cwd=..., env={...}))`; in 2.0.0, `Client(stdio_client(StdioServerParameters(...)))`.

These clients do not connect: TypeScript's first line, `@modelcontextprotocol/sdk` (tried at 1.32.3); Python's `mcp` 1.x (tried at
1.30.0); TypeScript's second line left at its default. Each sends `initialize`, and the server answers -32022, its `data.supported`
naming `2026-07-28` beside its `data.requested` ([The protocol](#the-protocol)). The client stops there.

So a host that reports the error -32022 on connecting does not speak `2026-07-28`: where the request refused was `initialize`, whose
error's message says that the server speaks `2026-07-28` alone, which has no `initialize`, and needs a client of that revision, it speaks
the old revision; on another request, the revision its `_meta` named, which `data.requested` says back where it has the protocol's form,
is not one `data.supported` lists. Its MCP client has to speak `2026-07-28`: one of the second line, set to the new revision where it has
the option, or code of the host's own.

## The hosted server

The hosted server is at the masker's edge, `https://<the edge's host>/mcp`, over streamable HTTP. The host's client is an app of the
project of the kind `mcp_client`, its client id the address of the host's client document, which the core fetches from an address on the
public internet alone: an administrator registers it, `gb --admin apps create <name> --kind mcp_client --mcp-client-id <the document's
address>`, and its replies stay masked until the administrator approves it for the clear, `gb --admin apps update <appId> --if-match
<revision> --approval approved`, the revision the app last answered. A host signs its person in by OAuth 2.1, with PKCE (S256) and the
resource indicator, at the core's authorization server, and calls with the edge credential it is given (`gbe_`, of the audience
`edge-mcp`; the one `gb auth edge-token` mints is the REST edge's). Each request is a `POST` of `application/json` with that credential
as its bearer; the header `MCP-Protocol-Version: 2026-07-28`, as its `_meta` says; `MCP-Method`, its method; on a tool's call
`MCP-Name`, the tool; no end user's header; no `Origin`, since the edge refuses, `403`, any request to `/mcp` that carries one, on every
method, and no setting allows one; and in a tool's arguments the project and the Space it asks for. A request with no
`MCP-Protocol-Version`, an `initialize` sent without it among them, or whose `_meta` names a version other than its header's, is refused,
HTTP `400`, with the error -32020, its message and its `data.supported` naming `2026-07-28`; one whose header names another version,
with the -32022 of [The protocol](#the-protocol), HTTP `400` too. The installation's front passes the edge's TLS through
([`deploy/README.md`](../../deploy/README.md)).
A local installation on a Mac has none of it ([A local installation on a Mac](install-mac.md), "What it does not do that a server
does").

A host finds the authorization server from the edge's `401`, which carries `WWW-Authenticate: Bearer
resource_metadata="https://<the edge's host>/.well-known/oauth-protected-resource/mcp"`, with `error="invalid_token"` where the core
refused the credential. That document names the core as the issuer, whose metadata is at
`<the core's origin>/.well-known/oauth-authorization-server`. The host is a public client: the token endpoint refuses a request with an
`Authorization` header, `401 invalid_client`. The client id is the https address of the host's client document: printable ASCII, 2,048
characters at most, written as a URL parser writes it, with a path and no user, query or fragment. The core fetches the document at
every authorization, following no redirect, reading 5,000 bytes and spending 5 seconds at the most, and takes only a `200` answer of
`application/json`; where any address the name resolves to is not on the public internet, the fetch is refused. The document is a JSON
object: its `client_id` matches the client id byte for byte; its `client_name` has 1 to 200 characters and no control character; it
lists 1 to 20 `redirect_uris`, each 2,048 characters at most; it has no `client_secret`; and its `token_endpoint_auth_method`, where
present, is `none`. A request's redirect matches one of those addresses exactly, a loopback one at any port, and is either https
on the client id's own origin, or http on `127.0.0.1`, `[::1]` or `localhost`, of which the consent page warns. An https redirect on
another origin is refused. The scope is `genesysbrain`, or none. The person has 10 minutes from the authorization request to the
consent, and a code lasts 60 seconds. A request refused before the person signs in is answered in the browser, never redirected to the
host.

A host's sign-in is a refresh family. Its access token, a `gbe_` of the audience `edge-mcp`, lasts 15 minutes and never past the family's
end; its refresh token, `gbr_`, is replaced at every use, and one presented a second time closes its family -- a retry after a lost answer
among them --, so that the host's person signs in again. A family ends after a day with no renewal, and seven days after its grant
whatever its use. Each mint, from a code or a refresh, asks the identity provider for the person's state: a person disabled or unknown
there renews nothing, `invalid_grant`. A renewal fetches no client document, and the family keeps the client id, redirect, resource and
scope it was granted with.

The hosted server keeps nothing between its replicas: it mints each write's key and memory id anew at every call, so a host that calls
`genesysbrain_ingest` again after a lost answer writes the memory twice ([Limits](limits.md)). Its writes are an agent's, said, unless the
call says otherwise, and carry its person's mandate; it serves no turn of the chat. It counts no write before the masker does: a memory past
the masker's bound, its body within the edge's 256 KiB, reaches it and is refused, `content_too_long` in the tool's result, without its
length and the bound ([Limits](limits.md#writes)); a larger body the edge refuses itself, HTTP `413`, a JSON-RPC error whose data names
`body_too_large`.
A host's calls that name a project are held to the limit of that host's app in the project, where an administrator sets one. Its calls
that name no project are held to the strictest such limit among the projects its person owns, never one they were only added to; where
the person owns none, or none of them sets a limit, only the edge's own limits apply.
Every call of a host that the core answers takes a token from a bucket: its app's, at the rate an administrator set, or else the host's
own for its person, 120 a minute with a burst of 30. Past it, a tool's call is answered HTTP `200`, its result `isError` and its text
naming `rate_limited`; `server/discover`, the `list` of `tools` and a notification answer HTTP `429`, with `Retry-After` and a JSON-RPC
error. A tool's call whose headers and `_meta` hold answers every refusal its work meets before the request's deadline so, in its
result -- the edge's of its arguments, the masker's, the core's --, but the core's refusal of the credential, the `401` above. An unknown
tool, a `_meta` missing or naming another revision, an `Mcp-Method` or `Mcp-Name` other than the request's, the request's deadline,
answered by the refusal its work names for it or HTTP `503`, and a failure of the edge's own, HTTP `500`, are JSON-RPC errors.

## The tools

| Tool | Local | Hosted | What it does | Its operation, local; hosted |
|---|---|---|---|---|
| `genesysbrain_search` | yes | yes | The passages nearest a question in the Spaces named, and an answer where it asks one. | `search`; `edgeSearch` |
| `genesysbrain_spaces` | yes | yes | The Spaces the caller may read, and which names' families each releases to an answer's model. | `listSpaces`; `edgeListSpaces` |
| `genesysbrain_ingest` | yes | yes | A memory written into a Space, or records of a declared type (local alone); answers its job. | `ingestMemory`; `edgeIngestMemory` |
| `genesysbrain_get_job` | yes | yes | An ingest job's state. | `getJob`; `edgeGetJob` |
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
days and tags. So a host that read the schema of one release takes the answers of a later one, and whatever chooses on a value -- the
agent, a program of the host's -- gives that choice a default ([What a later release may
answer](sdks.md#what-a-later-release-may-answer)). The local server of 1.0.0 may refuse such an answer itself, `response_invalid`, in the
tool's result, since its schemas are closed in most places to what they do not list, and so may a host that holds the answer to them:
bring the `gb` a host runs to 1.0.1 or later before its installation goes to 1.1.0 or later. `server/discover` names each server's
release: the local one's is its `gb`'s, the hosted one's the installation's.

## What a key lets them do

A local server's tools do what its key may: the key's operations, its two cones of Spaces and its levels of the clear ([Projects, Spaces
and keys](spaces-and-keys.md)).
- **`ingest`**: `genesysbrain_ingest`, in the key's write cone alone, and `genesysbrain_get_job` of the jobs its lineage wrote: its own,
  those of the keys it replaced, and, while it still holds after its rotation, its heir's.
- **`search`**: `genesysbrain_search`, the agent's tools and `genesysbrain_changes`, in both cones -- its app's own rows in its write cone,
  and what others published in its read cone --; `genesysbrain_spaces`, the Spaces the key may search, none for a key without `search`;
  and `genesysbrain_types`, the project's whole catalog.
- What it reads of others in its read cone stays masked unless its issuer gave that cone the clear (`--read-clear on_request`).

A call naming a Space the key may not read is refused, naming its place among the call's Spaces, never the Space. On the hosted server a
person reads their own rows and what is published in the Spaces they may read -- every Space of the project for its owner and its
administrators, the Spaces they belong to for anyone else --, never another's rows that are not published.
