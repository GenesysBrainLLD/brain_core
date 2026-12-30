# Building and checking

This page covers how the code is built and checked: what a local run needs, `./tools/ci` and its gates, the generated files and how each is
made again, what is pinned and who looks at it, the lessons and their runner, the shards and the tests' times, the CI's jobs and what a run
fetches, and the checks run by hand. What each folder holds and may import, gate 2's rules among it, is in [the repository](repository.md);
the schema, how a change of it becomes a step and what gate 13 compares are in [the data](data.md); the formats the vectors pin are in [the
formats](formats.md).

No code is compiled to be run here, and there is no test framework. Node runs the TypeScript directly by stripping its types, which
`erasableSyntaxOnly` in `tsconfig.json` keeps possible, and `node --test` runs the lessons. The TypeScript SDK and the CLI alone are compiled,
for the packages that a release hands out, since Node strips no types below `node_modules`: `./tools/release-packages` makes them, and the
Python SDK's, outside the tree ([Before a release](releases.md#the-checks)).

## What a local run needs

| Need | How to have it | What reads it |
| --- | --- | --- |
| Node 24 | `GENESYSBRAIN_NODE_BIN` names the runtime; else the `node` on the `PATH`; else the Node runtime VS Code bundles on a Mac | `tools/node`, which every command runs through |
| The dependencies | `npm ci`, from `package-lock.json` | every command but the gates that read the text alone, `tools/check-english` and `tools/check-pointers` among them |
| `npm` on the `PATH` | Node brings it | `./tools/release-bills` and `./tools/release-packages`, with their lessons, and the lesson that runs the guide's TypeScript program on the SDK's package (`tools/clients/laterRelease.test.ts`) |
| A Postgres 17 cluster of its own, empty, with pgvector and pg_textsearch preloaded | `DATABASE_URL`, naming a superuser and its password; unset, `postgresql://postgres:postgres@127.0.0.1:54329/postgres`, its port from `GENESYSBRAIN_DB_PORT` | gate 13 (`tools/db/check.ts`) and every suite that installs the schema (`createScratchDatabase`) |
| `psql` | `GENESYSBRAIN_PSQL`; else the `psql` on the `PATH`. The CI gives gate 13 the server's major, 17, and the shards the runner's 16 | gate 13 and the suites that run its SQL (`makePsql` in `tools/db/check.ts`), `tools/ddl/oracleParity.test.ts` and `tools/db/oracle.test.ts` among them |
| The zone UTC | `TZ=UTC` | the core's and the masker's servers, which refuse another zone (`ProcessZoneRefused`); the suites that start them hand on the run's zone |
| The anchor's Python environment | Python 3.11 and `uv sync --frozen` in `packages/anchor/python`, made outside the repository (`UV_PROJECT_ENVIRONMENT`); its interpreter in `GENESYSBRAIN_PYTHON` | gate 17, `tools/python-suites`, the `python` part, `./tools/release-clients` and `./tools/release-packages` |
| The same lock's environment on each Python that the Python SDK's package runs on | `./tools/sdk-pythons <a folder outside the repository>`, for which uv downloads its own Pythons, which its version pins; the folder in `GENESYSBRAIN_PYTHONS` | the lesson that runs the SDK's suites on its package on each (`tools/release/packagesPython.test.ts`), skipped without it, saying so |
| uv on the `PATH`, at the version `.github/workflows/ci.yml` pins | [its release](https://github.com/astral-sh/uv/releases) of that version: another one is refused, by both numbers | `./tools/release-bills`, and its suite among `tools/python-suites`; `./tools/release-packages`, and the `python` part, which makes the Python SDK's package and installs it; `./tools/release-clients`, since a lesson of an older release makes it too |
| A `python3` on the `PATH` | any Python 3 | `services/masker/src/custody/gbwrap.test.ts` alone |
| The whole history, with its tags | a clone that is not shallow; in a fork that has no tags, the command gate 17 prints fetches them | gate 8, which reads every commit message; gate 17 and `tools/compare/readers.test.ts`, which read the last release and 1.0.0; `tools/additive/check.test.ts` and `services/core/src/process/schema.test.ts`, which read older commits, a lesson skipped where the history does not hold its commit, as the public one, which opens at 1.0.0, does not hold those before |
| Memory | 4 GB of heap for each test file's process, and two of the files that hold the tree at once at most | `HEAP_ARGUMENT` and `TREE_AT_ONCE` in `tools/tests/run.ts` |

No lesson reaches the network or a model provider, and none needs a key. The anchor's environment goes outside the repository because
the text gates read untracked files too, and `.gitignore` names no virtual environment. A machine without a server or a `psql` fails the
suites that need them, where the others pass.

### Node

`tools/node` runs the runtime `GENESYSBRAIN_NODE_BIN` names, else the `node` on the `PATH`, else VS Code's bundled Electron as Node
(`ELECTRON_RUN_AS_NODE=1`), and checks no version. The CI runs one exact version, Node 24.24.0: `tools/tests/summary.test.ts`
(`setupNodeFindings`) refuses a `setup-node` step that names a major alone, a range or a version file, and `tools/pins/places.test.ts` one
that names another version than the images, the scripts and the guides do ([what is pinned](#what-is-pinned-and-looked-at)). A runtime that
moves under the suites with no commit can turn a suite of keys red, so the version rises on purpose, in a commit of its own, with the whole
CI run on it. A local run is on the CI's runtime only where the Node `tools/node` runs, the one `GENESYSBRAIN_NODE_BIN` names or else the
`node` on the `PATH`, is Node 24.24.0: the release's archive from nodejs.org, checked against its `SHASUMS256.txt`. VS Code's Electron is
another runtime, with another library of cryptography.

Three things follow the runtime:

- `packages/gbtag/src/unicode.ts` refuses to load on a runtime whose Unicode is older than the version `gbtag/1` reads. The CI's step
  "the runner" prints Node's Unicode and ICU.
- `services/masker/src/detectors/cldrTables.ts` is what the masker reads of the runtime's CLDR, written as data by
  `./tools/node tools/cldr/tables.ts`. `services/masker/src/detectors/compactScales.test.ts` holds it to the runtime: a runtime
  whose CLDR reads otherwise turns it red until the table is written again.
- The masker counts the NER model's tokens as the runtime's library splits words, under the Unicode of the runtime's Python, 14.0 on
  3.11. `services/masker/src/ner/tokens.test.ts` takes a census of every code point and turns red when Node's or the runtime's Unicode
  moves a count: an upgrade of either that moves Unicode has the count read again.

### Postgres

The checks need a cluster that holds nothing but what `initdb` made. Gate 13 and every suite that makes a database refuse any other,
naming what they found, before they change anything. Each suite installs `services/core/db/ddl.sql` into a scratch database of its own
and drops it, and gate 13 drops what its own run made, so a run hands the cluster back as it found it.

Two ways to have such a cluster:

- Build Postgres 17, pgvector and pg_textsearch as [the Mac guide](../guide/install-mac.md#4-postgres-17-with-pgvector-and-pg_textsearch)
  does, then make the checks' cluster with `initdb` in a data folder of its own, on a port of its own: its superuser signing in with a
  password over TCP, `shared_preload_libraries = 'pg_textsearch'`, and `DATABASE_URL` pointed at it. On a Postgres built from source,
  `sh tools/db/textsearch.sh prefix <its pg_config>` builds pg_textsearch.
- `./tools/db-up` starts the pinned container with Docker on `127.0.0.1:54329`, from empty, removing the cluster it held before;
  `./tools/db-down` stops it and deletes its cluster. `tools/db/compose.yml` builds it from `tools/db/postgres.Dockerfile`.

A server `./tools/up` runs on holds a database and the core's two roles, `svc_core` and `svc_core_owner`, so the checks refuse it: give
them another cluster. The suites that read the server's statement log (`services/core/src/repositories/testing/statementLog.ts`) set
`log_statement` for their session, which only a superuser may, and read it through a relay on `127.0.0.1`: the cluster is reached over
TCP without TLS, as `DATABASE_URL` names it.

Several runs at once on one cluster need a larger lock table. A suite installs the schema in one transaction, which holds a lock on each
object it makes until it ends. The server sizes its lock table at `max_locks_per_transaction` × (`max_connections` +
`max_prepared_transactions`), and a lock that does not fit fails its statement with 53200, before any test of that suite runs.
`./tools/ci` makes one run, and the CI's service keeps the defaults. A cluster for several runs starts with the setting raised, which
takes effect at the server's start alone:

```sh
pg_ctl -D <data directory> -o "-c max_locks_per_transaction=256" -w start
```

What the database is pinned to, and where:

| What | Version | Written in |
| --- | --- | --- |
| Postgres and pgvector | Postgres 17.12 and pgvector 0.8.7, carried by the image `pgvector/pgvector:0.8.7-pg17`, pinned by its digest | `tools/db/postgres.Dockerfile`, `.github/workflows/ci.yml` |
| pg_textsearch | 1.7.0, its archive held to its sha256 | `tools/db/textsearch.sh` |
| Debian's packages in the database's image | Debian 12's archive at one instant, on snapshot.debian.org: those the base holds older are raised to it, and the build's tools come from it | `tools/db/debian.sources` |
| The server's headers and `libpq-dev` the build takes | the image's versions, each `.deb` from PostgreSQL's historical archive, held to its sha256 before apt reads it | `tools/db/textsearch.sh` (`PINNED`) |

The tag is for a reader; the digest is what holds, as a tag can move. Moving the image moves the `.deb` pins with it, and no PostgreSQL
release moves the server or breaks the build. `tools/db/verify.sql` refuses a pgvector older than 0.8.0, where iterative index scans
start. `tools/db/compose.yml` also states pgvector's four `hnsw.*` settings and `maintenance_work_mem`, and the shared memory that the
deploy gives its database, with pg_textsearch's limit there (`tools/deploy/sharedMemory.test.ts` holds the two alike); the CI's service
keeps the image's defaults, and `ddl.sql` sets `hnsw.iterative_scan` on its own database.

Gate 13's oracle ([what it compares](data.md#what-gate-13-compares)) holds a column's row of `pg_attribute` in the installed schema to
its temporary replica's. Beside the options a statement sets, Postgres since 17.12 keeps an entry of its own in `attoptions`: the
column's version, `pg_attver`, other for the replica than for the installed column. The oracle leaves that entry out and compares every
other (`normalized` in `tools/db/oracle.ts`). A server that writes another value of its own into a catalogue row turns gate 13 and
`tools/ddl/oracleParity.test.ts` red on the same SQL: before the image moves to another server, run both on it.

## What is pinned, and looked at

One thing has one version wherever it is written: in the workflows, the images, the manifests, the scripts, the runtimes' projects with
their locks, and the lines that the guides have typed. `tools/pins/things.ts` names each thing, what it is for and the line it stays on, and
`tools/pins/places.ts` reads its places off the whole tree, so that a new file is held the day it is written. At every push, with no
network, `tools/pins/places.test.ts` is red where one place says another version than the others, an image's tag another digest, or a file's
name another sha256: it says the file, the line, what stands there and what the others say, and of a version what to do with a sentence that
pins nothing.

A place is a version that stands beside its thing's name. A program's source pins only as a machine reads it, an image's tag or a package's
`==`, so its sentences may say what was measured on an older version. A document or a configuration pins in a sentence too: one that pins
nothing there, such as a step for whoever comes from an older release, is named in `EXCEPTIONS` (`tools/pins/things.ts`) with its reason,
and an exception that nothing needs any more is red.

**`./tools/current`** asks each thing's own project, today, for the newest release of its line, and prints what is behind: ours, the newest
and its day, whether its project calls it a release of security, its notes, and every place to change. An image that its registry has built
again under the tag we pin is behind too. Until when each line is corrected stands beside it, and a line that ends within six months is
told. What the masker's two models run on, and their weights, stand apart, since they are [not raised for being
behind](releases.md#what-the-product-runs-on). The other packages of the locks are not asked for: GitHub's alerts look at them. It takes
some seconds, wants no key and changes nothing. `GITHUB_TOKEN`, where it is set, goes to GitHub's own addresses alone, and only once GitHub
refuses a reading for its limit. It ends with what to do next, and its exit status says how the answer is to be taken:

| Exit | What it says |
| --- | --- |
| 0 | Nothing is behind |
| 1 | Something is behind, or a line ends within six months |
| 2 | Two places of the tree do not agree, so nothing was asked: they are put right first |
| 3 | A source was not read, or answered in a form that is not read (`tools/pins/sources.ts`): it is named, with its address, and what it would have said is not known. A stable release that its project lists by a name of another form is such an answer, where it is of the day of the newest one read or later: it is told by that name, beside what was read |

**Every week, one issue** says the same to whoever watches the repository. `.github/workflows/pins.yml` runs `tools/pins/issue.ts` on Monday
at 05:23 UTC, on `main` of this repository alone, with the job's own token, which reads the contents and writes issues. The issue is made
when something is behind, written again when that changes, and closed when nothing is. GitHub tells nobody of a text written again, so a
comment says what is new: a thing that was not behind, a later release that corrects flaws of one that was, a line that ends. A week with
nothing new writes nothing. The issue is known by its mark and its author, never by its title, and somebody's own is never touched. Closed
by hand, it stays closed until something new is behind. A source that was not read makes no issue, and opens none again: it is said in the
issue where one is open, and otherwise in the run's log alone, and the run is red both times.

- GitHub starts the schedule from `main` alone, so a change of the workflow is first run once it is merged. By hand: Actions, `pins`, "Run
  workflow", or `gh workflow run pins.yml`, on `main`: after a raise, and after a red run.
- In a public repository GitHub turns a schedule off once nothing has happened there for 60 days: Actions, `pins`, "Enable workflow" turns it
  on again.
- Of a red run GitHub tells one person alone: whoever made the schedule, or last changed its `cron` line, or turned it on again.

**To raise one**: read its notes; change every place that `./tools/current` names, its digest and its sha256 taken from its own project;
commit it by itself, a `fix` where the product runs on it ([the types](../../CONTRIBUTING.md#commits-and-pull-requests)); and run
`./tools/ci` whole. What else moves:

| Raised | What moves with it |
| --- | --- |
| Node | [What follows the runtime](#node): the Unicode that `gbtag/1` reads, the masker's CLDR tables, the count of the NER model's tokens |
| Postgres and pgvector | One image brings both. The `.deb`s of `tools/db/textsearch.sh` (`PINNED`) are of the versions it carries, and gate 13 and `tools/ddl/oracleParity.test.ts` are run on its server first ([Postgres](#postgres)). The tag is one that names its Debian, `-pg17-bookworm`: without it a new release may come on another Debian than the packages' archive is of |
| pg_textsearch | Its version and its sha256 stand in `tools/db/textsearch.sh`, and the build that the CI keeps is made again ([below](#what-a-run-fetches)). A database made before keeps the extension's SQL of the release that made it until a step says `ALTER EXTENSION pg_textsearch UPDATE` ([a change of the schema](data.md#a-change-of-the-schema)): with that step move the comment of `services/core/db/ddl.sql` that names the release, and the oldest library that the DDL and the step take. Its notes are read for the format of its indexes, which an older library no longer opens once the new one has written in it, and for what it corrects: an index that an old fault may have left wrong is built again, by the step |
| Debian's archive | Its instant stands twice in `tools/db/debian.sources`. It comes after the build of every base that takes its packages, and is never one still to come, by which a build of tomorrow would find another archive: of what Debian corrected today, `./tools/current` says from when it can be taken. An update may reach the archive after the end of the day that Debian told of it on: the version that its notice names is looked for in the archive's own index at that instant (`dists/bookworm-security/main/binary-amd64/Packages.xz`), and where it is not there yet the instant is the end of a later day |
| Python | The Unicode under which the NER model's tokens are counted ([Node](#node)). The CI's own is the runner's, by its line alone |
| uv | The CI's step, the one of the workflow that makes a release's packages and the Mac's guide hold a sha256 each, and the two runtimes' images its image's digest; `./tools/release-bills` and `./tools/release-packages` refuse another version than the CI's. The wheels' cache of the real model's job is named by it too: a release that keeps its cache in other folders reads nothing of an older one's |
| HAProxy | A digest alone, in `deploy/kubernetes/kustomization.yaml`: `./tools/current` reads its version off the image |
| k3s | The sha256 of its three files, in section 2 of [the deploy's guide](../../deploy/README.md). The check on a server relies on a Service's `externalIPs`, which Kubernetes calls deprecated: whether the new release still has it on is looked at (`tools/release/server/cluster/provider.yaml`) |
| Keycloak | Its upgrading guide is read first, a patch's too: one may change what its admin interface asks of the clients that use it, the core's and the rehearsal's. The live oracle runs on it (`idp-live`), and [by hand](#the-live-identity-providers-job) on the same release; where it answers otherwise than the one before, the lessons' double does too (`tools/idp/testing/instance.ts`). The issuer of the check on a server is the same image |
| An action of the workflows | Its first major written for Node 24, in `NODE_24_FROM` (`tools/tests/summary.test.ts`), where the action is new |

## `./tools/ci` and its parts

`./tools/ci` is one script for a local run and for the CI's `gates-only`, `tests` and `python-sdk` jobs, so a run on a machine and
theirs run the same code; `real-model` and `idp-live` run steps of their own, which it does not run. It first puts itself under the
tests' guard (below): every variable whose name ends in `_proxy` is removed, and `NODE_OPTIONS` holds the guard's preload alone, a
developer's own not handed on. Then it runs the part `GENESYSBRAIN_CI_SHARD` names:

| `GENESYSBRAIN_CI_SHARD` | What runs |
| --- | --- |
| unset | every gate, the Python suites of the gates' part, and every test file |
| `gates` | every gate and the Python suites of the gates' part; no test |
| `i/N` | the test files of shard `i` of `N` (`parseShard` and `partition` in `tools/tests/shards.ts`) |
| `python` | the suites that run the Python SDK, on a real core and as its package (`PYTHON_FILES`), on the interpreter `GENESYSBRAIN_PYTHON` names, and the package on each that `GENESYSBRAIN_PYTHONS` holds |
| anything else | refused by `tools/tests/run.ts` before a test runs |

Each step prints `=== <name> ===` and then `PASS` or `FAIL`. A failed step does not stop the next, and the script exits 1 when one
failed. `./tools/run-tests` runs the tests alone, under the same guard. Three more variables shape a test run:
`GENESYSBRAIN_TEST_CONCURRENCY`, how many files run at once (unset, Node's own default; the workflow sets 1);
`GENESYSBRAIN_TEST_FILE_BOUND_S`, the bound of a file; and `GENESYSBRAIN_TEST_REPORT`, where the run's account is written.

### The tests' guard

Every Node process a run starts preloads `tools/tests/preload.ts` by `--require` (`tools/tests/confinement.ts`). A connection to
anything off the machine is refused before any lookup, with `ERR_OFF_THE_MACHINE`. The machine is a pipe or a Unix socket, `localhost`,
`127.0.0.0/8`, `0.0.0.0`, `::1`, `::` and their mapped forms. Every Python process of a run goes through its twin,
`tools/tests/confinement.py`, and both read one table of cases, `tools/tests/confinement.json`. What the guard does not cover is listed
in the module's header: a process of another language than Python, a native addon, a process neither the runner nor the CI starts.

## The gates

| Gate | Command | What it holds |
| --- | --- | --- |
| 1 | `./tools/check-gitignore` | Nothing `.gitignore` ignores is tracked, and `.gitignore` keeps `node_modules/`, `dist/`, `coverage/`, `.env` and `.DS_Store` |
| 2 | `./tools/check-boundaries` | What each module of `services/`, `packages/` and `apps/` may import, by `.dependency-cruiser.cjs`: [the repository](repository.md) says the rules |
| 4 | `./tools/codemap drift` | The committed index is what `./tools/codemap-generate` makes of the tree, byte for byte |
| 5+6 | `./tools/codemap verify` | The index's usage queries answer as their samples say, and its invariants hold |
| 7 | `./tools/check-grants` | One schema and two roles a service, and no grant across schemas but USAGE on `extensions`, checked against the index (`tools/grants/check.ts`) |
| 8 | `./tools/check-english` | No Italian function word of `tools/english/markers.txt` and no vowel with a grave accent, small or capital, in a file it reads or a commit message reachable from the head |
| 9 | `./tools/check-agents` | `AGENTS.md` holds at most 150 lines, each `./tools/<name>` it writes is executable, and each name it writes after `./tools/codemap q` is a query the index defines; no command runs (`tools/agents/check.ts`) |
| 10 | `./tools/check-pointers` | The relative targets and anchors of a Markdown file's links, the paths it names starting at one of the repository's roots and the root files of the gate's list resolve, as far as the gate reads them (`tools/pointers/check.ts`; [what it reads](#the-text-gates-8-10-and-11)) |
| 11 | `./tools/check-bytes` | No raw control byte in a file it reads, chosen by its name (`tools/bytes/check.ts`) |
| 12 | `./tools/check-types` | The tree typechecks, as two programs (`tools/types/tsconfig.product.json`, `tools/types/tsconfig.tools.json`) each given 4 GB, and keeps to what type stripping can erase |
| 13 | `./tools/check-schema` | The schema installs on an empty cluster, twice, and the catalogue holds what it declares: [the data](data.md) says what it compares |
| 14 | `./tools/check-additive` | Every table the schema adds declares its type and its evidence (`services/core/db/additive-tables.json`) |
| 15 | `./tools/check-ddl` | The DDL, the grants and the type contract's renderings are `./tools/emit-ddl`'s output, byte for byte; no backslash of the schema's text is lost to JavaScript; every foreign key is served by an index |
| 16 | `./tools/check-surface` | Every emission in `packages/surface/emitted/` is the emitter's output, and the declaration and every document keep the surface's rules |
| 17 | `./tools/check-compare` | The public documents break nobody who has the last release, as its tag holds it; in a 1.0.x no answer grows; the changelog tells each change a program may meet; and the last release's SDKs read every answer the tree's core may give them ([below](#gate-17-the-last-release)) |

Gates 4 and 5+6 read the index against one fresh generation of the tree, made once into a temporary folder
(`tools/indexer/freshShared.test.ts`). After gate 17, `tools/python-suites` runs the anchor's vectors, the client's vectors, the Python
SDK's suite, the guard's own lessons and those of [a release's bills of materials](releases.md#the-checks), each through
`tools/tests/confinement.py`, whatever the others did. With no `GENESYSBRAIN_PYTHON` it refuses, red: a part that skipped them would be
green of nothing. Gates 8, 10 and 11 choose their files among those git lists and does not ignore, tracked or not (`repoFiles` in
`tools/files.ts`), so a file just written is read before it is staged; [the text gates](#the-text-gates-8-10-and-11) say which files each
reads.

### The index: gates 4 and 5+6

`index/` holds the code index, generated from the tree's syntax by `./tools/codemap-generate` (`tools/indexer/generate.ts`): the same
tree gives the same bytes. Run it after a change under `services/`, `packages/`, `apps/` or `tools/`, and commit what it writes.
`./tools/codemap list` names the queries, and [AGENTS.md](../../AGENTS.md) shows the common ones.

- `./tools/codemap q` and `sql` answer from the committed index and compare nothing: between an edit and the next generation they
  describe the last one. `check` and `verify` compare the index with a fresh generation first, and refuse a stale one with exit 3, or
  exit 4 where the comparison cannot run; `--as-is` judges the committed files as they are, and says so (`tools/indexer/cli.ts`).
- `index/table_access.jsonl` says which module touches which table (`tools/indexer/tables.ts`). A table that is the argument of a
  Drizzle `insert`, `update` or `delete` is a write, of `from` or a join a read, each identifier resolved by the type checker to the
  table a schema module declares. Any other reach through a table's symbol -- what an `execute` is handed, a template no classified
  statement accounts for, a table handed to `alias()`, a namespace taken whole -- is `unknown`. The invariant `access-mode-is-resolved`
  holds `unknown` at zero, so a query form the reader does not know turns the CI red; `tools/indexer/tables.test.ts` is where a new
  form is taught.
- A column of a table inside a template counts with the classified statement the template sits in, and SQL text that names a table
  with no table symbol gives no row: the reader's header lists the forms it cannot see. A self-join therefore names its inner row in
  SQL text and reaches its columns through the table's symbol, as `core.ingest_jobs AS r` does in
  `services/core/src/repositories/documentStages.ts`. Gate 2 keeps the ORM and the driver in the data layer; the SQL text a module
  handed a client could still build elsewhere is read by the lessons' scans below.
- `index/route.jsonl` holds a row for each route a listener serves, the core's and the masker's edge's: its method and path template,
  its plane, the module of the factory that makes its handler, and where the composition binds it. The rows are read off the
  composition (`services/core/src/http/application.ts`), the edge's `ROUTES` (`services/masker/src/edge/server.ts`) and the surface's
  declaration (`tools/indexer/routes.ts`). A handler for an operation not served, one on another plane's listener, or a served
  operation that no handler serves fails the generation, as it fails the core's start.
- `index/worker.jsonl` is written empty: the ingest's worker runs on `core.ingest_jobs`, a value the generator does not read, and an
  empty file tells no rows from a table never generated.
- `exported` comes from ts-morph's `isExported()` (`symbolRows` in `tools/indexer/modules.ts`). Under a module augmentation
  (`declare module`, `declare global`), a fresh checker answers that a declaration exported only by a specifier is not exported when
  that is the first question it is asked, and exported afterwards. The tree holds no augmentation and no `.d.ts`. The `order` cases of
  `tools/indexer/testing/symbolCorpus.ts` pin the order of the questions, so a change to it is red in `tools/indexer/symbols.test.ts`;
  a tree that adds an augmentation can see `exported: false` written for the first such declaration.
- A re-export is recorded only in its written form, `export ... from`, and a re-export of types as a plain re-export too (`edgeRows`).
  So the doors' invariants, `search-reached-through-its-doors` and `masked-enqueue-called-through-the-door-only`, count a door that
  re-exports a seed this way, and every module that takes it from the door. They do not count a door that exports a binding it
  imported (`export { searchPassages };`), and a door's re-export of types alone fails them, though it runs nothing.
- `search-reached-through-its-doors` (`tools/indexer/usage.ts`) counts no module of `tools/`, which ships with no service: a command of
  `tools/` that reached the stores' reads or the search outside their doors would pass it. `masked-enqueue-called-through-the-door-only`
  counts every module of `tools/` but gate 13's `tools/db/service-role.ts`, which runs the statement as the service's role: an
  operator's command runs the product's statements on a deployment's database, and one that wrote a job its own way would skip the
  door's refusals.

### The text gates: 8, 10 and 11

- Gate 8 (`tools/english/check.ts`) reads every file but its own word list, `tools/english/markers.txt` (`UNSCANNED`), and two files
  of data admitted by their path and the sha256 of their bytes (`ADMITTED_BY_HASH`): the Public Suffix List and the NER tokenizer's
  pieces. Other bytes there are read as any file's are, so a new version of either is a new hash written in the gate. It reads each
  file as UTF-8, so the text of a file in UTF-16 goes unchecked; gate 11 refuses the NUL bytes such a file holds wherever it reads it.
  It reads every commit message reachable from the head too. Green means the gate found no marker, not that the tree is English.
- Gate 10 (`tools/pointers/check.ts`) reads Markdown alone: a source file's rule may name a path that must not exist, and a test's
  strings are inputs. In each page it resolves every inline link and image of Markdown's syntax and every reference definition, read
  across the lines of its paragraph (a blank line, a fence, a heading, a table's row or a list item's start ends one) and said on the
  line it begins on, but one whose target has a scheme (`https:`, `mailto:`), which it leaves unread; every anchor of one, as GitHub
  makes it; every path its text names starting at one of the repository's roots, `apps`, `deploy`, `docs`, `index`, `packages`,
  `services` and `tools`, code spans and fences included; and each root file of its list (`ROOT_FILES`, `AGENTS.md` and eight more)
  its text names. A path followed by a placeholder (`<name>`, `{`, `$`, `*`) is a shape, its whole token skipped. It leaves unread,
  unless a link names them, a path written after a `/` (`./tools/ci`, `../docs/guide/mcp.md`), a path under another folder, such as
  `.github/`, and a root file off the list, such as `.env.example`; and a link whose text holds an unescaped closing bracket is not
  read. A link inside a fence or a code span is no link, and HTML's `href` or `src` is not read as one.
- Gate 11 (`tools/bytes/check.ts`) chooses its files by name: TypeScript and JavaScript, SQL, Markdown, JSON and JSON Lines, YAML, text,
  and the paths with no dot (`scannedFiles`). Any other file it leaves unread, where a raw control byte passes: Python, TOML, `uv.lock`,
  a `.sh` script, an `.env` file, an `.svg`, a `.Dockerfile`, a dotfile such as `.gitignore`.

### Gate 16: the surface

The API's surface is declared once, in `packages/surface/src/`. `./tools/emit-surface` (`tools/surface/emission.ts`) writes its seven
emissions to `packages/surface/emitted/` and removes any other file there: the core's, the edge's and the internal plane's OpenAPI
documents, the documents the core and the edge serve, and the CLI's and the MCP's views. Gate 16 (`tools/surface/check.ts`,
`tools/surface/gate.ts`) refuses an emission that is not the emitter's output, a missing one, any other file in the folder and a file
that is not UTF-8, and holds the declaration and every document to the surface's rules (`tools/surface/rules.ts`). `GET
/v1/openapi.json` answers the committed served document byte for byte (`services/core/src/http/surface.ts`).

Each operation of the declaration names in `x-gb-unit` the unit of the product it belongs to, from which the served documents are
projected (`packages/surface/src/served.ts`), and in `method` and `path` where it stands. These are the declaration's own: the emitter
writes none of them among an operation's members (`DECLARATIONS_OWN` in `packages/surface/src/emission.ts`), and gate 16 refuses an
`x-gb-unit` that is absent from the declaration, or present in a document.

- **Every operation and every refusal says its next step.** Gate 16 refuses an operation with no `x-gb-round-trips` or
  `x-gb-next-step`, a text of white space counting as none (`saysSomething` in `packages/surface/src/jsonSchema.ts`), and the clients'
  generator refuses an operation with no next step. Each code of `PROBLEMS`, each code a client makes alone (`CLIENT_PROBLEMS`), each
  cause of an SDK's own refusal (`CLIENT_STEPS`) and each refusal of MCP's protocol (`MCP_REFUSALS`) carries a step
  (`packages/surface/src/problems.ts`). Gate 16 refuses an entry with no step, a client's own code that also travels on the wire, and a
  problem code that no operation and no common response declares (`checkRefusalSteps`, `checkAnswered`). At run time the core answers
  500 `internal` for a route's refusal that is not exactly its code's problem, step included (`isTableProblem` in
  `services/core/src/http/server.ts`). A new refusal is an entry of `problems.ts` with its step, declared in `x-gb-errors` by the
  operations that answer it.
- **A secret is marked on its own string schema.** A `$ref` admits a `description` beside it and nothing else (`jsonSchema.ts`), and
  the walks of the secrets, gate 16's and the CLI probe's, read `x-gb-secret` on the node a `$ref` names, never beside it.
- **No property is named `__proto__`.** zod's `toJSONSchema` writes that name among the `properties`, and its parse never reads it: a body
  that leaves out a required one, or gives it a value of another type, passes the route's schema, and what it gave is dropped. Neither
  gate 16 nor the CLI's probe sees it.
- **A union that names one component twice doubles the gate's work.** The walks whose answer depends on the way to a node --
  `secretWalk`, `branches` and `singleValue` in `tools/surface/rules.ts`, and `alternativesOf` in `tools/surface/cliProbe.ts` -- read a
  component once on each way to it, ending only at a `$ref` already followed on that way, and memoise nothing. Unions that each name
  one component twice, nested n deep, cost 2^n visits: such a declaration runs the gate long and times it out, never passes.
- **A component is embedded as it is, or with a note (`annotatedRef`).** One given a bound of the place's own, as `Component.max(9)`, is
  written with that bound beside the component's `$ref`, which gate 16 refuses: such a place writes its own schema.

### Gate 17: the last release

[What a release may change](releases.md) is the policy, and [its section on the gate](releases.md#the-gate) says which release is the last,
what each verdict means and what each refusal asks. `./tools/check-compare` is the gate: it needs the last release's tag behind the head,
and `GENESYSBRAIN_PYTHON`, without which it refuses, half a reading being none. Its files, in `tools/compare/`:

- `check.ts` runs it on a tree, and says what passed and how many answers were read.
- `release.ts` reads which release the tree is on its way to, which is the last, what the changelog tells and what a person accepted
  (`accepted.json`), and takes the last release's `package.json` and `packages/` out of git into a temporary folder.
- `documents.ts` and `schemas.ts` compare the four public documents, and give each difference its rule in `rules.ts`, where its verdict
  stands. A schema is read by its side, a request's or an answer's, once for each: the same difference is worth two things there. A part no
  rule reads is said to have changed, for a person to read, and never passes in silence. A trial at random, the same at each run
  (`random.test.ts`), holds the comparison to the validator the SDKs carry.
- `answers.ts` makes the answers from the tree's core document: each operation's least one, and one for every member, value and form it may
  hold, and for every length and number, at its bound or past any; a text that has a `pattern` is written from it alone (`texts.ts`, which
  the comparison asks too whether a later pattern takes what the earlier did). What the masker renders of an encrypted answer it does not
  write.
- `readers.ts` and `read.py` hand the answers to the last release's two SDKs, through their public clients, as the core would answer.
- `gate.ts` holds the findings to the policy, and the two halves to each other.

## The generated files

What a generator writes is committed with its source, and the table says what holds each copy. A copy held byte for byte is one its
generator writes again from the committed sources, the file itself among them for the anchor's vectors and the tests' table. Not every
generator gives the same bytes twice: `table.ts time` measures the files it times, and the anchor's and the client's vectors' writers
mint new keys and randomized signatures for what the file does not hold (below).

| Files | Made by | Held by |
| --- | --- | --- |
| `index/*.jsonl` | `./tools/codemap-generate` | gate 4 |
| `services/core/db/ddl.sql`, `services/core/db/grants.sql`, `services/core/db/type_contract_ok.sql`, `services/core/src/catalog/contractFault.ts`, `tools/db/type-contract-vectors.sql` | `./tools/emit-ddl` | gate 15 |
| The seven documents of `packages/surface/emitted/` | `./tools/emit-surface` | gate 16 |
| `packages/sdk/src/generated.ts`, `packages/sdk/src/generatedCommands.ts`, `packages/anchor/python/genesysbrain/generated.py` | `./tools/emit-clients`, from the emissions and what each call asks of a key | `tools/clients/generated.test.ts` |
| `packages/sdk/src/accountGenerated.ts`, `packages/anchor/python/genesysbrain/account_generated.py` | `./tools/emit-clients`, from the account service's document, `packages/sdk/account-api.v1.json` | `tools/clients/generated.test.ts` |
| the Python project's `version`, in `packages/anchor/python/pyproject.toml` and its `uv.lock` | `./tools/emit-clients`, from the release | `tools/clients/generated.test.ts`, `tools/clients/release.test.ts` |
| `tools/tests/durations.json` | `./tools/node tools/tests/table.ts time`, `draw` or `add` | `tools/tests/shards.test.ts` |
| `packages/sdk/vectors.json` | `./tools/node tools/clients/vectors.ts` | `tools/clients/sdkVectors.test.ts`, byte for byte |
| `packages/anchor/vectors.json` | `./tools/node packages/anchor/src/testing/vectors.ts` | `packages/anchor/src/vectors.test.ts`, byte for byte |
| `packages/client/vectors.json` | `./tools/node packages/client/src/testing/vectors.ts` | no lesson compares it with its writer; both clients pass every vector |
| `services/masker/src/codec/vectors.json` | `./tools/node services/masker/src/codec/testing/vectors.ts` | `services/masker/src/codec/gbc1.test.ts`, byte for byte |
| `services/masker/src/detectors/cldrTables.ts` | `./tools/node tools/cldr/tables.ts` | `services/masker/src/detectors/compactScales.test.ts`, against the runtime |
| `services/masker/src/testing/gold/pinned.json` and the detection set's pinned outcomes | `services/masker/src/testing/gold/run.ts --record <dir>`, on the real model | the `real-model` job |
| The NER model's own data | below | below |
| `tools/identity-bench/base.json`, `tools/identity-bench/sequences.base.json`, `tools/identity-bench/sequences.judge.json` | the identity bench, by hand, on the real runtimes | its verdict and `tools/identity-bench/sequences.test.ts` |

`./tools/emit-clients` (`tools/clients/generate.ts`) reads `openapi-served.json`, `cli.json` and `mcp.json`, the problem table and what each
call asks of a key (`KEY_OPERATION_OF`, `packages/kernel-authorization`), so it runs after `./tools/emit-surface`. The account service's
document is its operator's own, pinned whole and never edited here: a newer one replaces it, and the generator refuses a shape it does
not know (`tools/clients/account.ts`). A change of the DDL or the grants also needs its step, as [the data](data.md) says.

**The release** is written in one place, `version` in `package.json`, which `package-lock.json` repeats: three numbers, and `-dev` after
them between two releases. `packages/surface/src/release.ts` reads it for the documents' `info.version`; from the served one the clients'
tables take it, and from them both SDKs (`RELEASE`), the CLI and the local MCP server; the hosted one takes it from the edge's document; the
Python project holds it in PEP 440's form, `1.0.1.dev0`, which its package takes, and the TypeScript SDK's package takes `package.json`'s. A
new number is written there and in the lock, then `./tools/emit-surface` and `./tools/emit-clients` are run; `tools/clients/release.test.ts`
refuses a place that holds another, and `./tools/release-packages` a package that says another.

**The clients' tables hold the answers' schemas twice.** `SCHEMAS` is the surface's own, closed, which a request is held to and the views
print. `READ_SCHEMAS` is what an answer and a refusal are held to: the same components opened (`packages/surface/src/opened.ts`), so that a
later release may add to an answer and no client stops: no list of values, no constant, no bound and no closed object; the types, the
required members and the texts' patterns kept; of a union, what every form asks. Two patterns that are a list written as a form, an
identity's tag and a row's writer, are read by a wider one (`packages/surface/src/widerForms.ts`). The output schemas of the MCP's tools
are opened the same way, what is known listed beside.

### The DDL and the type contract

`./tools/emit-ddl` (`tools/ddl/emit.ts`) writes five files, and none is edited by hand. Two come from the schema in
`services/core/src/schema/`: `ddl.sql` and `grants.sql`. Three come from the rule of a type's contract
(`services/core/src/catalog/contractRule.ts`) and its vectors (`services/core/src/catalog/contract-vectors.json`): the SQL function
`core.type_contract_ok`, which `record_types_contract_chk` calls; the TypeScript validator that the ingest's schema step
(`services/core/src/ingest/document/schemaStep.ts`) and `declareType` (`services/core/src/http/typeRoutes.ts`) call in memory; and the
vectors as rows. After any change to the schema, the rule or the vectors, run it and commit the five. Gate 13 calls the function on every
vector, and `services/core/src/catalog/contractRule.test.ts` runs the validator on the same set. `./tools/emit-ddl` runs gate 15's
escapes check first (`tools/ddl/escapes.ts`), and writes nothing where it refuses.

### Vectors written with neither client

Each vectors file is written by a script that uses neither client, so that no client is its own judge: every byte comes from
`node:crypto` and the canonical JSON, and a client's mistake is not cancelled by the writer. ECDSA signatures are randomized, so the
anchor's and the client's writers keep the file's keys and signatures while the signed bytes stay the same, and `--fresh` mints new
keys and signs every case anew: write them again without it unless new keys and signatures are meant. The SDK vectors' writer reads
the generated table (`PROBLEMS`, `SCHEMAS`), so a change of the table can change its output.
`tools/clients/sdkVectors.test.ts` and `packages/anchor/python/sdk_test.py` both read every case, so a change on one side alone is red on
that side; `packages/sdk/account-vectors.json`, written by hand, holds the account service's calls and signed messages the same way, read by
`tools/clients/accountClient.test.ts` and `sdk_test.py`. The client's vectors run through `packages/client/src/vectors.test.ts` and its Python twin,
`packages/anchor/python/client_vectors_test.py`. What each format is, is in [the formats](formats.md).

### The NER model's own data

The NER model is pinned by its revision and by each file's sha256 (`services/masker/ner-runtime/model.json`, held equal to `NER_MODEL`
in `services/masker/src/ner/model.ts`). The masker counts the model's tokens itself (`services/masker/src/ner/tokens.ts`): exactly for a
word that is ASCII once lowercased, over `pieces.txt`, and never fewer than the model for any other word. Three files hold this model's
own data, and a new revision makes each again:

| File | Made by | Held by |
| --- | --- | --- |
| `services/masker/src/ner/pieces.txt` | `python -I services/masker/ner-runtime/pieces.py <weights dir> <model.json> <out>`, from the manifest's `tokenizer.json`; the script writes the model's name and revision, both written in the script itself, into the file's header | its sha256 in `TOKENIZER_PIECES_FILE` (`tools/english/check.ts`), which admits it to gate 8 |
| `services/masker/src/ner/testing/tokens.recorded.json` | `services/masker/ner-runtime/tokens_record.py`, on the runtime's own interpreter, over the texts of `tokenTexts.ts` | `services/masker/src/ner/tokens.test.ts` |
| `services/masker/src/pipeline/testing/phones.recorded.json` | no script of the repository: the real model's answers, recorded by window | `services/masker/src/pipeline/phones.recorded.test.ts`, which checks the revision and replays the file through `recordedNer.ts`, which refuses a window it lacks |

The revision is written in `tools/gold/weights.test.ts` too.

## The lessons and their runner

A suite is a file whose name ends in `.test.ts` under `services/`, `packages/`, `apps/` or `tools/` (`SUITE` in `tools/tests/files.ts`).
The roots are walked on disk, so a file just written runs before it is added, and anything named like a suite that is not a file or a
link to one refuses the run. Gate 2's `no-import-of-a-suite` and `testing-only-in-suites` read a suite the same way: among the modules
gate 2 cruises, only a suite imports a suite, and only a suite or a `testing/` module imports a `testing/` module, as
[the repository](repository.md#suites-and-devdependencies) says. Two readers take more. The index's `is_test` (`TEST_FILE_RE` in
`tools/indexer/modules.ts`) also takes `.spec.*` and the other module endings, and gate 2's `not-to-dev-dep` exempts `.spec.ts` beside
`.test.ts`: a `.spec.ts` counts as a suite for those two and never runs. No module of the tree is `.tsx`. Gate 14's scan
(`tools/additive/check.ts`), the runner and the walks of `services/core/src/ingest/noTokenAuthorization.test.ts`,
`services/core/src/repositories/jsonbAsStored.test.ts` and `packages/auth-server/src/providerAgnosticPort.test.ts` read `.ts` alone: a
first `.tsx` module would pass them unread, and a `.test.tsx` would never run.

Some datasets are kept privately, not in the public repository -- the detection set's held-out part, and texts taken from outside --:
`tools/privateDatasets.txt` lists their paths, and a tree holds all of them, as the private repository does, or none, as its public
snapshot does (`tools/privateDatasets.ts`, its lesson red on a tree that holds some and not others). A lesson reads one through
`closedRead` (`services/masker/src/testing/detection/closedRead.ts`), skipped without it, saying so, and every lesson that needs none
runs. The snapshot is one commit with no parent: a lesson that reads a commit of the private repository's history is skipped there
(`historyLeftOut`), and runs wherever the tree holds the private datasets.

`tools/tests/run.ts` runs the files under `node --test`, in a process group of its own. Every test without a bound of its own gets
`TEST_TIMEOUT_MS`, 300 s (`--test-timeout`). Each file's process gets 4 GB of heap on `node --test`'s command line (`HEAP_ARGUMENT`), a
suite's child takes its file's heap (`tools/indexer/testing/child.ts`), and `NODE_OPTIONS` keeps the guard's preload alone. Each rule
below has its lesson in `tools/tests/run.test.ts`.

- **The bound of a file.** A file still running `FILE_BOUND_S`, 360 s, after its start stops the run, red, the file named;
  `GENESYSBRAIN_TEST_FILE_BOUND_S` sets another bound. The run's process group is sent `SIGTERM`, then `SIGKILL` `GRACE_MS`, 5 s, later.
- **The account.** Every file starts and ends once, runs a test of its own -- any test, or a suite skipped or a todo on purpose, but not
  an ordinary suite, which only holds tests -- and completes every test it queued, and the files' counts add up to the run's. Each test
  counts for the file whose process runs it, whatever module declared it. Otherwise the run is red, naming the file. The account goes to
  `GENESYSBRAIN_TEST_REPORT`, removed first, so a run that ends without writing one leaves none behind.
- **No process outside the group.** Before any test runs, `tools/tests/processes.ts` reads every test file and each module of the
  repository it reaches by a literal import. It refuses, by module, line and column, a `detached` member that is not the literal
  `false`, a call or property named `setsid`, `setpgid` or `setpgrp`, and a word of `tools/tests/processes.jsonl` in a string or a
  template (`pg_ctl`, `docker`, `tmux`, `systemd-run`, `set -m` and the others). The runner's own spawn of `node --test` is the one
  exception. The check reads a convention: a computed key, a command held in a variable or a script started by its path passes it.
- **What is left.** What is still in the group once `node --test` ends gets `LINGER_MS`, 2 s, to end; then it is named and killed, and
  the run is red. On the CI, the step "no process of the tests left" after each shard reads `/proc` for a process still carrying
  `GENESYSBRAIN_TEST_PROCESS`, the mark the runner puts in the tests' environment (`PROCESS_MARK`), names and ends it, and is red. A
  process started with an environment of its own carries no mark.
- **The files that hold the tree.** The indexer's suites hold a program and its checker over the whole tree in their process. The files
  of `TREE_FILES` run first, `TREE_AT_ONCE` (two) at once at most, then the rest. A new suite that holds the tree goes into that list:
  `tools/tests/shards.test.ts` holds it to the importers of `driftSandbox.ts` and `usageSandbox.ts`, and `tools/script.test.ts`.
- **A signal's window.** The runner spawns `node --test` and installs its signal handlers after: a signal that comes between the two ends
  the runner and leaves `node --test` and its files running.

A run ended by a signal -- an interrupt, a terminate, a timeout's kill -- leaves the indexer suites' copies of the tree in the system's
temporary folder, as `codemap-check-indexed-*`, `codemap-check-*`, `codemap-usage-*` and `symbols-*`. The drift suites' shared indexed
copy is removed when their process exits (`tools/indexer/testing/driftSandbox.ts`), every other copy in its test's `finally`, neither on
a signal: remove them by hand. Its scratch databases stay too, and the next run refuses the cluster until they are dropped.

## Writing a lesson

- **Every wait has an end.** A test that makes the code wait -- for a slot, a lock, a signal, a timer or the server -- carries a timeout
  of its own, and lets go of what it holds in `t.after`: a lock released, a client, relay, peer or harness closed, a poll stopped. A
  child process a test starts carries its own timeout too, as a test's timeout cannot end a synchronous call (`CHILD_MS` in
  `tools/indexer/testing/child.ts`). Behind them stand `TEST_TIMEOUT_MS` and the bound of a file: a wait with no end is a red that names
  its test, never a run that hangs.
- **Hooks run in their order.** Node runs a test's `after` hooks in the order they are registered. The statement-log tests of
  `services/core/src/worker/ingestWorker.test.ts` add the relay's close before the worker's and its pool's: a pool connection still
  reading the array types through the relay is then refused, and the driver's unhandled rejection, `connect ECONNREFUSED`, fails the
  running test. It is rare, and closing the relay last removes it.
- **A cost reads CPU time.** A test that bounds a cost reads the process's CPU time, user and system (`process.cpuUsage()`). It never
  reads the wall clock, which a loaded machine decides, nor a thread's own CPU time, which Linux brings up to date only at the
  scheduler's events, so a short call reads 0 on the CI's runners. The masker's suites use `services/masker/src/testing/cost.ts`; the
  core's, and those of the tools that read its schema's SQL, use `services/core/src/testing/cost.ts` (`spentSince`), because gate 2's
  `core-reaches-no-masker` keeps the core's suites from every module of the masker. The masker's helper takes the least of `ROUNDS`
  (seven) rounds, each reading at least `READING_MS` of calls. A cost is linear when four times the input costs under `LINEAR_RATIO`
  (eight) times as much, and a ratio past its limit is read once more before the test fails. A clock that does not move fails the test:
  nothing read over `STILL_CALLS` calls, or a least reading under `FLOOR_MS`. A load still reaches the process's time, so the margins
  are measured, never promised.
- **A request's cost is pinned.** Lessons pin a request's database statements and round trips, and its calls to the masker and the
  model. They read the server's own statement log through a relay (`services/core/src/repositories/testing/statementLog.ts`) and count
  round trips on the socket (`services/core/src/repositories/testing/heldRelay.ts`), warm, through the real boundary: the sealed
  ingest's in `tools/sealed/sealedIngest.test.ts`, the administration's writes in `services/core/src/http/keyCounts.test.ts`. A change
  that adds a statement, a round trip or a call to a request turns its lesson red: what a request needs travels in the statements it
  already makes.
- **SQL text stays in the data layer.** Gate 2 confines imports, not where a statement is built: `orm-only-in-the-data-layer` keeps
  drizzle-orm to a service's schema and repositories and `packages/db`, and `no-raw-sql-outside-repositories` keeps the driver (`pg`,
  `postgres`) to the repositories and `packages/db` (`.dependency-cruiser.cjs`). No rule keeps the core's own imports of `packages/db`,
  which wraps the driver, to its repositories, and a module elsewhere handed a client can still send a statement.
  `services/core/src/repositories/coreMemoriesInSqlText.test.ts` holds every module under `services/`, `packages/` and
  `apps/` but a suite to reach `core.memories` and the stores of the ingest by document (`TABLES`) through their table symbols, never in
  SQL text, and refuses a module under the roots the index walks in an ending it does not read (`READS`). It leaves green what the
  comment above its main test lists, among them a name assembled from strings or built at run time, one written as a regular
  expression, one left unqualified under a `search_path` holding `core`, and text read as data. The writer census
  (`tools/census/writerCensus.test.ts`) reads every file under `services/`, `packages/`, `apps/` and `tools/` for each write of a row of
  identities, of values or of a document's text, and is red on a writer it does not declare with the barrier that holds it against the
  person's erasure. Gate 13's census of statements reads the core's repositories alone (`REPOSITORIES` in `tools/db/sql-census.ts`).
- **Ties belong to the index.** The search's cuts that take their places by a `LIMIT` on an index's scan keep tied rows in that scan's
  order, which no statement determines: a Space's lexical branch, by its score, and its HNSW branch, by the distance
  (`services/core/src/repositories/passageSearch.ts`), and the records' nearest (`services/core/src/repositories/storeReads.ts`). A
  Space's exact order, the fused places and the answer's places break ties by the row's address. A lesson names no row such a cut picks
  among ties: its control holds only what the order determines, as `passageSearch.test.ts` does.
- **Scratch databases.** A suite that needs a database calls `createScratchDatabase`
  (`services/core/src/repositories/testing/scratchDatabase.ts`): a database of its own, named
  `genesysbrain_repository_test_<pid>_<hex>`, the delivered `ddl.sql` installed, dropped on the way out. Its guard refuses a cluster
  holding anything `initdb` did not make, but a scratch database whose process still runs. It reads the cluster's catalogue, then asks
  whether each scratch database's process is alive. Where it finds something foreign it does both once more, and the second time alone
  decides (`foreignIn`): in a run of several files at once, a suite may have dropped its database and ended between the two.
- **A port nothing answers.** The lessons' doubles listen on port 0 and hold their port while a lesson asks them. A port that nothing
  answers is one held by a connection its closed listener accepted (`tools/watch/testing/closedPort.ts`): Linux gives it to no socket
  that asks for any port, but macOS lets a bind with `SO_REUSEADDR` take it, so a process that binds it while the lesson runs answers in
  place of the refusal the lesson reads. A sidecar or a status listener that binds the port it is given is handed one the loopback had
  free a moment before (`freePort` in `tools/watch/main.test.ts` and `tools/copies/main.test.ts`): a process that binds it first ends
  that start.
- **A sealed suite's wait races its work.** In `tools/sealed/`, a wait for a door, a pass, a row taken or an answer races the work that
  is to reach it (`reachedBy` in `services/core/src/repositories/testing/stageWorld.ts`), so that work that ends first fails the lesson
  at once instead of holding it to its bound. `tools/census/heldArrivals.test.ts` finds every other wait of those suites on what came
  before it, by the compiler's parser, and holds it to `DECLARED`, by module, each with why: one more is red until it races its work or
  is declared. The census reads `tools/sealed/` alone. Elsewhere, a lesson that awaits a relay's hold bare (`nextHeld()`) waits to its
  bound where its work fails before its statement reaches the relay.
- **Two maps of values.** The non-interference lessons of the computation and of the agent's loop (`tools/sealed/private.test.ts`,
  `tools/sealed/privatePlan.test.ts`, `tools/sealed/agentInterference.test.ts`) run each case on two maps from
  `tools/sealed/testing/otherValues.ts`: the same tags and counters, each write's pieces as many and as long, the amounts other values.
  They vary amounts alone: a name's surface and an address's or a date's value stay as stored, so a reply that tells one of them goes
  unseen there. Names' surfaces and values' lengths are varied by `tools/sealed/searchAnswer.test.ts`, and a computation's public counts
  by `tools/sealed/computeBound.test.ts`. They compare bytes, never times.
- **Two worlds.** `tools/sealed/testing/twoWorlds.ts` compares two worlds that differ only in their values, as the core could tell them
  apart. It pairs each world's tag ids with the other's by the order the texts write them, and reads a list both worlds write sorted as
  a set, its order the ids' own (`pairedOtherwise`): a list that happens to ascend in both worlds is read as a set too, and a change of
  its order there can pass. An order the product takes from ids -- the ties of `readViewVocabulary`
  (`services/core/src/repositories/vocabularySummary.ts`), a class's root, its smallest id (`packages/identity-classes/src/classes.ts`)
  -- follows each world's own ids, so it can part the worlds under another seed than the lessons'.
- **A key the masker never holds.** `gbkey/1` certifies two P-256 uses (`USES` in `packages/anchor/src/gbkey.ts`), and the masker holds
  no key of another curve. `tools/custody/maskerKeys.test.ts` counts, in every tracked file but those `LEFT_OUT` names, the lines that
  name the curve the masker refuses (`KIND`): a file with such lines is red unless `DECLARED` lists it with its count, so a document
  added or changed with one is red until its count is declared. A file `LEFT_OUT` names must stay tracked.
- **The deployment's manifests.** No machine of the CI has kustomize or a cluster. The lessons of `deploy/` (`tools/deploy/*.test.ts`)
  put its components together themselves, in the part of kustomize's rules those components use -- a component's resources and
  components, its JSON patches, strategic merges and deletions, its replacements -- and refuse anything else
  (`tools/deploy/testing/manifests.ts`, reading YAML with `tools/copies/yaml.ts`). A rule of kustomize's read wrong there shows at the
  next `kubectl apply -k`.
- **`python3` from the `PATH`.** `services/masker/src/custody/gbwrap.test.ts` checks `gbwrap/1` against a second implementation,
  `services/masker/src/custody/testing/gbwrap_oracle.py`, standard library only, run with `python3 -I` from the `PATH` through the
  tests' guard. It is the one lesson that does: a machine with no `python3` fails it, and the CI's runner has one.

## Lessons on a loaded machine

A few lessons read a time or a ratio of CPU time, which a machine loaded past its cores still reaches. Each passes when run alone at
rest. Red under such a load, it is run again alone at rest before it is read as a regression; red at rest, it is one.

| Lesson | What a load does to it |
| --- | --- |
| `services/core/src/http/lingeringClose.test.ts`, "a client that sends nothing more and keeps its side open is closed when LINGER_MS pass" | it must finish within its own 60 s (`WAITS`), and can time out |
| `services/masker/src/pipeline/cost.test.ts`, "the propagation reads a text's runs once" | the ratio of CPU time can pass `LINEAR_RATIO` |
| `services/masker/src/testing/cost.test.ts`, "a call that is awaited is read by the same count" | the square's ratio can stay under `LINEAR_RATIO`, and the lesson goes red with a missing rejection |
| `services/masker/src/detectors/separators.test.ts`, and any lesson on `services/masker/src/testing/cost.ts` | a length's cost can pass eight times its quarter's |
| `tools/tests/run.test.ts`, "a run signalled from outside while a file deaf to SIGTERM runs" | the cut file is named only where `node --test` reported its start before the signal, and the killed file can still be listed by the lesson's `ps` |

## The shards and the tests' times

The `tests` job runs the test files in shards that run at once. Their number is written in one place, the `shard` matrix of that job in
`.github/workflows/ci.yml`. Each shard reads its total as `strategy.job-total`, and `tools/tests/summary.test.ts` holds the matrix to
its literal list. A shard's files are drawn from `tools/tests/durations.json` by `planned` in `tools/tests/shards.ts`: each file,
longest first and then by path, goes to the least loaded shard, the lower one on a tie, so every shard draws the same partition from
the same checkout. A file the table does not hold is refused, never given a mean.

`tools/tests/shards.test.ts` holds the plan to the job. Every shard, with the setup and teardown the table holds, ends `MARGIN_S`, two
minutes, inside the job's `timeout-minutes`: the lesson reads the limit and the count of shards off the workflow (`testsJob`), and the
margin is its own constant. Every file plans inside its share of the bound of a file: `FILE_BOUND_S` less the same part of it the
margin keeps of the job's limit (`fileShare`). When the suite outgrows the margin, the next step is one more shard, the matrix and the
summary's lesson changed together; a file past its share is split.

Each file's time in the table is drawn by `tools/tests/table.ts` from the runner's own runs, `tools/tests/runner-runs.jsonl`, a job a
line. A job's speed is set against the median AMD EPYC 7763 job's, and the slowest speed seen is the table's machine. A file's time is
that speed times the median of its last 3 measures at the code the tree holds; setup and teardown are the most seen, setup with
`OWN_SETUP_S` added. A time follows a file's code: its key is a digest of the file's tokens as the compiler's parser reads them
(`codeOf`), so a comment or a layout change asks nothing. A new file, or one whose code changed, has no time until one is given it, and
a sharded run refuses it, `tools/tests/shards.test.ts` red with its name. A file the runner stopped at the bound of a file, at the
tree's code, is refused until it is split.

| Command | What it does |
| --- | --- |
| `./tools/node tools/tests/table.ts time [<main>]` | Times each file that asks one, against `origin/main` unless named, and writes the table as each is made. A file whose code at that commit the runs measured runs here and at that code in turn, `ROUNDS` times each, in a git worktree of it, and takes the runs' time there times the ratio, never less. Any other file, new or changed, runs `ROUNDS` times beside its `NEIGHBOURS` by name, each timed once, and takes their median ratio of table over here. A file that runs red is given no time. |
| `./tools/node tools/tests/table.ts draw` | Writes the table again from the runs, byte for byte, as `tools/tests/shards.test.ts` checks |
| `./tools/node tools/tests/table.ts add <run> <accounts' directory> <jobs' JSON>` | Adds a run of the runner's, from its shards' accounts and its jobs' JSON; a run the file holds is refused |

Run `time` in the environment `./tools/ci` runs in (a cluster in `DATABASE_URL`, `TZ=UTC`), and commit the table it writes. While it
runs, the suites it starts read the files it has yet to time at a provisional time (`GENESYSBRAIN_TABLE_TIMING`). The CI keeps each
shard's account for 30 days, so a run can be added later.

## The CI's jobs

A push to any branch starts a run of `.github/workflows/ci.yml`, and nothing else does; no tag starts anything. The repository's other
workflows are [the weekly look at what is pinned](#what-is-pinned-and-looked-at) and the run, started by hand, that makes [a release's
packages](#a-releases-packages). A newer push to a ref cancels the run before it: the concurrency group is
`ci-${{ github.ref }}`. GitHub reads a group's name in any case, so two refs whose names differ only in a letter's case share one group, and
a push to either cancels the other's run.

| Job | Bound | What it runs |
| --- | --- | --- |
| `gates-only` | 10 minutes | `./tools/ci` with `GENESYSBRAIN_CI_SHARD=gates`, after the anchor's environment is made; `GENESYSBRAIN_PSQL` names the psql 17 it installs |
| `tests` | 19 minutes a shard | `./tools/ci` with `GENESYSBRAIN_CI_SHARD` set to the shard and the matrix's total; every shard runs to its end (`fail-fast: false`) |
| `real-model` | 30 minutes | the gold sets through the real NER model, where the change asks it |
| `idp-live` | 15 minutes | the live identity provider's oracle, where the change asks it |
| `python-sdk` | 10 minutes | `./tools/ci` with `GENESYSBRAIN_CI_SHARD=python`, after the anchor's environment and `./tools/sdk-pythons`' are made |
| `summary` | 10 minutes | the run's verdict, the check to wait for before a merge (which checks `main` requires is its administrator's setting on GitHub, in no file of the repository); it needs the five others and runs whatever they did (`always()`) |

Every job runs on `ubuntu-24.04`, one family, so a move of the runner is made on purpose. Each checks out the whole history and installs
Node 24.24.0. Each installs the lock with `npm ci` but two: `idp-live` installs it only where its oracle must run, and `summary` runs
`tools/tests/summary.ts` with none installed. The jobs that run a part of `./tools/ci` have a Postgres service of their own, the pinned
image on port 54329, into which `sh tools/db/textsearch.sh container <id> <folder>` puts pg_textsearch, the build kept in that folder or a
new one, and preloads it. The shards keep the runner's own `psql`, 16. `GENESYSBRAIN_TEST_CONCURRENCY` is 1 for the whole workflow. uv is
pinned to one version, its archive checked against its sha256, and every action to a major written for Node 24 (`NODE_24_FROM` in
`tools/tests/summary.test.ts`). The same lesson file holds the triggers, the group, the jobs' keys, the summary's needs, its download
pattern, the uploads, and what the weekly workflow may do.

### What a run fetches

Every job: Node, by its action. Those that install the lock: npm's packages, each held to its integrity. Those with a Postgres: its image,
by its digest, and, unless a build of pg_textsearch is kept, what it is built of: its archive, the server's headers and libpq's, each held
to its sha256, and a compiler, from Debian's own mirrors. Those that run Python: uv's archive, held to its sha256, a Python, and the locks'
wheels, held to theirs. The gates' job: `psql` 17, from PostgreSQL's own repository. And where the change asks for their jobs, the models'
weights, each file held to `model.json`, and Keycloak's image, by its digest.

What `curl` fetches (uv's archive; pg_textsearch's, with the two packages of headers; in the pooler's image, PgBouncer's) is tried again
after a connection refused, cut or reset, and after a server that says it is busy, each wait twice the one before, for some two minutes. A
server that takes the connection and goes silent, in the handshake, before its first byte or after some, is given up after thirty seconds
and tried again, within the same two minutes or so; a line that is slow, and still brings something, is not cut. An answer that will not
change is taken once: a 404, or another file under the same name, is told by its digest, and stops the build at once.

**One build of pg_textsearch is kept** by the runner's cache, under the name that `sh tools/db/textsearch.sh key <id>` prints: the
architecture, the image's id, the script's own sha256. The compiler and the other tools are not in it: they are what Debian's mirrors gave
on the day it was built, and a newer one is no reason to build again. A job that finds it installs it in its service's container, held first
to the sha256 written when it was built; one that is not that file is said, and built again. Where the cache holds none, every job builds
its own, waiting for no other, and `gates-only` alone keeps what it built: so a change of the script or of the image costs a run that
builds, and nothing else is to be done. A branch finds `main`'s build and its own, not another branch's, and GitHub lets one go that no run
has read for a week. The shards' plan counts a job that builds. No run that finds it shows that what it is made of is still at its address,
nor that it compiles today: so [before a release](releases.md#the-checks) it is built once with nothing kept.

### The summary

`summary` downloads every artifact of its own attempt (`*-attempt-${{ github.run_attempt }}`) and runs `tools/tests/summary.ts`. It is
red unless:

- every job it needs succeeded, by GitHub's own result (`GENESYSBRAIN_CI_NEEDS`);
- every shard left an account, made by this commit, run and attempt (`tools/tests/made.ts`), the accounts agreeing on the number of
  shards and each naming its own;
- every test file on disk ran in exactly one shard, and no shard is red;
- the real model's and the identity provider's jobs did what the change requires, read again from their accounts
  (`tools/gold/account.ts`, `tools/idp/account.ts`), never from the jobs' word;
- the `python` part ran every suite green, none skipped (`pythonVerdict`).

It reads its own attempt's accounts alone (`notRunAgain`), so a re-run of some jobs is refused: re-run the whole run, with GitHub's
"Re-run all jobs".

### The real model's job

`real-model` reads the change first (`tools/gold/scope.ts`): a push to `main` from the commit `main` held before; a push to another
branch from its merge bases with `refs/remotes/origin/main`, its whole change into `main`. What it cannot read runs the sets. The sets
run on a change to the masker's reachable closure (the one gate 2's law reads, `tools/boundaries.test.ts`), to anything under
`services/masker/` or `packages/gbtag/`, or to the job's own files.

Then it makes the NER's and the judge's runtimes from their locks, and runs three Python suites, a step each, on its runtime's
interpreter through `tools/tests/confinement.py`: `services/masker/ner-runtime/server_test.py`,
`services/masker/judge-runtime/server_test.py` and `tools/gold/real_model_test.py`. It fetches the weights at the pinned revision, each
file checked against `model.json` (`tools/gold/weights.ts`), and runs every set `tools/gold/sets.ts` lists through the real `mask()`
(`tools/gold/real-model.sh`, `services/masker/src/testing/gold/run.ts`): the gold set and the detection set's dev and held-out parts.
Its exit is 0 when every outcome is as pinned, 1 when one changed, and 2 when a set could not run. The held-out part is a private dataset:
on the public snapshot, which leaves it out, the job runs the other two and says so, and the summary requires those two alone.

- After a run of `main` cancelled, or one that left the sets red, a push to `main` that touches nothing of the masker runs no set and is
  green. On a branch that touches the masker, every push runs them. A branch stacked on another, or one whose masker change `main` took
  squashed, reads more than its own commits and runs the sets where those touch the masker: minutes of the job, never a change unread.
- The shards hold none of the runtimes' Python, and `./tools/ci` runs none of these three suites: by hand, run one as
  `python -I tools/tests/confinement.py <file>` on any Python 3.11. `tools/tests/summary.test.ts` is red where the workflow loses one of
  their steps.
- For each set, the job's line names up to 20 changed cases by their ids, the held-out part's included, and its account and artifact
  record which cases changed. The held-out part measures a change blind only for whoever tunes the masker reading its counts alone,
  never the log, the account or the artifact.
- The gold set (`services/masker/src/testing/gold/`) pins each case's outcome per entity and control (`score.ts`): whether the entity is
  masked, in part or in clear, the set of its tags' types, and whether a span joins it to another. An entity cut into two tags of one
  type scores as one tag does, so a cut shows only where the two types differ; the detectors' separators suite holds that class.
- The gold set does not pin spans over words that are neither entity nor control (`pinsSpurious: false` in `tools/gold/sets.ts`), so a
  new such span changes no outcome. The detection set pins those spans' types, never their places: neither set sees a span over an
  entity that grows over the word beside it, nor a span over no entity that grows or moves.

### The live identity provider's job

The session's suites run in every shard against the provider double (`services/core/src/session/testing/identityProvider.ts`), which
`services/core/src/session/providerScenarios.test.ts` holds to the table of `tools/idp/scenarios.ts`. `idp-live` runs that table on a
live instance. It decides first, with no dependency installed, whether the oracle must run (`tools/idp/scope.ts`): on a change to a
module `tools/idp/apply.ts` or `tools/idp/oracle.ts` reaches through any module between, to anything under `tools/idp/`, to the
workflow, to `tools/node`, to what npm reads at the root, or to a `package.json` between a module and the root. Then it starts Keycloak
26.8.4, its image pinned by digest, on a store of its own and a TEST authority it makes and deletes, applies the realm and its time
realm twice, and runs the oracle. `summary` takes the decision again from the job's account (`tools/idp/account.ts`): red unless the
whole table ran, its time scenarios among them, every result agreeing, on a change that requires it.

The same oracle runs on a TEST instance of one's own: Keycloak 26.8.4, the version of the image the CI pins (`IDP_IMAGE` in
`.github/workflows/ci.yml`), from `keycloak-26.8.4.tar.gz` of its GitHub release, on a Java 21 runtime.

Its store is a Postgres cluster of its own, never the one the gates run on, which the checks would refuse after. It serves https alone,
as the port refuses any other scheme: a TEST authority and a certificate for `127.0.0.1` are made locally and never committed
(`.gitignore` keeps `*.pem` and `*.key` out), and Node trusts the authority through `NODE_EXTRA_CA_CERTS`. It listens on `127.0.0.1`
alone, with the local cache, so no clustering port opens.

```sh
# Keycloak, built once for Postgres, then started on the loopback, https only.
JAVA_HOME=<java 21 home> <keycloak>/bin/kc.sh build --db=postgres --cache=local --health-enabled=false --metrics-enabled=false
KC_DB_PASSWORD=<db password> KC_BOOTSTRAP_ADMIN_USERNAME=<admin> KC_BOOTSTRAP_ADMIN_PASSWORD=<admin password> \
JAVA_HOME=<java 21 home> <keycloak>/bin/kc.sh start --optimized --cache=local \
  --http-enabled=false --https-port=18443 --http-host=127.0.0.1 --hostname=https://127.0.0.1:18443 \
  --https-certificate-file=<server.pem> --https-certificate-key-file=<server.key> \
  --db-url=jdbc:postgresql://127.0.0.1:<port>/<database> --db-username=<db user>

# The realm and its time realm, then the oracle. Every value is TEST material and stays on the machine.
export NODE_EXTRA_CA_CERTS=<ca.pem>
export GENESYSBRAIN_IDP_URL=https://127.0.0.1:18443 GENESYSBRAIN_IDP_REALM=genesysbrain-test
export GENESYSBRAIN_IDP_ADMIN_USERNAME=<admin> GENESYSBRAIN_IDP_ADMIN_PASSWORD=<admin password>
export GENESYSBRAIN_IDP_CORE_CLIENT_SECRET=<core secret> GENESYSBRAIN_IDP_TEST_CLIENT_SECRET=<test secret>
GENESYSBRAIN_IDP_TEST_CLIENTS=1 ./tools/node tools/idp/apply.ts
GENESYSBRAIN_IDP_ORACLE_OUT=<report.json> ./tools/node tools/idp/oracle.ts   # exit 0: every result agrees
```

A second run of `tools/idp/apply.ts` says `kept` for every part. A TEST realm may leave the core's origin out
(`GENESYSBRAIN_IDP_CORE_ORIGIN`): it takes `https://core.example.test`, a name reserved for tests. The time scenarios wait on the
machine's clock until the instant each step names, read off the provider's own `iat` of the tokens held.

### The Python SDK's job

The suites that run the Python SDK, on a real core and as its package, form the `python` part: the test files that import
`tools/clients/testing/python.ts`, the one test module that reads `GENESYSBRAIN_PYTHON`, listed in `PYTHON_FILES`
(`tools/tests/shards.ts`). `tools/tests/shards.test.ts` holds the list to those files and refuses the variable's name in the code of any
file `NAMING_ALLOWED` does not list. A shard names no interpreter, so it skips them with that reason. `python-sdk` makes the anchor's
environment as the gates' job does, and the same lock's on each Python that the package runs on (`./tools/sdk-pythons`), then runs
`GENESYSBRAIN_CI_SHARD=python ./tools/ci`, which refuses to run where `GENESYSBRAIN_PYTHON` names no interpreter. `summary` is red
unless that part ran every suite green, none skipped.

The Pythons are those that the classifiers of `packages/anchor/python/pyproject.toml` name, and nothing else lists them: one added there has
its environment made and the SDK's three suites run on it at every push, and a lesson holds the guide's page to the same
(`tools/release/packages.test.ts`). They run on the lock's `cryptography`; the oldest that the project takes is tried by hand where the
range or the SDK's use of it changes.

### A release's packages

`.github/workflows/release.yml` is started by hand, before a release is made ([The release](releases.md#the-release)), on the commit that
passed the checks. Its two jobs follow one another:

- `packages` makes the packages with `./tools/release-packages`. It alone runs the repository's code and its dependencies', and it may only
  read.
- `provenance` signs, for each file, where and from which commit it was made, and runs none of that code.

It makes no release and gives no registry anything: the files wait on the run's page, and whoever makes the release takes them from there.
`tools/tests/summary.test.ts` holds how it starts, its order, and that no job both signs and runs the repository's code.

## Checks run by hand

None of these is a job of the CI, which runs their lessons, on the doubles where they have any. A run on the real models costs money, and a
run on a corpus reads one that is never in the repository nor on a runner.

### Before a release: `./tools/release-clients`, `./tools/release-packages` and `./tools/release-bills`

`./tools/release-clients` runs the last release's lessons with its clients on this tree's server and with this tree's clients on its server,
and 1.0.0's too where that is another; `./tools/release-packages <a new folder>` makes the packages of the two SDKs and of the CLI, installs
each and tries it; `./tools/release-bills <a new folder>` writes the bill of materials of each lock. When each is due, what it says and what
its red asks is in [Before a release](releases.md#before-a-release). The first needs what a whole `./tools/ci` does, its cluster empty and
started with `-c allow_system_table_mods=on`, or given it by `ALTER SYSTEM SET allow_system_table_mods = on` and `SELECT pg_reload_conf()`,
and npm's registry where the older release's lock names other packages; it takes some five minutes for each of the two releases: that is why
no push runs it. At every push the CI runs the lessons of what the three decide (`tools/release/clients/`, `tools/release/packages.test.ts` and
`tools/release/bills.test.ts`), on small repositories made there; it runs `./tools/release-packages` on the tree, whole
(`tools/release/packagesPython.test.ts`), and makes the bills of the tree twice, each held to its lock (`tools/release/bills_test.py`).

### The product on its doubles: `./tools/up`

`./tools/up <folder> [--settings <file>]` (`tools/product/up.ts`) turns the product on in the foreground, for development: the API, the
worker, the masker with its edge, and the NER's and the judge's runtimes where their interpreters and weights are given (`GB_NER_PYTHON` and
`GB_NER_WEIGHTS`, `GB_JUDGE_PYTHON` and `GB_JUDGE_WEIGHTS`), on TEST material it makes in the folder and on a database of its own on the
server `DATABASE_URL` names. Where neither the environment nor the settings' file (`.env` unless named) names an identity provider or a
model, it runs the suites' doubles of them: the models' answers a question with the row shown that shares most with it, after words that
say no model wrote it. Told to stop, it ends all it started. That server then holds a database and the core's two roles, so the checks need
a cluster of their own. [A local installation on a Mac](../guide/install-mac.md) walks through every step: the runtimes, the settings, the
sign-in.

The masker's certificates in that folder hold for 90 days from its first run; each start says until when, and none succeeds past it.
A start warns of that end from two weeks before, and once a day while it is on. `./tools/renew-certificates <folder>`
(`tools/product/renew.ts`), with the product stopped, certifies the same keys for 90 days from then
([anchor.md](formats/anchor.md#the-validities)). The two commands of a tree that has both hold the folder one at a time
(`tools/product/folder.ts`): by the marks in it, and by the system's list of processes, which says whose run is there still; where that list
tells nothing, a marked folder is refused. A start of 1.0.0 or 1.0.1 looks at one of those marks alone. Neither command makes keys for a
folder that has lost its own: they alone open what its database holds. For the same reason a folder that has come up on no database yet
refuses one that holds what other keys have wrapped (`tools/product/database.ts`).

### The model calls: `./tools/models`

`./tools/models` (`tools/model-calls/cli.ts`) reads the repository's `.env` where it is there, and the models' settings as the
processes read them, each refused at the start by its name. `check` says what it runs with and the key's presence, never its value;
`first-call` calls each chat purpose's model and the embeddings' on an invented masked text; `live` runs the live suite
(`tools/model-calls/live.ts`) on invented masked texts, under a cap of requests a run (`LIVE_REQUEST_CAP`). Where the key and the
settings go is in [the Mac guide](../guide/install-mac.md#7-the-model-providers-key).

### The final proof: `./tools/prove`

`./tools/prove <options.json>` asks, from outside, what a person gets: the product as `./tools/up` turns it on, with the real models; a
corpus's development projects ingested through it; and frozen questions, each asked with and without its mark, by the clients the
options name (`clients`; unnamed, all five: the CLI, both SDKs and both MCP servers, the Python SDK only where `python` names an
interpreter), each under every reach a key has, the hosted MCP on an approved host and on one no app of the project names. It counts
what the reader's text made of each value an answer should show, and checks the three protections on what its relays recorded. A value
that stands in an answer is counted by its reading, a line of the run folder's `readings.jsonl` (its `key` and its `verdict`, `given`,
`among_others` or `not_as_answer`); where values have none, the count writes them to `to-read.jsonl` and no count: read each, add its
line, and count again with `--again`. `./tools/prove --again <options.json>` counts a finished run again from the same options: its
folder, the questions' file it asked, held to the sha256 the run kept, and the core's database `./tools/up`'s folder names, its server
on. The options are `ProofOptions` (`tools/final-proof/run.ts`). What each count is, is the code's: `standing` and `outcomeOf` in
`tools/final-proof/count.ts`, `causeOf` in `run.ts`, the inventory in `occurrences.ts`, the readings in `readings.ts`.

### An upgrade on a server: `./tools/server-check` and `./tools/installation`

Before a release that changes what a server runs, someone installs the last one on a server, fills it, takes it to the new one, back, and
forward again by the server's guide. `./tools/server-check` (`tools/release/server/run.ts`) makes what that asks and the guide does not give
-- names with their authority, an issuer, a stand-in for the model provider, an MCP host --, says how long the installation does not answer
and when a pod's containers end, and takes it all away. `./tools/installation` (`tools/release/installation/run.ts`) writes in the
installation what a customer's comes to hold and reads all of it again at each turn, by either release's clients;
`./tools/installation tables` writes the query an operator reads the database by, and `./tools/installation large` the one that makes in it a
Space of a customer's size. When a release owes the check, its commands from an empty folder on, and its turns, are in [the check of an
upgrade on a server](releases.md#the-check-of-an-upgrade-on-a-server).

At every push the CI runs what of it needs no cluster: `./tools/installation`'s commands on a real core and masker, with that same stand-in
as their provider over https (`tools/release/installation/program.test.ts`), and its large Space on this tree's schema and on the last
release's (`tools/release/installation/large.test.ts`); the check's manifests, read as the deploy's are
(`tools/release/server/manifests.test.ts`); and `./tools/server-check`'s commands, on a `kubectl` of the lessons' own
(`tools/release/server/run.test.ts`).

### The identity bench

`sh tools/identity-bench/run.sh <corpus folder> <weights dir> <runtime python> <out dir>` measures which identity the product gives a
mention. Each project of the corpus's development side is ingested through the product in a world of its own, in both orders, and read
back from the store; the counts are judged against the recorded base, `tools/identity-bench/base.json`, with the thresholds of
`tools/identity-bench/thresholds.json` (`verdict.ts`), and the exit is 1 when the verdict is red. A true mention falls under the span
of the product's read that overlaps it most, and is measured where that span has an identity and no other entity's mention falls under
it. The shares are of the measured mentions alone, and the report counts the others apart by why, to be read beside them (`excluded`,
`align` in `tools/identity-bench/score.ts`): its page not read, no span over it, a span of no identity, a span the mentions of two
entities or more fall under. It needs a cluster as the suites do
(`DATABASE_URL`), `psql` (`GENESYSBRAIN_PSQL`) and `TZ=UTC`; with `GB_JUDGE_WEIGHTS` and `GB_JUDGE_PYTHON` it starts the judge's runtime
too, and `GB_JUDGE_MEMO` keeps the judge's answers in a file outside the repository. Told to stop, it drops the scratch databases it made;
after a `SIGKILL`, `sh tools/identity-bench/run.sh --clear <socket folder>` clears what it left. Its options are environment variables
read by `bench.real.ts`: `GB_IDENTITY_ORDERS`, `GB_IDENTITY_ONLY`, `GB_IDENTITY_BASE`, `GB_IDENTITY_RECORD`, `GB_IDENTITY_SIDE`,
`GB_IDENTITY_SUMMARIES` and `GB_JUDGE_THRESHOLD`.

`./tools/node tools/identity-bench/verdict.ts <report.json> [<base.json>]` judges a report again. The verdict is red against a base not
measured at the head's branch point from `main` on a clean tree (`atBranchPoint`, `GB_IDENTITY_MAIN`): a change that moves an identity
records the base again with `GB_IDENTITY_BASE=none GB_IDENTITY_RECORD=tools/identity-bench/base.json`. The sequences run in the CI:
`tools/identity-bench/sequences.test.ts` runs seven invented projects, each one kind of identity, on the masker's model double and the
judge's cached answers (`sequences.judge.json`), against `sequences.base.json`. A prompt the file does not hold is refused by name, and
the answers are recorded again on the real judge's runtime with `tools/identity-bench/with-judge.sh`.

### The masking benchmark

`sh tools/masking-benchmark/run.sh <weights dir> <runtime python> <out dir> <threads> --set <name>...` measures the masker whole on the
real model: the leaks and the false positives by type, the codec's round trip, the cost and the latency. The sets are named by `--set`,
none by default: `corpus`, `gold`, `detection-dev`, `detection-held-out` (read only where named, a private dataset the public snapshot
leaves out), `classes`, `literals`, and `lot`, a lot of real documents outside the repository (`GB_MASKING_LOT`). Every text goes
through `measure.ts`: the content's admission as the ingest applies it, the server's own call to `mask()`, then the route's bounds of a
row. The ground truth is written apart from the masker, and the masker's spans are never read as ground truth. `run.ts measure` writes a
line a text to `<out>/maskings/<set>.jsonl`, and `run.ts score` reads them back against the ground truth into `<out>/results.json` and
`<out>/summary.md`, so every count can be made again without the model. Every set but the lot is counted by one rule
(`tools/masking-benchmark/score.ts`, through the gold set's scorer, `services/masker/src/testing/gold/score.ts`): a text the route
refuses counts by its refusal alone; an entity a letter or digit of which lies under no span leaks, partly masked or in clear; each span
over no entity is one false positive, by its tag's type, and each masked control no such span overlaps is one more; an entity masked
whole or in part under a tag of another type than its own is counted apart as mistyped, unless that tag is a redaction's. The corpus is
counted by its own scorer too (`services/masker/src/testing/corpus/score.ts`), and the lot by `tools/masking-benchmark/lotScore.ts`.

`tools/masking-benchmark/with-runtime.sh` starts the NER runtime as `tools/gold/real-model.sh` does, for the runs beside it: the
documents' (`documents.real.ts`), the latency series (`latency.real.ts`), a lot's projects through the identity step
(`lotGroups.real.ts`) and a lot's tables (`run.ts tables`). A class case of `tools/masking-benchmark/classes/` names in its `row` the
bold title of an item of [the limits](../guide/limits.md) or a heading of [the masking page](../guide/masking.md), which
`tools/masking-benchmark/cases.test.ts` holds.
