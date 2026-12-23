# The architecture

This page covers the pages for whoever reads or changes the code: what is where, how a request and its data move, the formats, and how the
code is built and checked. Whoever uses the product reads [the guide](../guide/start-here.md); whoever installs it on a server reads
[the deploy's guide](../../deploy/README.md).

| Page | What it covers |
| --- | --- |
| [The repository](repository.md) | `apps/`, `services/`, `packages/`, `tools/`, `deploy/` and `index/`: what each holds and what each may import |
| [A request's path](request-path.md) | From a client through the edge, the core and the masker to the model provider and back: where a credential and a key are checked, where the clear is given |
| [The data](data.md) | The schema, its SQL sources and how a change becomes a step; the ingest's stages; types, records and versions |
| [The formats](formats.md) | The formats the wire and the store use; each one's specification is in [`formats/`](formats/) |
| [What a release may change](releases.md) | What a patch, a minor and a major may hold, what a change brings with it, what becomes of what is stored, what the gate on the last release says and asks, and what is done before a release and to make one |
| [Building and checking](building-and-checking.md) | `./tools/ci` and its gates, the lessons, the shards, the generated files and how each is made again |

How to propose a change, and the rules the code keeps, are in [CONTRIBUTING.md](../../CONTRIBUTING.md); [AGENTS.md](../../AGENTS.md) says
the same for a coding agent, in short.
