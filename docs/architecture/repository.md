# The repository

This page covers the map of the repository: what `services/`, `packages/`, `apps/`, `tools/`, `deploy/` and `index/` hold, why the code
is split as it is, and what each module may import. `.dependency-cruiser.cjs` enforces the imports in gate 2 (`./tools/check-boundaries`),
and the laws of `tools/boundaries.test.ts` hold what its rules cannot see. A request's path through the processes, and the masker's inside,
are in [request-path.md](request-path.md); the schema, its roles and the stores in [data.md](data.md); the formats in
[formats.md](formats.md); the gates, the lessons and the CI in [building-and-checking.md](building-and-checking.md).

## The top of the tree

| Path | What it holds |
| --- | --- |
| `services/core/` | The core: every table, in the Postgres schema `core`; the API, the worker, and the schema's step that runs before each |
| `services/masker/` | The masker, with its edge and its two Python runtimes, the NER and the judge: no table, no role, no grant |
| `packages/` | Fourteen packages: the code the services, the clients and the tools share; the Python SDK, in `packages/anchor/python/` |
| `apps/cli/` | The CLI `gb`, which runs the local MCP server too |
| `tools/` | The gates, the generators, the tests' runner, the suites that run both services, the commands that run the product for development and proof, and the index's CLI |
| `deploy/` | The images, the Kubernetes base, an installation's example folder, the components an installation adds, and [the deploy's guide](../../deploy/README.md) |
| `index/` | The code index, generated from the syntax tree |
| `docs/` | [The guide](../guide/start-here.md), for whoever uses the product; these pages, for whoever changes the code; the logos, in `docs/assets/` |
| `.github/workflows/` | The CI's jobs (`ci.yml`); once a week, the issue that says what is behind (`pins.yml`); and, started by hand, the jobs that make a release's packages and sign where they were made (`release.yml`) |
| `.dependency-cruiser.cjs` | The import rules gate 2 runs |
| `package.json`, `package-lock.json` | The one manifest, and its lock |
| `tsconfig.json` | The compiler's options, which gate 12's type check reads |
| `.env.example` | The settings the core's processes, `./tools/up` and `./tools/models` read, each said once: copied to `.env`, which git ignores |
| `.gitignore`, `.dockerignore` | What git never tracks (gate 1); what no image reads: `.git`, `node_modules`, `build`, the documents, the index, the app, the deploy's files but two, every suite and every `testing/` folder |
| `AGENTS.md`, `CONTRIBUTING.md`, `README.md` | The repository for a coding agent; how to propose a change; the front page |
| `LICENSE.md`, `NOTICE`, `CONTRIBUTOR-AGREEMENT.md` | The license, the notices of third parties' material, and the agreement a contributor signs |

## How a module reaches another

No code is compiled to be run here: Node 24 runs each `.ts` file by stripping its types ([building-and-checking.md](building-and-checking.md)). A
module names another by the path the runtime opens: a relative specifier that ends in `.ts`, across folders and into a package alike.
`services/core/src/process/settings.ts`, for one, imports `../../../../packages/db/src/index.ts`. `tsconfig.json` allows the extension
(`allowImportingTsExtensions`) and keeps the code to the syntax type stripping can erase (`erasableSyntaxOnly`, `verbatimModuleSyntax`).

