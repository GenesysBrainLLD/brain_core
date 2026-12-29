# AGENTS.md

For a coding agent working in this repository: where things are, the commands, the gates and the rules. What the product
does is what its code, its tests and its gates say. How it is used is [the guide](docs/guide/README.md); how the code is
laid out, travelled, stored, built and checked is [the architecture](docs/architecture/README.md).
`./tools/check-agents` holds this file to 150 lines, so that it is always read whole: an address goes here, knowledge
goes in the code, a test or a page of the architecture.

## Where things are

| Folder | What it holds |
|---|---|
| `services/core/` | The core: every table, in the Postgres schema `core`, and its two processes, the API and the worker |
| `services/masker/` | The masker, with its edge, where the hosted MCP server is: it owns no table, no role and no grant |
| `packages/` | What the services, the clients and the tools share |
| `apps/` | The client applications: the CLI `gb`, which runs the local MCP server too |
| `tools/` | The gates, the generators, the tests' runner, the tools that run the product for development and proof (`./tools/up`, `./tools/renew-certificates`, `./tools/prove`) and the code index's CLI |
| `deploy/` | The images, the Kubernetes manifests, an example of their settings and the deploy's guide |
| `index/` | The code index, generated from the repository's syntax tree |
| `docs/` | The guide, for whoever uses the product, and the architecture, for whoever changes the code |

What each folder may import is `.dependency-cruiser.cjs`'s; [the repository's map](docs/architecture/repository.md) says
it in words.

## Ask the index

The index is derived from the syntax tree, and the CI refuses a committed copy that does not match the tree. Asking it
is meant to be easier than a search of the text: where it is not, say so.

```sh
./tools/codemap list                                   # every named query
./tools/codemap q owns memories                        # which module declares a table
./tools/codemap q who-writes memories                  # who writes it
./tools/codemap q impact tools/indexer/emit.ts         # change this, check what else
./tools/codemap q tests-for tools/english/check.ts     # what proves it works
./tools/codemap q owner services/core/src/schema/core-hierarchy.ts   # whose a path is
./tools/codemap q tables core                          # what a service owns
./tools/codemap sql 'SELECT ...'                       # anything the names miss
./tools/codemap check                                  # the invariants, refused on a stale index
```

Add `--tsv` or `--json` to pipe. `index/usage.jsonl` holds each query, its SQL and a sample of its output.

## The commands

```sh
npm ci                       # the lock, once; Node 24 brings npm
./tools/check-types          # after every change of code: the lessons run with the types stripped, and see none of them
./tools/emit-ddl             # after a change of the schema: the DDL and the grants, and a step in schemaSteps.ts after it
./tools/emit-surface         # after a change of the surface's declaration: its emissions
./tools/emit-clients         # after an emission changes, or what a call asks of a key: the clients' tables
./tools/codemap-generate     # after any change under services/, packages/, apps/ or tools/: the index
./tools/ci                   # every gate and every lesson, the script the CI runs
```

`./tools/ci` needs a Postgres 17 with pgvector and pg_textsearch preloaded, reached as a superuser over TCP with a SCRAM
password, which it verifies empty; psql 17 (`GENESYSBRAIN_PSQL`); `TZ=UTC`; the Python of the gates' suites
(`GENESYSBRAIN_PYTHON`), and uv on the `PATH`, at the version the CI pins; and a clone with its whole history and its
tags. [Building and checking](docs/architecture/building-and-checking.md) says how to have each, what every gate holds,
and how each generated file is made again.

## The rules, and what holds each

