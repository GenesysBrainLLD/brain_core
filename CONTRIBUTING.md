# Contributing to brain_core

This page says how to propose a change, what the CI asks of it, and the rules of the code a contribution keeps. How the repository is
laid out, built and checked is [the architecture](docs/architecture/README.md); [AGENTS.md](AGENTS.md) is the same in short, for a
coding agent.

## What we take from outside

Small things: a fix, the documentation. Anything new -- an operation, a command, a setting, a dependency -- only after we have agreed on it
in an issue, before you write it. Whoever keeps the code reads a change whole and then keeps it for years, so we may say no to one, and
give no reason. A vulnerability is never told in an issue or a pull request: [SECURITY.md](SECURITY.md) says how.

## Proposing a change

1. Make the change on a branch of your own, in small commits, one subject each, [in the form below](#commits-and-pull-requests). What a
   change may do in the next release, and what it brings with it, is [What a release may change](docs/architecture/releases.md).
2. Where whoever uses the product would notice it, write its line in [the changelog](#the-changelog).
3. Before you open a pull request, run `./tools/ci`, every gate and every lesson by the same script the CI runs. [Building and
   checking](docs/architecture/building-and-checking.md) says what it needs and what each gate checks. For a page of the documentation
   alone, `./tools/check-pointers` and `./tools/check-english` need Node and git and nothing else, and find most of what the CI would. What
   you did not run, say under Testing: the CI runs it, with the lessons that read some of the pages.
4. Open the pull request: one subject, its text in the sections of the template. It enters `main` only with every check green.
5. Every contribution from outside GenesysBrain, LLC is taken only under the brain_core Contributor Agreement
   ([CONTRIBUTOR-AGREEMENT.md](CONTRIBUTOR-AGREEMENT.md)): you keep your copyright, and give the licensor the licenses it needs to
   ship your work under the brain_core License ([LICENSE.md](LICENSE.md)), its paid licenses, and its Continuity Grant. Sign it as its [How
   to Sign](CONTRIBUTOR-AGREEMENT.md#how-to-sign) section says: the last section of the template is the place.
6. The licensor decides which contributions to take.

## Commits and pull requests

A commit's message has the form of [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope): what it
does`, the subject in the imperative, at most 72 characters, with no full stop, as in `docs(guide): say what a release may change`. A body
says why, where the subject does not make it plain. A change that breaks whoever uses the product has `!` before the colon, and a line
`BREAKING CHANGE:` that says what they do.

A pull request's title has the same form, and its text the sections its template opens: Summary, what it changes and why; Changes; Upgrade
notes, what whoever installs or calls the product has to do, or meets otherwise than before; Testing; and, only from who is not one of us,
the Contributor Agreement, signed there. A pull request is merged as one commit, whose message is its title and its text: write them for
somebody who will read them in the history of `main` and does not know the project.

The type decides the next release's number: a `fix` goes in a patch, a `feat` in a minor, and any other, such as `docs`, `test` or `ci`,
changes nothing for whoever uses the product. So a Node, a Postgres or a package that the product runs on, raised, is a `fix`, or a `feat`
where [its case](docs/architecture/releases.md#the-cases) is a minor's, and never a `build`; it is raised in every place that names it,
which `./tools/current` lists ([what else moves](docs/architecture/building-and-checking.md#what-is-pinned-and-looked-at)). Whoever reviews
the change checks that it is what its type says.

## The changelog

[CHANGELOG.md](CHANGELOG.md) is written by whoever makes a change, in the same pull request, in the words of whoever uses the product, and
only of what they would notice. Its line goes under Unreleased, in the section for its kind: Added, Changed, Deprecated, Removed, Fixed,
Security. It says what is different for them, and names what changed in a code span: the operation, the member, the command. What whoever
upgrades has to do, or to know first, goes in Upgrade notes, which open the release's section.

A change of the public documents that a program may meet, and that no line tells, is refused by gate 17, `./tools/check-compare`, which
says the names to tell it by. So is one that would break a program written on the last release: [what each verdict
asks](docs/architecture/releases.md#the-gate).

## What the CI asks

A push to any branch starts the CI (`.github/workflows/ci.yml`), and nothing else starts it; a newer push to the same branch cancels the run
before it. A pull request starts no run of its own, and its checks are those of its head's run: wait for its `summary` before a merge.
Which checks `main` requires is its administrator's setting on GitHub, held in no file of the repository.

A pull request from a fork pushes to the fork, so this repository runs nothing for it. One of us reads it whole, every commit, and only then
pushes its head, the same commit, to a branch of this repository, where the push starts the CI: `summary` belongs to the commit, whatever
branch brought it. A commit you add afterwards is read and brought in the same way.

The CI's jobs:

- `gates-only`, every gate, and the Python suites of the gates' part;
- `tests`, every lesson, in shards that run at once, each test file in one shard, the files split by the time each takes;
- `real-model` and `idp-live`, the real model's gold set and the live identity provider, each run when a change can move what it
  holds, and saying so when it cannot;
- `python-sdk`, the Python SDK on a real core, and its package on each Python it runs on, in every run;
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
- **A comment says why, as long as it needs**: ten lines at a file's head and five elsewhere are a guide, not a limit. Whoever changes one
  reads it whole, and the others on the same thing: no sentence is left that contradicts another, or the code. What needs a proof is a
  test or a constraint. A comment never says what stood in a place before, or where a line comes from: that is the history's, and git
  keeps it.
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
  are told apart and [a query](docs/architecture/releases.md#what-is-already-stored) can list the texts an older one masked; no code masks
  a stored text again. A change made before its version reaches `main`, with no write masked under it yet, keeps that version;
  `maskedBy.test.ts` pins `PIPELINE_VERSION`'s value.
- **A rule is enforced once it is seen red**: a gate or a lesson that guards a rule comes with a deliberate violation it refuses.
- **A number is never adjusted** so that it matches what was expected: a divergence is a result, and it is explained.
- **A limit is declared**: what the product does not do, or does only in part, goes where its reader meets it,
  [docs/guide/limits.md](docs/guide/limits.md) for whoever uses it, [the deploy's guide](deploy/README.md) for whoever installs it.