There is one `package.json`, at the root, with no `workspaces`. No package has a manifest of its own, and `tsconfig.json` declares no
`paths`: a package is a folder, named by its path. The npm package that a release holds of the TypeScript SDK is made of several, and its
manifest is written with it, outside the tree ([the packages](releases.md#the-checks)). Most packages have an entry, `src/index.ts`, and a
module may import any file of a package directly, so that it takes that file's imports and no more. The masker takes three modules of
`packages/surface` and not its entry, which reaches `zod` through `packages/surface/src/zod.ts`: the masker reaches no package. Two packages
are imported through their entry alone, by a rule each: `packages/kernel-authorization` (`kernel-authorization-single-entry`) and
`packages/auth-server` (`auth-server-single-entry`). `packages/identity-classes` has no entry.

`package.json` declares five dependencies, and four devDependencies for the tools and the suites:

| Package | Imported by | Held by |
| --- | --- | --- |
| `drizzle-orm` | `packages/db/src/`, and the core's `src/schema/` and `src/repositories/` | `orm-only-in-the-data-layer` |
| `postgres` | `packages/db/src/` | `no-raw-sql-outside-repositories`, which admits a service's `src/repositories/` too |
| `zod` | `packages/kernel-authorization`, `packages/surface` and the core | `zod-v4-only-behind-the-surface`, and the masker's rules: the masker reaches no package |
| `jose` | `packages/auth-server/src/jwks.ts` and `oidcVerifier.ts` | `oidc-only-behind-the-server-barrier` |
| `oidc-client-ts` | `apps/cli/src/auth/authClient.ts` | `oidc-only-behind-the-client-barrier` |
| `typescript`, `ts-morph`, `dependency-cruiser`, `@types/node` | modules of `tools/`, and suites | `not-to-dev-dep`, and both services' lists |

A law of `tools/boundaries.test.ts`, on the clauses of `core-reaches-only-what-it-lists`, holds `package.json`'s dependencies to exactly
these five: a sixth is red there until that list changes with it. No rule reads inside an installed package, because the cruise stops at
the `node_modules` path segment (`doNotFollow`). What a dependency imports in turn is outside every rule, so its line in `package.json` and
in that law is where it is accepted. In `package-lock.json`, `oidc-client-ts` alone brings a package of its own, `jwt-decode`; the
database driver, `postgres`, brings none.

The images follow the same split. The core's installs the dependencies alone (`npm ci --omit=dev`), beside `packages/` and
`services/core/` (`deploy/images/core/Dockerfile`). The masker's copies `package.json`, `packages/` and `services/masker/src/`, and
installs nothing (`deploy/images/masker/Dockerfile`). No image reads a suite or a `testing/` folder (`.dockerignore`), so a product module
that imported one would not load in its image.

## The two deployables

The product deploys as two services, the core and the masker, and most rules below exist for the split. The masker holds what the core
must never hold: its private keys, the workspaces' roots, the epoch keys, `K_wrap`, and the names its secrets are configured by. The core
keeps the rows, and carries what the masker seals without opening it. So neither imports the other, directly or through any module
between. What one needs of the other goes over the internal channel that `packages/masker-wire` declares, and what both read the same way
is a package.

| | The core, `services/core/` | The masker, `services/masker/` |
| --- | --- | --- |
| Processes | the API and the worker, two Deployments of one image, with the schema's step before each | one, with its NER and its judge beside it |
| Tables | every table, in the schema `core`, through two roles ([data.md](data.md)) | none: no table, no role, no grant, no database client |
| Outside the repository | Node's modules that `PRODUCT_BUILTINS.core` lists, and the five dependencies | Node's modules that `PRODUCT_BUILTINS.masker` lists, and no package |
| What it reaches of the other | nothing, its suites and its types included (`core-reaches-no-masker`) | nothing, a package between included (`masker-reaches-no-core`) |

In `.dependency-cruiser.cjs`, `SCHEMA_OWNERS` is `['core']` and `SCHEMA_LESS_SERVICES` is `['masker']`. The masker owns no table, so it
needs no Postgres role and no grant: its boundary in the database is the absence of one, which no import can route around. Gate 2 holds
it with four rules, before any code runs: `schema-owner-core`, `masker-owns-no-schema`, `masker-reaches-no-database` and
`masker-reaches-no-database-package` ([The two services](#the-two-services)). The index holds it by two invariants: `one-schema-owner`
refuses a table that a service other than the core declares, and `masker-owns-no-table` a module of the masker that touches a table. Gate 7
(`./tools/check-grants`) reads `services/core/db/grants.sql` against the index, and refuses a role for a service that declares no table.

This page states which deployable owns the schema. A change that gives the masker a table changes `SCHEMA_OWNERS`,
`SCHEMA_LESS_SERVICES`, those rules and this page together, never a diff alone. The masker's exceptions to `masker-reaches-no-package`
are stated here too: it has none.

### The core

The core has three entry points, each run from the repository's root:

```sh
./tools/node services/core/src/process/apiMain.ts      # the API: its public listener, and its internal one on mTLS
./tools/node services/core/src/process/workerMain.ts   # the worker: the ingest's stages, the identity steps, deletions, erasures, upkeep
./tools/node services/core/src/process/schemaMain.ts   # the schema's step: the schema made, kept or evolved
```

Each reads its settings from the environment and the repository's `.env`, or from the file its one argument names (`ownProcess`,
`services/core/src/process/own.ts`). Each refuses a zone other than UTC (`services/core/src/process/settings.ts`).
`deploy/kubernetes/core.yaml` runs the first two as the Deployments `core-api` and `core-worker`, of one image, and
`deploy/kubernetes/schema-step.yaml` runs the schema's step before each, in its pod's start. The worker is a second entry point on the
same schema, never a second owner. `./tools/up` turns both processes on for development, with the masker.

| Folder of `services/core/src/` | What it holds |
| --- | --- |
| `schema/` | the table definitions, read through one entry point, `index.ts` ([data.md](data.md)) |
| `repositories/` | every statement of the core: the ORM and the driver are imported here and in `schema/` alone |
| `http/` | the binding: Node's server and what every route shares (`server.ts`), each route's handler, the authentication exchange, and the composition that puts the routes behind the two listeners (`application.ts`) |
| `session/` | the session layer: the mint (`mint.ts`), the read interface a request is handed (`sessions.ts`), the operations on a subject's sessions (`subjectSessions.ts`) |
| `bearer/` | a bearer secret: minted, shown once, kept as its hash |
| `keys/` | an API key as a request presents it, and the client's key a credential is bound to |
| `oauth/` | the authorization server of the MCP hosts: a client's metadata, the consent page, the token endpoint |
| `ingest/` | the Ingest contract and its admission, and the ingest by document's stages (`document/`) |
| `model/` | the port the worker's stages call a model through, their settings and their key |
| `embedding/` | the embedder of a document's texts and of a question |
| `search/` | the words a passage is searched by (`lexical.ts`), and the search's tools (`tools.ts`) |
| `answer/` | a search's answer: the direct answer, the agent and its tools, run by `serve.ts`; each completion is the masker's, and the core calls no chat model for an answer |
| `catalog/` | the catalogue of types' contract, and the base vocabulary every project's catalogue starts from |
| `masker/` | the core's end of the internal channel: the calls of `packages/masker-wire`, on mTLS |
| `worker/` | the ingest's worker, and the runners of the identity steps, the deletions, the upkeep and the erasures |
| `process/` | the three processes: their settings, compositions and mains, and what a process owns, its signals, its exit code and its stdout (`own.ts`) |
| `log/` | the core's events, and the closed sets of their fields |
| `operator/` | the operator's bar of a subject, run by `./tools/bar-subject` |
| `testing/` | the CPU clock the cost lessons read: the core's own, because its suites may not import the masker's |

`jsonText.ts`, at the top of the folder, writes one text of a JSON value, whatever the order of its keys. `services/core/db/` holds the
schema in SQL: `ddl.sql`, `grants.sql` and `type_contract_ok.sql`, which `./tools/emit-ddl` writes (`emitted`, `tools/ddl/emit.ts`); the
SQL functions written by hand, which the DDL copies in as they are (`FUNCTIONS`); the foreign keys and the triggers Drizzle cannot
declare, as JSON; and `additive-tables.json`, which gate 14 reads ([data.md](data.md)). `./tools/codemap q tables core` counts the
tables the core declares.

### The masker

The masker's process is `services/masker/src/server/main.ts`, which reads its settings from the environment. `compose.ts`, beside it,
composes everything but what a process alone owns. At its start the masker holds every key it has in service to a certificate that the
anchor's verifier accepts (`services/masker/src/custody/start.ts`). Its two runtimes are Python, each with its own `uv.lock`:
`services/masker/ner-runtime/` and `services/masker/judge-runtime/`. The masker calls them on a Unix socket or on the loopback, and their
images are `deploy/images/ner/` and `deploy/images/judge/`. Its folders, its pipeline and its calls are in
[request-path.md](request-path.md).

## The packages

A package holds what more than one of the services, the clients and the tools run, in one copy. Neither service may import the other, so
what both read the same way lives here: the tags' grammar, the log's writer, the sealed formats, the channel between them, the model's
client. A package is held to the rules of each service that imports it, through it. The masker's rules follow any module between, so a
package the masker imports reaches no database client, no npm package, no Node module off the masker's list and no module of the core. A
package the core imports that reached the masker would turn `core-reaches-no-masker` red. No package imports a service; for
`packages/gbtag`, which both services read, a rule of its own holds it (`gbtag-reaches-no-service`).

| Package | What it holds |
| --- | --- |
| `packages/anchor` | The certificate `gbkey/1` of the masker's keys, and the verifier a client runs before it trusts one; on `node:crypto` alone. `python/` holds its Python twin, the Python client (`genesysbrain_client/`) and the Python SDK (`genesysbrain/`), one project on one lock, of which the Python SDK's package is made |
| `packages/auth-server` | The identity port, `verify(token)`: the one module that knows which provider is behind the issuer. Its door is `src/index.ts`, because the factory behind it takes a clock and a key set's transport, which are the suites' alone |
| `packages/client` | What a client that seals holds and signs: the ES256 key, the envelope `gbenv/1`, the proofs, the reply opened; on WebCrypto alone |
| `packages/db` | The database client, the `postgres` driver under Drizzle, pooled, and the installer's one connection. No table: a repository hands it the tables it queries |
| `packages/gbtag` | The tag schema `gbtag/1` as both services read it: the grammar, the escape, the Unicode reading the escape depends on, a vocabulary's entries |
| `packages/identity-classes` | A project's identity classes as one function of their inputs, an administrator's operation on them, and long work run in paced steps; the masker runs it, and the core's suites through a double |
| `packages/kernel-authorization` | The authorization, one copy, as pure functions of facts read from the tables: a Space's write and read, a stored memory's read, what an API key may do, the names an extracted field may not carry |
| `packages/kernel-contract` | Contracts that decide nothing: the logger's (`src/logger.ts`). Its suites sit with the writer's, in `packages/line-writer/src/writer.test.ts`, because a suite imports `node:test`, which the package may not |
| `packages/line-writer` | The logger's writer, one JSON line an event, and what a process owns of its end, for both services; each brings its own table of events. It imports `node:crypto` and the contract alone |
| `packages/masker-wire` | The internal channel as both services read it: each call's path, what it carries and answers, its refusals; and `src/settingFiles.ts`, the one check both starts make of the files their settings name |
| `packages/model-client` | The client of a model provider's API, one copy for the core and the masker |
| `packages/sdk` | The TypeScript SDK: the client of the core's operations, from the table `./tools/emit-clients` writes (`src/generated.ts`), sealing with `packages/client`; and of an installation's account service (`src/account.ts`), from that service's own document, pinned as `account-api.v1.json` (`src/accountGenerated.ts`). `src/package.ts` is the entry of its npm package; `src/index.ts`, a clone's, gives besides the tables of the CLI and of the local MCP server (`src/generatedCommands.ts`) |
| `packages/seal` | The sealed formats as a server reads them: the envelope without its key, the proofs of a client's key, the reply `gbcrep/1` and the masker's rendering `gbreply/1`. It holds no one's key, opens nothing and logs nothing |
| `packages/surface` | The API's surface, declared once (`src/declaration.ts`), and what `./tools/emit-surface` writes of it (`emitted/`), which gate 16 holds |

`packages/client` runs on WebCrypto alone, so that it runs where Node's modules are absent, a browser among them. Its entry, and every
module the entry reaches, imports by relative path and names no `node:` module, no `Buffer` and no `process`. Its own suite walks those
imports to hold it (`packages/client/src/vectors.test.ts`); gate 2 does not. The anchor's verifier, on `node:crypto`, is re-exported from
`packages/client/src/anchor.ts`, outside the entry.

The Python code in `packages/anchor/python/` has one dependency, `cryptography`: its `uv.lock` pins the version that the gates and whoever
runs it from a clone have, and its `pyproject.toml` takes any from the oldest one tried on, for the program that adds its package. Gate 2
reads TypeScript and JavaScript alone, so no rule of it reads the Python code's imports.

## The CLI: `apps/cli/`

`apps/cli/bin/gb` is a shell script that runs `apps/cli/src/gb.ts`, the process, on the repository's Node (`tools/node`). Every command
of `gb` but its own is an operation the core serves, from the table `./tools/emit-clients` writes (`packages/sdk/src/generatedCommands.ts`), run
through the TypeScript SDK (`apps/cli/src/main.ts`). A command that needs more than its inputs, such as the sign-in and the credential's
store, a document's sealed ingest or a job's wait, has a handler in `apps/cli/src/commands/`. The local MCP server is
`apps/cli/src/mcp/server.ts`; what it shares with the hosted one, how a message, its id and its revision are read, and the protocol's
refusals, is in `packages/surface/src/mcp.ts` and `problems.ts`. What each command does for its user is [the guide's](../guide/cli.md).

Eight commands are the CLI's own: `gb init`, `gb profile add`, `gb mcp serve`, `gb --admin`, `gb shell`, `gb account`, `gb account status`
and `gb account use`. They are declared in
`packages/surface/src/declaration.ts` (`cli.localCommands`), each with the line it reads (`usage`) and what its user does next
(`nextStep`). Gate 16 (`checkCli`, `tools/surface/views.ts`) holds them to the closed set `LOCAL_COMMANDS` (`tools/surface/roles.ts`).
It refuses a local command that is also an operation's command, and one with no `usage` or no `nextStep`. It refuses `calls`, `use` or
`store` on any of them but `gb --admin`, which opens the administrator's session (`createSession`, use `admin`) and keeps it in memory
alone (`ADMIN_LOCAL`). It refuses, too, a command of the CLI's view that maps to no declared operation. So a new command is a new
operation of the surface, and another local command changes `LOCAL_COMMANDS` as well. `gb account <group> <name>` is one command there:
the operations below it are the account service's, made from the SDK's `ACCOUNT_OPERATIONS` (`apps/cli/src/commands/account.ts`), which
the surface does not declare.

The app has one door to the identity provider, `apps/cli/src/auth/authClient.ts`: the one module that imports `oidc-client-ts`, and it
imports none of the server's identity libraries ([Identity and sessions](#identity-and-sessions)).

## `tools/`

`tools/` ships with no service: no image of the core or of the masker carries a module of it. Its commands sit at its top, one
executable a command, each run from the repository's root:

| Kind | Commands |
| --- | --- |
| Gates | the thirteen `check-*` commands; `codemap drift` and `codemap verify`, for the index |
| Generators | `emit-ddl`, `emit-surface`, `emit-clients`, `codemap-generate` |
| Runs | `ci`, the whole check; `run-tests`, every suite of the four roots; `python-suites`, the Python ones |
| Before a release | `current`, what the tree is pinned to that is behind; `release-clients`, the last release's clients on this tree's server and this tree's on its; `release-packages`, the packages of the two SDKs and of the CLI; `release-bills`, the bills of materials; `server-check`, what the check of an upgrade on a server needs, made and taken away |
| Local work | `node`, the Node 24 every tool runs on; `db-up` and `db-down`, the pinned Postgres; `up`, the product turned on for development; `renew-certificates`, the certificates its folder holds made again; `sdk-pythons`, the Python SDK's environment on each Python its package runs on; `codemap`, the index |
| The product at full size | `models`, the model calls; `prove`, the final proof; `rehearse` and `rehearsal-left`, a rehearsal on an installation; `installation`, what an installation holds, written and read back across an upgrade |
| The operator | `bar-subject`, which bars a subject with the operator's database credentials |

The gates, the runner and the CI's jobs are in [building-and-checking.md](building-and-checking.md). The code beside the commands:

| Folders of `tools/` | What they hold |
| --- | --- |
| `additive/`, `agents/`, `boundaries/`, `bytes/`, `compare/`, `db/`, `ddl/`, `english/`, `grants/`, `indexer/`, `pointers/`, `surface/`, `types/` | each gate's code and its lessons; the generators of the DDL, the surface and the index, beside their gates; the database image `./tools/db-up` starts (`db/`) |
| `tests/` | the tests' runner and its guard, the shards and the tests' times |
| `sealed/`, `edge/`, `creation/`, `erasure/`, `identity/` | suites that run the core and the masker together, on the real tables, and their helpers |
| `clients/`, `client/` | the generator of the clients' tables, and the CLI, the SDKs and the MCP servers against the product; both clients' envelopes read by `jose` (`tools/client/joseInterop.test.ts`) |
| `custody/` | the masker's offline custody commands, and lessons across its keys and the core (`tools/custody/coreHoldsNoKey.test.ts`) |
| `census/` | reads of the whole tree: the writers of a person's rows, the killers of a delegation, the readers of columns |
| `work/` | the steps a computation takes, counted with Node's inspector, which the masker's suites may not reach |
| `pins/` | each thing the tree is pinned to, its places and its own project's releases: the lesson that holds the places to one version, `current`, and the weekly issue |
| `product/`, `final-proof/`, `model-calls/`, `rehearsal/`, `release/` | the code of `up` and `renew-certificates`, of `prove`, `models` and `rehearse`, and of `release-clients`, `release-packages`, `release-bills`, `installation` and `server-check` |
| `gold/`, `masking-benchmark/`, `identity-bench/`, `cldr/` | the masking's sets and measures, the models' weights, and the writer of the masker's CLDR tables |
| `copies/`, `watch/`, `deploy/`, `idp/`, `operator/` | the deployment's side: the copies and the watch; the manifests' lessons and `rehearsal-left`; the identity provider's configuration as code; the bar's lessons |

`tools/script.ts`, `tools/files.ts`, `tools/text.ts` and `tools/privateDatasets.ts` are shared by the tools: whether a module is the
script its process started with, the files the text gates read, the text handling those gates share, and which of the private datasets
`tools/privateDatasets.txt` lists a tree leaves out, with the history a lesson may read, which the gold set's runner and the lessons read
too. A suite here may import both services, because no rule reads a module of `tools/` that no module of the three roots imports ([How
the gate runs](#how-the-gate-runs)). The database's image, built from `tools/db/postgres.Dockerfile`, carries `tools/copies/` and
`tools/watch/`, which the copies' sidecar and the watch run.

## `deploy/`

`deploy/` holds what an installation runs; [the deploy's guide](../../deploy/README.md) is the whole install.

| Folder | What it holds |
| --- | --- |
| `deploy/kubernetes/` | the base: the namespace, the database, the pooler, the core's Deployments and the schema's step, the masker with its runtimes, the front, the network's policies and the pods' priorities |
| `deploy/images/` | the images of the core, the masker, the NER, the judge and the pooler; the pods' start script (`own.sh`) and the runtimes' probe (`runtime-health.py`) |
| `deploy/example/` | an installation's own folder, copied and filled: its settings, and the names of its secrets and images |
| `deploy/copies/`, `deploy/copies-to-folder/` | the database's copies, its log archived as it is written and a whole copy a day, to a store or to a folder the host mounts |
| `deploy/restore/`, `deploy/restore-from-folder/` | the restore of the database's data from those copies |
| `deploy/watch/`, `deploy/alerts/` | the watch, which reads every part's health on a schedule, and the alerts that mail each change it reports |
| `deploy/rehearsal/` | the counter a rehearsal runs at an installation's model addresses |
| `deploy/cluster/` | NVIDIA's device plugin, for a cluster that has none |

## The code index: `index/`

`index/` holds the code index. `./tools/codemap-generate` writes it from the syntax of every module under `services/`, `packages/`,
`apps/` and `tools/` (`SCAN_ROOTS`, `tools/indexer/config.ts`): one JSON Lines file a table, one row a line, in a stable order, the same
bytes for the same tree. Nothing in it is written by hand, and gate 4 refuses a committed copy that a fresh generation does not match.
`./tools/codemap` builds a SQLite database from the files, in memory, at each run (`tools/indexer/db.ts`, on `node:sqlite`). None is
committed, and `.gitignore` keeps one out, so that a change of the index reads as lines of a diff. How the index is made again, what gates 4
and 5+6 compare, and how `table_access`, `route` and `worker` are read, are in [building-and-checking.md](building-and-checking.md).

`writeTable` (`tools/indexer/emit.ts`) writes a table's columns in the order `SCHEMA` declares, its rows deduplicated and sorted by their
whole tuple, and throws on a table or a column `SCHEMA` does not declare (`tools/indexer/emit.test.ts`). That no clock, no environment
and no absolute path reaches a row is held elsewhere: gate 4 generates the tree again and compares, and the invariant `no-absolute-paths`
refuses an absolute `module.path`, and reads no other column. `CODEMAP_REPO` and `CODEMAP_INDEX` point `./tools/codemap` and
`./tools/codemap-generate` at another tree and another index folder (`tools/indexer/cli.ts`, `tools/indexer/generate.ts`).

| Table | A row is |
| --- | --- |
| `module` | a file: its `service`, `layer` and `owner`, its `loc`, and whether it is a suite (`is_test`) |
| `symbol` | a declaration (a class, an interface, a type, an enum, a function, a const or a method), and whether it is exported |
| `edge` | an import between two modules of the repository: `import`, `import-type`, `re-export`, `import-dynamic` or `require` |
| `table_access` | a module's reach of a table: `define`, `read`, `write` or `unknown` |
| `route` | a route a listener serves |
| `worker` | a worker and its trigger; the file is written empty |
| `test_covers` | a suite and a module it imports, of the kind `lesson` or `spec` |
| `invariant` | an assertion, its `check_command`, and the `status` the generation observed |
| `usage` | a named query, its SQL, and a sample of its answer |

`./tools/codemap list` names the queries, and [AGENTS.md](../../AGENTS.md) shows the common ones. Where a column is easy to misread:

- `service`, `layer` and `owner` come from three path lists written by hand in `tools/indexer/config.ts`: `SERVICE_RULES`, `LAYER_RULES`
  and `OWNER_RULES`, the first match winning. A prefix that matches neither a module nor a folder fails the generation, which names the
  list and the prefix (`stalePrefixes`, `tools/indexer/generate.ts`). `tools/indexer/config.test.ts` holds every such list in
  `RULE_TABLES`. The invariant `every-module-has-a-service` refuses a module that no prefix of `SERVICE_RULES` takes.
- `owner` is a shared kernel's bucket where the module sits in one (`kernel-contract`, `kernel-authorization`, `core/schema`), else
  `service/layer`. It answers whether two people can write a path without colliding, not where the path ships; `./tools/codemap q owner`
  asks it.
- `loc` counts lines as `wc -l` counts them in a file that ends in a newline, a last line without one counted too. Comments and blank lines
  count like any other: it tells a 40-line module from a 600-line one, and measures no code. `symbol-line-is-inside-its-module` holds the
  convention.
- An `edge` is an import whose specifier is a literal relative path (`edgeRows`, `tools/indexer/modules.ts`). An `import()` or a `require`
  of no literal, a `require` made by `createRequire`, a package's name and a `#` subpath give no row. No installed package is a node:
  `every-edge-target-is-a-module` refuses one. A target with no `/` is a file at the root, `.dependency-cruiser.cjs`. A check that walks
  edges sees these imports and no others.
- `test_covers` says that a suite imports a module, which is no measure of coverage: a suite that imports an entry covers what is behind it.
  Its `kind` is `lesson` where the suite's text holds `@lesson`.
- `invariant.status` is what the generation observed by running the check, and `./tools/codemap verify` fails on any status but `pass`.

Six invariants hold this page's map: `one-schema-owner` and `masker-owns-no-table` (the schema's one owner);
`every-module-has-a-service`; `client-oidc-barrier-is-exercised` (an app module exists, and every app holds its door,
`src/auth/authClient.ts`); `no-discarded-kernel` and `kernel-authorization-single-copy` (the shared kernel).
`./tools/codemap check <name>` runs one.

## What each module may import: gate 2

### How the gate runs

`./tools/check-boundaries` runs dependency-cruiser's command line, with `.dependency-cruiser.cjs`, over `services`, `packages` and `apps`,
the roots a deployable lives in (`tools/boundaries/cruise.ts`). Its status is 0 or 1 (`statusOf`). dependency-cruiser exits with the
count of violations, which a process's status keeps modulo 256, so 256 violations would pass; a lesson of `tools/boundaries.test.ts`
holds the status.

- `tools/` is no root, but the cruise follows every import of the three roots. A module of `tools/` that a cruised module imports,
  directly or through another module of `tools/`, is cruised and held to every rule. The core's suites import several of them:
  `tools/indexer/config.ts` (from `services/core/src/ingest/tags.test.ts`), `tools/census/sqlWrites.ts` (from
  `services/core/src/repositories/coreMemoriesInSqlText.test.ts`), `tools/tests/testing/within.ts`.
- A module of `tools/` that no cruised module imports is outside every rule. `tools/masking-benchmark/` imports the masker's `testing/`
  modules, and the suites of `tools/sealed/` import both services.
- An import of types alone counts as one (`tsPreCompilationDeps`), and so does a call of `process.getBuiltinModule`
  (`detectProcessBuiltinModuleCalls`).
- An installed package is a node, never walked into. `doNotFollow` matches the `node_modules` path segment, never a substring of a module's
  name, so a module named after it is read as any other.
- A rule that refuses a target "through any module between" carries `reachable: true`: it refuses the target however far it sits, past a
  package or a module of `tools/` too. Every other rule sees a direct import alone.
- "Its suites included" means the rule's source is the whole service. "Product code" leaves out the suites and the `testing/` modules
  (`PRODUCT_CODE_NOT`).

Each table below gives a rule's name, which is how a violation names it, what it refuses, and why.

### The two services

| Rule | Refuses | Why |
| --- | --- | --- |
| `no-cross-service-internals` | a module of one service importing a module of another, directly | a direct import makes two deployables one |
| `core-reaches-no-masker` | the core reaching a module of the masker, through any module between, its suites and its types included | the masker's keys and its secret store stay out of the core's process |
| `masker-reaches-no-core` | the masker reaching a module of the core, through any module between | what the masker needs of the core arrives over the wire |
| `schema-owner-core` | a module outside the core importing `services/core/src/schema/` | a table reached from two services is a shared mutable, not a boundary |
| `masker-owns-no-schema` | a module of the masker importing any service's `src/schema/` | the masker owns no table, which is why it needs no role |
| `masker-reaches-no-database` | the masker reaching `drizzle-orm`, `pg` or `postgres`, installed or a bare specifier, through any module between, its suites included | the absent grant stops a query at run time; this stops it before any code runs |
| `masker-reaches-no-database-package` | the masker reaching a module of `packages/db`, likewise | the package wraps the driver, so a module of it is a query one step away |

A test that runs both services, the masker minting and the core storing, is neither service's suite: it lives in `tools/`, as
`tools/sealed/` does. A double that the core's suites need of the masker computes with a package instead:
`services/core/src/masker/testing/classesDouble.ts` runs `packages/identity-classes`, where a suite of `tools/` runs the masker's own calls
(`tools/identity/testing/classesMasker.ts`).

### Outside the repository

| Rule | Refuses | Why |
| --- | --- | --- |
| `core-reaches-only-what-it-lists` | the core's product code reaching, through any module between, anything outside the repository but Node's modules on its list and the packages `package.json` declares | a list refuses whatever it does not hold |
| `masker-reaches-only-what-it-lists` | the masker's product code reaching anything outside the repository but Node's modules on its list, likewise | the same |
| `masker-reaches-no-package` | the masker reaching any installed package, through any module between, its suites included | it needs none, and a package that wraps a database client passes a rule by name |
| `masker-imports-nothing-unresolved` | a specifier of the masker that resolves to nothing | a package not installed stays a bare specifier, which no path can tell from Node's own |
| `masker-loads-no-module-by-name` | the masker reaching `module`, `vm`, `worker_threads`, `sqlite`, `inspector`, `inspector/promises`, `repl`, `cluster` or `wasi`, through any module between, its suites included | each loads or runs code by a name the cruise cannot follow; `node:sqlite` is a database client of Node's own |
| `judgment-builtins-in-the-judgment-alone` | a module of `services/` or `packages/` importing `child_process` or `stream`, but `packages/masker-wire/src/settingFiles.ts`, a suite or a `testing/` module | both services reach those two through that file alone, which starts one process |
| `zod-v4-only-behind-the-surface` | zod's v4 form, `zod/v4` or the bare `zod`, imported by any module but `packages/surface/src/units.ts`, a type of it and a suite included | v4 counts a text's length in code points, `units.ts` and v3 in UTF-16 units, as the guide tells the bounds: one written with v4 would be another |

| Service | Node's modules its product code may reach, by either name, with or without `node:` (`PRODUCT_BUILTINS`) |
| --- | --- |
| The core | `buffer`, `crypto`, `dns`, `fs`, `http`, `https`, `net`, `path`, `tls` |
| The masker | `buffer`, `crypto`, `fs`, `fs/promises`, `http`, `https`, `tls`, `url` |

Both lists add `child_process` and `stream` (`JUDGMENT_BUILTINS`), which `packages/masker-wire/src/settingFiles.ts` alone imports. The
first runs the system's `ls`, which lists a secret file's ACL on macOS; the second carries the handshake a start makes with itself. The
core's `dns` serves its OAuth fetch of a client's metadata, each address checked (`services/core/src/oauth/clientMetadata.ts`).

The lists exist because a rule by name passes whatever it does not name. `node:test`'s `run` loads a file into the process or starts a
child, `node:sqlite`'s `loadExtension` loads native code, and a `data:` URL is code too. The lists hold the product code alone, because
every suite imports `node:test`; several of the core's suites reach `node:module` or `node:child_process`. The masker's suites are held to
`masker-loads-no-module-by-name` all the same, so the lessons that count a computation's steps with Node's inspector live in `tools/work/`.

### The data layer

| Rule | Refuses | Why |
| --- | --- | --- |
| `orm-only-in-the-data-layer` | `drizzle-orm` imported anywhere but a service's `src/schema/` or `src/repositories/`, or `packages/db/src/` | a handler that reaches for the ORM writes a query no repository holds, for which no index is declared |
| `no-raw-sql-outside-repositories` | `pg` or `postgres` imported anywhere but a service's `src/repositories/` or `packages/db/src/` | a raw query bypasses the schema and the indexes declared for the repositories' queries |
| `no-circular` | a cycle of imports, in a service's `src/schema/` too | the two ends of a cycle cannot be deployed or reasoned about apart |
| `no-orphan-schema` | a module of a service's `src/schema/` that imports nothing and that nothing imports | the DDL is emitted from the schema's entry point, so a table nothing imports is created by nothing |

Two table files whose tables hold a key to each other would import each other. A foreign key that would close such a cycle is written as
a deferred key in `services/core/db/deferred-foreign-keys.json`, which no import needs. `no-orphan-schema` sees a schema module that
imports nothing; a module that imports something and that the entry point leaves out is gate 15's, which refuses a table the index
declares and the DDL does not create ([data.md](data.md)).

### Identity and sessions

| Rule | Refuses | Why |
| --- | --- | --- |
| `oidc-only-behind-the-server-barrier` | `openid-client`, `jose`, `@zitadel/.+`, `@keycloak/.+` or `keycloak-.+` in any module but `packages/auth-server/src/oidcVerifier.ts` and `jwks.ts`, an app's included | one module knows which provider is behind the issuer, so that a change of provider stays a change of configuration |
| `auth-server-single-entry` | a module outside `packages/auth-server/` importing a module of its `src/` but `index.ts` | the factory behind the entry takes a clock and a key set's transport: a clock handed in makes every token valid for ever, and a transport handed in moves the root of trust |
| `oidc-only-behind-the-client-barrier` | `oidc-client-ts` in any module but an app's `src/auth/authClient.ts` | the client has the barrier the server has |
| `session-mint-only-in-the-exchange` | `services/core/src/session/mint.ts` imported by any module but `services/core/src/http/authenticationExchange.ts` and the suites | a request is handed the read interface alone; a module that took the mint could mint a session, and call the provider, at every request |
| `session-reader-without-the-identity-port` | `services/core/src/session/sessions.ts` importing `packages/auth-server` | the read interface takes no provider token and verifies none |
| `account-operations-off-the-request-path` | a module of `services/core/src/http/`, a suite aside, reaching `services/core/src/session/subjectSessions.ts` through any module between | a logout everywhere, a barrier to the next mint and a readmission are the account's: a route that reached them could end every session of a subject |
| `no-bcrypt` | any package whose name starts with `bcrypt`, scoped or not, everywhere | a bearer is 256 bits of a CSPRNG, kept as its SHA-256 (`services/core/src/bearer/bearerSecret.ts`): with no dictionary to search, a slow hash costs every request and buys nothing |

- Each library sits in the one rule whose barrier can exempt it. A library in two rules, with its exemption in one, would refuse the
  barrier's own file. Laws of `tools/boundaries.test.ts` hold that no library is named by two identity rules, that each is refused
  everywhere but behind its own barrier, and that the client's barrier exempts one path an app.
- An app's door is refused the server's libraries like any module, `jose` among them. `jose` is installed, so an import of it resolves
  anywhere, and the server's rule exempts no app. A law holds the door refused every library that rule names.
- The client's rule refuses `oidc-client-ts` outside `apps/` too: any path but an app's door is a source it accepts.
- The exchange hands on nothing of the mint. A law reads `services/core/src/http/authenticationExchange.ts` with the compiler: no
  re-export, and exports exactly `AuthenticationExchangeOptions`, `EXCHANGE_BODY_LIMIT_BYTES`, `EXCHANGE_BODY_STRUCTURE` and
  `createAuthenticationExchange`, none of the mint's type.
- `account-operations-off-the-request-path` also walls off an `account/` folder of `services/core/src/http/`, which it leaves to the
  account's own routes; the tree holds no such folder.
- That rule sees an import, not a capability another module carries. `PostgresSessionStore`
  (`services/core/src/repositories/authenticationSessions.ts`), which the logout route hands its session reader
  (`services/core/src/http/logoutRoute.ts`), has `forSubject` too. A lesson holds that a logout revokes the session its bearer names, and
  only that one (`services/core/src/session/sessions.test.ts`).

### The authorization

| Rule | Refuses | Why |
| --- | --- | --- |
| `kernel-authorization-single-entry` | a module outside `packages/kernel-authorization/` importing a module of its `src/` but `index.ts` | a deep import reaches past the published surface and forks a rule: a duplicated authorization rule is the most direct way to a hole |
| `no-authorization-outside-the-kernel` | a module outside the package importing a module whose path names a predicate (`canReadMemory`, `allowsSharedMemory`, `isPersonalFact`, `memorySchemaMembership`, `memoryAttribution`) or holds a segment named after a module of the kernel (`spaceWrite`, `spaceRead`, `schemaMembership`, `groundingBody`, `memoryRead`) | a predicate defined outside the package is a second copy by another name |
| `kernel-discarded-has-no-package` | an import of any module in a folder `kernel-discarded` at the top of `packages/` | the shared kernel has two packages, the contracts and the authorization, and no third: a registry of collections or a global DI container has no package |
| `contracts-carry-no-behaviour` | a module of `packages/kernel-contract/` importing anything but its own modules and `zod` | a contract is shareable because it decides nothing; one that imports a service or the ORM has started deciding |

`no-authorization-outside-the-kernel` reads a path, not a symbol, and both of its lists are written by hand, so a module the package adds is
watched only once it is named there. A module's segment is matched whole: `services/core/src/repositories/spaceWriteFacts.ts` and
`spaceReadFacts.ts` read the facts a decision is made on, and pass. The real check is the index's: `./tools/codemap check
kernel-authorization-single-copy` reads every name the package exports off the index, and refuses a declaration of one outside it, with
`canReadMemory`, `allowsSharedMemory` and `isPersonalFact` reserved besides. It compares names, not behaviour. The read rule's evaluation
in SQL, `services/core/src/repositories/readRule.ts`, is held to the same answers by `services/core/src/repositories/storeReadRule.test.ts`
and the suites its head names. The index's `no-discarded-kernel` holds the discarded kernel's bucket empty.

### The model's client and the answer

| Rule | Refuses | Why |
| --- | --- | --- |
| `masker-reaches-no-model-client` | a module of the masker, its suites included, importing `packages/model-client`, but `services/masker/src/model/chat.ts` and `release.ts` | the chat model sends a model the prompts the core composed of masked text; the release's destination sends the one prompt that shows a request's marked names |
| `masker-composes-its-chat-model` | a module of the masker importing `chat.ts` or `release.ts`, but `services/masker/src/server/compose.ts` and its suite | the composition builds them and hands the server their ports (`services/masker/src/model/port.ts`), which the completion alone calls |
| `masker-composition-is-its-entry` | a module of the masker importing `compose.ts`, but `services/masker/src/server/main.ts` and the server's suites | the composition stays the one way to the chat model |
| `no-package-reaches-the-model-client` | a package importing `packages/model-client`, but the client itself | a package between would carry the client into the masker past those two modules |
| `answer-tools-reach-no-answer` | `services/core/src/answer/tools.ts` and `private.ts` reaching `direct.ts`, `agent.ts` or `serve.ts` of the same folder, through any module between | a tool returns data, never an answer: one that called the answer would spend the chat model's calls outside the agent's steps, which bound them |

The walks `pastItsModules`, `pastTheComposition` and `pastTheEntry` of `tools/boundaries.test.ts` hold the masker's three rules across its
whole closure. `tools/sealed/searchAnswer.test.ts` counts the chat model's calls of each request: the direct answer's one, where the
request has it, and one a step of the agent, no other. The core and the tools reach the model's client as their own modules.

### The tags' package

| Rule | Refuses | Why |
| --- | --- | --- |
| `gbtag-reaches-nothing-but-crypto-and-fs` | the product code of `packages/gbtag/` reaching anything outside it, in the repository or outside it, but Node's `crypto` and `fs`, through any module between | both services read tags with it, so whatever it reached, both would reach through it |
| `gbtag-reaches-no-service` | a module of `packages/gbtag/`, its suites and their helpers included, reaching a service, through any module between | a module of it that reached one would be a door between the two services |

A suite of `packages/gbtag/` reads what it needs of a service as text, never by an import, as `packages/gbtag/src/escape.test.ts` reads the
core's contract.

### Suites and devDependencies

| Rule | Refuses | Why |
| --- | --- | --- |
| `no-import-of-a-suite` | a module that is not a `.test.ts` file importing one | a rule that lets suites through, as `session-mint-only-in-the-exchange` lets them take the mint, would be walked around by a module that takes what a suite re-exports |
| `testing-only-in-suites` | a module that is neither a suite nor under a `testing/` folder importing a module under one | a composition that took a fixture, a double, the harness or a test's keys would run on what a test holds: `packages/seal/src/testing/signers.ts` signs what a client would not |
| `not-to-dev-dep` | a devDependency imported by any module that is not a `.test.ts` or `.spec.ts` file | product code does not depend on a devDependency |

A helper the suites share goes in a `testing/` folder, which is no suite. `not-to-dev-dep` holds every cruised module but a suite: a
`testing/` helper, and a module of `tools/` that a suite imports, may not import `typescript`, `ts-morph` or `dependency-cruiser`. So
`tools/indexer/config.ts`, which the core's suites read, holds the index's path lists apart from `tools/indexer/generate.ts`, which imports
`ts-morph`, and imports nothing itself. The writer census reads the paths of `no-import-of-a-suite` and `testing-only-in-suites` to leave
suites and `testing/` modules out (`SUITES_ALONE`, `tools/census/tree.ts`), so a change of those two paths changes what it reads.

## Beside the rules

### The configuration's own laws

`tools/boundaries.test.ts` holds the configuration itself:
- it validates against dependency-cruiser's schema, every rule is named, and every `path` or `pathNot` is one string, because the laws read
  each with `new RegExp`, where a list would read as `/a,b/`;
- the rules the two deployables rest on are present, as errors: `schema-owner-core`, `no-cross-service-internals`,
  `masker-owns-no-schema`, `masker-reaches-no-database`, `masker-reaches-no-database-package`, `masker-reaches-no-core`,
  `masker-reaches-no-package`, `masker-imports-nothing-unresolved`, `masker-loads-no-module-by-name`, `masker-reaches-only-what-it-lists`,
  `judgment-builtins-in-the-judgment-alone`, `core-reaches-no-masker` and `core-reaches-only-what-it-lists`;
- every package's prohibition matches the installed path and the bare specifier of a package not installed (`NPM()` in the
  configuration), and no rule mixes `dependencyTypes` with a path;
- an evaluator of the path clauses (`forbids`) reads the rules over chosen paths, each identity library and each list among them;
- beside the clauses, sandboxes the suite writes are cruised with the rules, where each deliberate violation must come out under its own
  rule's name: the masker's rules on the database, the core, packages, what resolves to nothing, loads by name and its list; the core's
  two; `no-cross-service-internals`; `judgment-builtins-in-the-judgment-alone`; the masker's three on its model's client, and
  `no-package-reaches-the-model-client`; `answer-tools-reach-no-answer`; the tags' two; `no-circular`.

### The closures and the loader law

`tools/boundaries/maskerClosure.ts` reads two closures off the cruise gate 2 runs. The masker's is every module any module of the masker
reaches, its suites included, wherever it sits. The core's is what the core's product code reaches (`isCoreProduct`): the core and the
packages it runs with, and no module of `tools/`. `./tools/node tools/boundaries/maskerClosure.ts` prints the masker's, one module a line,
and with the argument `core` the core's.

A rule sees an import. A load by a name or a path the cruise cannot follow is no import, and no rule sees what it loads: a database driver,
`packages/db` or the core, loaded through `createRequire` under another name, would pass every rule that names them. So the loader law,
`hiddenLoads` (`tools/boundaries/hiddenLoads.ts`), reads every module of both closures with TypeScript's parser, and refuses:
- `getBuiltinModule`, `createRequire`, `eval` and `Function`, named anywhere;
- a call of `require`, an `import()` of anything but one literal, and `import.meta.resolve`;
- a member named after a loader, read by dot on any object or by a literal key: `createRequire`, `require`, `register`, `registerHooks`,
  `dlopen`, `binding`, `_linkedBinding`, `execve`, `_load`, `_compile`, `_resolveFilename`;
- a computed key on the global object or on `process`; a loader destructured from `process`, or imported or re-exported by name from
  `node:process`; a re-export of all of `node:process`;
- `.constructor` read anywhere but as an operand of `===`, `!==`, `==`, `!=` or `typeof`, or as the object of `.name`, and a call through
  it.

No member of those closures therefore takes a loader's name: `packages/sdk/src/table.ts` names the client key a body binds `keyBinding`,
not `binding`. Both closures hold TypeScript alone, because a CommonJS module holds `module`, through which a load passes the law.
The same reading holds the live identity provider's oracle (`tools/idp/scope.test.ts`) and the clients' roots (below). It reads syntax, and
that is its limit: a loader the parser cannot see, a name assembled at run time or a function handed in with no loader's spelling, passes
it. Such a load meets the boundary's other half: the masker has no database credential and no grant.

### What the core may not hold

Beside `core-reaches-no-masker`, two lessons keep the masker's keys out of the core:
- The wrap repository, `services/core/src/repositories/enclaveWraps.ts`, keeps the masker's wraps of a workspace's root and a Space's epoch
  keys under `K_wrap`, a key the core never holds. It reaches no `node:crypto` at run time and no module of the masker or of the anchor
  along any edge. Its run-time closure names no identifier of Node's or the web's cryptography, and its exports carry a wrap as a
  `Uint8Array` and no key (`tools/boundaries.test.ts`).
- No file that configures or runs the core names a secret of the masker's, by `MASKER_SECRET_PREFIX` or `MASKER_SECRETS_FORMAT`. The
  lesson reads the core's closure, every file of each package in it, and the places that configure the core
  (`tools/custody/coreHoldsNoKey.test.ts`).

### The clients' imports

The packages that seal, `packages/client/src` and `packages/sdk/src`, and the CLI, `apps/cli/src`, are read by a check of their own,
beside gate 2 (`tools/clients/joseImports.ts`, held over the tree by `tools/clients/joseImports.test.ts`):
- `jose` comes only as a named static import from `jose` itself, each name one of the nine of `JOSE_NAMES`;
- none of the three imports `node:vm`, `node:worker_threads` or `node:module`, and neither package that seals imports
  `node:child_process`;
- nothing in them is a load the loader law refuses.

`jose` holds an identity's verification beside its primitives, and a rule over paths cannot tell one from the other. Gate 2 refuses `jose`
to all three in any form, because the server's barrier exempts its own two files alone.

### The other half

Gate 2 and these laws are the lint half of the boundary, which an import can work around. The other half is in the database: one schema,
the core's two roles, and no grant across schemas but USAGE on `extensions` (`services/core/db/grants.sql`, gate 7). No import routes
around a missing grant.

## Changing the map

- **A module of a service.** Its folder is in the tables above; a query of the core goes in its `src/repositories/` alone. Then run
  `./tools/codemap-generate`.
- **A package.** A folder of `packages/`, its modules under `src/`, imported by relative path, with no manifest. What the masker imports of
  it is held to the masker's rules through it.
- **A module that an SDK imports.** Its package holds it from then on, since it takes what the import statements name, from its entry on:
  the module is in a folder that [the licence](../../LICENSE.md) names as client software, and imports no package of npm's, or, in Python,
  none but `cryptography`. Another stops `./tools/release-packages`, and its lesson at every push (`tools/release/packages.test.ts`). A
  module loaded by a name made at run time is not in the package, and only a lesson that loads it says so: no SDK loads one so.
- **A module that the CLI loads.** Its package holds it too, and the packages of npm's that it imports, inside the archive: each is one that
  `package.json` depends on, and the module in a folder that the licence names as client software (`tools/release/packages.ts`).
- **An app.** A folder of `apps/`, with its door, `src/auth/authClient.ts`, in the commit of its first module. Once the index is generated
  again, `client-oidc-barrier-is-exercised` refuses an app without one, and gate 5+6 is red until the door is there. The door may import
  `oidc-client-ts`, and none of the server's libraries.
- **A third service.** Its line in `SERVICE_RULES` (`tools/indexer/config.ts`), or `every-module-has-a-service` refuses its modules; and
  its rules in `.dependency-cruiser.cjs`, which name the core and the masker.
- **A dependency.** `package.json` and its lock, and the list the law of `tools/boundaries.test.ts` pins. The core's list takes it from
  `package.json` (`DEPENDENCIES`). The masker's refuses it, unless `.dependency-cruiser.cjs` makes an exception, which this page then lists.
  A devDependency is the tools' and the suites' alone.
- **One of Node's modules beyond a service's list.** A change of `PRODUCT_BUILTINS`, and of the law that reads its clauses.
- **A table in the masker.** See [The two deployables](#the-two-deployables).
- **A test that runs both services, or a helper the suites share.** The test is a suite of `tools/`; the helper goes in a `testing/`
  folder, never in a `.test.ts` file, and imports no devDependency.
