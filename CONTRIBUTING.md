# Contributing to brain_core

This page says how to propose a change, what the CI asks of it, and the rules of the code a contribution keeps. How the repository is
laid out, built and checked is [the architecture](docs/architecture/README.md); [AGENTS.md](AGENTS.md) is the same in short, for a
coding agent.

## Proposing a change

1. Make the change on a branch of your own, in small commits, one subject each, each message one line in English that says what the
   repository then holds.
2. Before you open a pull request, run `./tools/ci`, every gate and every lesson by the same script the CI runs.
   [Building and checking](docs/architecture/building-and-checking.md) says what it needs and what each gate checks.
3. In the pull request, say what the change does, why, and how you checked it. A pull request enters `main` only with every check green.
4. Every contribution from outside GenesysBrain, LLC is taken only under the brain_core Contributor Agreement
   ([CONTRIBUTOR-AGREEMENT.md](CONTRIBUTOR-AGREEMENT.md)): you keep your copyright, and give the licensor the licenses it needs to
   ship your work under the brain_core License ([LICENSE.md](LICENSE.md)), its paid licenses, and its Continuity Grant. Sign it as
   its [How to Sign](CONTRIBUTOR-AGREEMENT.md#how-to-sign) section says.
5. The licensor decides which contributions to take.

## What the CI asks

A push to any branch starts the CI (`.github/workflows/ci.yml`), and nothing else does (a version's tag, the licensor's to push, starts
`.github/workflows/release.yml`); a newer push to the same branch cancels the run
before it. A pull request starts no run of its own, and its checks are those of its head's run: wait for its `summary` before a merge.
Which checks `main` requires is its administrator's setting on GitHub, held in no file of the repository. A pull request from a fork
pushes to the fork, so this repository runs no `summary` for it, and a protection that requires `summary` blocks its merge. Its jobs:

- `gates-only`, every gate, and the Python suites of the gates' part;
- `tests`, every lesson, in shards that run at once, each test file in one shard, the files split by the time each takes;
- `real-model` and `idp-live`, the real model's gold set and the live identity provider, each run when a change can move what it
  holds, and saying so when it cannot;
- `python-sdk`, the Python SDK on a real core, in every run;
- `summary`, the run's verdict and the check to wait for: red unless every job before it is green and every test file ran in exactly
  one shard.

Some datasets are kept privately, not in the public repository: the detection set's held-out part and texts taken from outside
(`tools/privateDatasets.txt` lists them): without them a lesson that reads one is skipped, saying so, and the real model's job leaves
their sets out. The public repository holds none of the private one's history either, and a lesson that reads a commit of it is skipped
too.

`gates-only`, `tests` and `python-sdk` each run a part of `./tools/ci`, so a run on your machine and theirs run the same code;
`real-model` and `idp-live` run steps of their own, which `./tools/ci` does not. Three things a change brings with it:

- **The generated files**, made again by their tools and committed with their sources: the DDL and the grants (`./tools/emit-ddl`), the
  surface's emissions (`./tools/emit-surface`), the clients' tables (`./tools/emit-clients`) and the code index
  (`./tools/codemap-generate`). The CI refuses a committed copy that is not its tool's output.
- **A test file's time**: the shards are drawn from each test file's time at its code, and a test file that is new, or whose code
  changed, is refused until `./tools/node tools/tests/table.ts time` gives it one.
- **A step of the schema** for any change of the DDL or the grants, as [The data](docs/architecture/data.md#a-change-of-the-schema)
  says.

## The rules of the code

- **English**, in code, comments, names, commit messages and pull requests. Gate 8, `./tools/check-english`, reads every file of the
  tree and every commit message reachable from the head; it skips only the data its code names.
- **A comment says why**, in the code's own words: at most ten lines at a file's head, five anywhere else. What needs more is a test or a
  constraint. A comment never says what stood in a place before, or where a line comes from: that is the history's, and git keeps it.
  No gate counts these lines.
- **Where knowledge lands**: the type says the shape, the schema's constraint what is always true, the test what the code does, the
  comment why. A correction goes into a test or a constraint, never into a new comment. A test written because something broke carries
  `@lesson` in its header.
- **The tests need no network**: every lesson runs under the tests' guard, which refuses a Node or Python process the run starts any
  connection off the machine, except in the cases the header of `tools/tests/confinement.ts` lists. The model provider is a double: no
  lesson calls one, and the CI needs no key.
- **The boundaries**: what each folder may import is `.dependency-cruiser.cjs`'s, held by `./tools/check-boundaries`, and a service
  never reaches another's internals. The core owns every table, through a role nothing logs in as; the role its processes run as owns
  nothing; no grant crosses schemas but USAGE on `extensions`; the masker owns no table, no role and no grant (`./tools/check-grants`).
  Authorization exists in one copy, `packages/kernel-authorization`; its read rule is evaluated a second time where the rows are, as
  the SQL of `services/core/src/repositories/readRule.ts`, which `storeReadRule.test.ts` beside it holds to the kernel.
- **The types stay strippable**: Node runs the TypeScript by stripping its types, so `erasableSyntaxOnly` refuses what stripping cannot
  erase (enums, parameter properties, namespaces). Run `./tools/check-types` after every change of code: the lessons run with the types
  stripped, and see no type error.
- **The surface is declared once**, in `packages/surface/src/`: the OpenAPI documents and the CLI's and the MCP's views are its
  emissions, and `./tools/check-surface` refuses one that breaks the contract it keeps. The clients' tables are made from them by
  `./tools/emit-clients`, and `tools/clients/generated.test.ts` refuses a table that is not its output.
- **A refusal sends back nothing its caller wrote**: a parameter, a member, a flag, a keyword, a tool or a method a door does not take is
  named by its place, `at place N, from 0`, an object's members counted in the order `JSON.parse` lists them, integer-like names first
  (`atPlace`, `packages/surface/src/jsonSchema.ts`; `at_place` in the Python SDK), and its issue carries `position`, never the name; the
  clients' common vectors (`packages/sdk/vectors.json`) hold both SDKs to the same text. The CLI opens, reads and writes a file through
  `apps/cli/src/text.ts`, whose refusal names the file by what names it -- a flag, a setting or its place among the CLI's folders -- and
  the system's code alone (`ENOENT`), never by its path, where a person's name may stand, nor by the system's message, which quotes it.
- **A refusal's code and a log line's fields are closed sets**: `invalidRequest` (`services/core/src/http/problem.ts`) given no reason
  takes only issues whose code is one of `ISSUE_CODES`, so there a code outside them does not compile; given a reason, one of
  `INVALID_REQUEST_REASONS`, a body's issue takes any code. Each process writes its lines through `packages/line-writer`, against its
  service's table of events (`services/core/src/log/events.ts`, `services/masker/src/log/events.ts`), each field held to its kind: a
  code of its set, an id of its grammar, a count, a duration, a flag. A value outside its kind is not written -- left out, or
  `unlisted` for a code -- and the line counts it in `refused`, so a new code goes into its table in the change that writes it.
- **A change of what a masking masks raises its version**, by hand, since no stamp sees code it is not told about: `PIPELINE_VERSION`
  (`services/masker/src/maskedBy.ts`) for a write's masking, `DERIVED_RULES` (`services/masker/src/pipeline/derived.ts`) for what a
  model writes, `QUESTION_RULES` (`services/masker/src/pipeline/question.ts`) for a question. Each stands in the stamp `masked_by` of
  what it masked, beside what the detectors read as data, the NER model's configuration and the masking profile, so that two maskers
  are told apart and a remasking finds what to redo. A change made before its version reaches `main`, with no write masked under it
  yet, keeps that version; `maskedBy.test.ts` pins `PIPELINE_VERSION`'s value.
- **A rule is enforced once it is seen red**: a gate or a lesson that guards a rule comes with a deliberate violation it refuses.
- **A number is never adjusted** so that it matches what was expected: a divergence is a result, and it is explained.
- **A limit is declared**: what the product does not do, or does only in part, goes where its reader meets it,
  [docs/guide/limits.md](docs/guide/limits.md) for whoever uses it, [the deploy's guide](deploy/README.md) for whoever installs it.