| Rule | Held by |
|---|---|
| English in code, comments, names, commit messages and pull requests | `./tools/check-english`, on the files and every commit message reachable from the head; a pull request's text, nothing mechanical: yours |
| One service owns a schema, through a role nothing logs in as; the role it runs as owns nothing; no grant across schemas but USAGE on `extensions`, where pgvector and pg_textsearch live | `./tools/check-grants`; `./tools/check-schema` for what the role owns |
| A service never imports another's internals | `./tools/check-boundaries` |
| The core holds no key material of the masker: no module of it reaches the masker, its wrap repository reaches no cryptography, nothing that configures it names a masker secret | `./tools/check-boundaries`; `tools/boundaries.test.ts`; `tools/custody/coreHoldsNoKey.test.ts` |
| Only `packages/auth-server` knows which identity provider is behind the issuer; the provider's configuration as code is `tools/idp/`, which the gate reads where a module of `services/`, `packages/` or `apps/` imports it | `./tools/check-boundaries` |
| Authorization exists in one copy, `packages/kernel-authorization`; its read rule is evaluated a second time where the rows are, as SQL written once in `services/core/src/repositories/readRule.ts`, spread into the search's statement and into every read of the stores and the records, and held to the kernel | `./tools/codemap check kernel-authorization-single-copy`; `storeReadRule.test.ts` and `passageSearch.test.ts` |
| The committed index matches the tree, and its queries answer as their samples say | `./tools/codemap drift`; `./tools/codemap verify` |
| Nothing ignored by `.gitignore` is tracked | `./tools/check-gitignore` |
| The relative links and anchors of the Markdown, the paths it names starting at one of the repository's roots (`tools/ci`, not `./tools/ci`) and the root files of the gate's list resolve, as far as the gate reads them ([what it reads](docs/architecture/building-and-checking.md#the-text-gates-8-10-and-11)) | `./tools/check-pointers` |
| No file carries a raw control byte, which would hide it from every scanner | `./tools/check-bytes` |
| The tree typechecks, and stays strippable by Node | `./tools/check-types` |
| The schema installs on an empty cluster, and the catalog holds what the schema declares, read by an oracle that does not use the emitter | `./tools/check-schema` |
| The committed DDL and grants are the schema's emission, byte for byte | `./tools/check-ddl` |
| One thing has one version, digest and sha256 wherever the tree writes it ([what is pinned](docs/architecture/building-and-checking.md#what-is-pinned-and-looked-at)); what is behind, `./tools/current` tells and a person raises | `tools/pins/places.test.ts` |
| Every table the schema adds declares its type and its evidence (`services/core/db/additive-tables.json`) | `./tools/check-additive` |
| The API's surface is declared once (`packages/surface/src/`), and every document emitted from it keeps its contract | `./tools/check-surface` |
| No change breaks who has the last release, and each one a program may meet is told in `CHANGELOG.md` ([what a release may change](docs/architecture/releases.md)) | `./tools/check-compare`, for what the public documents say; the rest, nothing mechanical: say it in the pull request |
| Commits and pull requests in the form of Conventional Commits, `type(scope): what it does`, in the imperative, at most 72 characters ([the form](CONTRIBUTING.md#commits-and-pull-requests)) | nothing mechanical: this one is yours |
| What comes from outside is signed by whoever wrote it ([the Contributor Agreement](CONTRIBUTING.md#proposing-a-change)), and read whole, every commit, before its head is pushed to a branch here ([a fork's pull request](CONTRIBUTING.md#what-the-ci-asks)) | nothing mechanical: this one is yours |
| This file stays short enough to read whole | `./tools/check-agents` |
| What the code does is what its suites say, each run under the tests' guard, which refuses a Node or Python process the run starts any connection off the machine, except in the cases the header of `tools/tests/confinement.ts` lists | `./tools/run-tests` |
| Never `git push` unless the person you work for asked | nothing mechanical: this one is yours |

Each gate chooses its own inputs, and reads a file as you left it, staged or not; `./tools/check-gitignore` asks git's
index what is tracked, and `./tools/check-english` reads every commit message reachable from the head too. A passing
rule and an enforced rule are not the same statement: a rule is held once a deliberate violation was seen red under it.

## Where knowledge lands

In a test or in a constraint, never in a new comment: a comment that carries a fact nobody checks goes stale while it
looks true. The type says the shape, the schema's constraint what is always true, the test what the code does, and the
comment why. A comment says why, as long as it needs: ten lines at a file's head and five elsewhere are a guide, not a
limit. Whoever changes one reads it whole, and the others on the same thing: no sentence is left that contradicts
another, or the code. A test written because something broke carries `@lesson` in its header, which is how
`./tools/codemap q tests-for` tells a lesson from a specification. What the product declares it does not do, or does
only in part, is a limit: it goes in [docs/guide/limits.md](docs/guide/limits.md), or for an installation in [the
deploy's guide](deploy/README.md). What whoever uses the product would notice is a line of [CHANGELOG.md](CHANGELOG.md),
in their words.

## Before you start

- `./tools/codemap q owner <path>` says whose a path is. Two agents never hold a path to write in common.
- `packages/kernel-authorization/` holds the one copy of the authorization rule, which its importers reach through its
  entry point alone (`./tools/codemap q impact packages/kernel-authorization/src/index.ts` lists them): work on it is
  serial, one writer at a time and its importers changed with it, and a duplicated authorization rule is the shortest
  way to a hole.
- Do not adjust a number so that it matches what you expected. A divergence is a result: explain it.
