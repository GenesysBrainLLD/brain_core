# The GenesysBrain guide

This guide says what GenesysBrain is and how it works, and how it is installed and used from its CLI, its two SDKs and its MCP
servers, for the people and the agents who use it. Each page covers one topic and opens with what it covers, so that a reader takes only
the page it needs. A server's installation is [`deploy/README.md`](../../deploy/README.md); whoever reads or changes the code reads
[the architecture](../architecture/README.md). The product's site is [www.genesysbrain.com](https://www.genesysbrain.com).

## What it is and how it works

| Page | What it covers |
|---|---|
| [What it is and how it works](how-it-works.md) | The two services, the core and the masker; the ingest and its three stages, with what each builds; the search and its answers; the chat; the agents; the surfaces. Read it first; [Start here](start-here.md) is the first answer, from an empty machine. |
| [The memory](memory.md) | What the memory holds, how a document and a remembered fact enter it, the versions of a memory, and how one memory replaces another. |
| [Projects, Spaces and keys](spaces-and-keys.md) | Projects, Spaces, members and administrators, apps, keys and end users: who reads what, and where each writes. |
| [What holds now](what-holds-now.md) | A record's unit, the sources of its values, and the rule that decides which value holds for a reader on a day. |
| [Agents working together](agents-together.md) | Two agents handing a ticket to each other, step by step; the types agents share, the typed writes, the feed of changes, and what an agent's text does to what the chat's model remembers. |
| [The chat](chat.md) | A conversation and its turns, what the model remembers and for whom, forgetting, and reading a thread again. |
| [Masking and the clear](masking.md) | What the masker hides and how, the categories a project may leave in clear, and who may see what in clear. |
| [Deletion](deletion.md) | The deletion of a document, a Space, a project, a conversation, a turn, an end user, and a person's erasure: what goes, and what a deletion cannot take back. |
| [Founding choices and the security model](security-model.md) | Why the masker is a service apart, how the clear is released, and how deletion is built, for whoever evaluates the product. |
| [Limits](limits.md) | What the product declares it does not do, or does only in part, that a user meets. |

## How it is used

| Page | What it covers |
|---|---|
| [Start here](start-here.md) | The fewest steps from an empty machine to a first answer: an installation, the CLI signed in, a project and a Space, a document written, searched, and asked about in a chat. |
| [A local installation on a Mac](install-mac.md) | The 90 days its certificates last; what a Mac needs; Node, Postgres with pgvector and pg_textsearch, the masker's two runtimes and their weights; the settings and the model provider's key; starting, stopping, renewing its certificates, upgrading and removing it; what it does not do that a server does. |
| [The CLI](cli.md) | `gb`: installing it, by one command or from a clone, its profiles, signing in and the administrator's session, the credential it calls with, the manifest, what it prints and how it fails, and each group of its commands. |
| [Calling the CLI from a program](cli-from-a-program.md) | For a program in a language with no SDK: what `gb` says of itself, what it prints and how a refusal reads, its exit statuses, a job's stream, where it finds the credential, what it never prints, and what a call costs. |
| [The two SDKs](sdks.md) | The TypeScript and Python SDKs: the package of each, which one command adds to a program; the client and its credential, each operation's call, what it takes, what it returns and how it fails, a reply in clear made readable, pages and documents, and what neither does. |
| [The MCP](mcp.md) | The local MCP server and the hosted one: the protocol they speak, how a host connects, the tools each gives, and what a key lets them do. |
| [Taking a project's data out](export.md) | `gb export`: whose data it takes and what it leaves out, the files it writes, an export stopped or a project changed meanwhile, and how long it takes. |
| [Releases, compatibility and upgrades](releases.md) | What a new release may change and what stays in every 1.x; how to upgrade and how to go back; how to learn of a fix and report a vulnerability. |
| [What an operation promises](promises.md) | The stability levels; the refusals, what `retryable` means and what to do with each; a 503 to be sent again; the bounds and the pages of a list; a request sent twice; what a restore changes for a client. |
| [Everyday tasks](tasks.md) | As the CLI's calls: a Space and its agents' keys, a type the agents share, the masking profile and the policy, a document written and deleted, a conversation read again and deleted, a person erased, a key rotated. |
