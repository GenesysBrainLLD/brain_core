# Changelog

Every change of brain_core that whoever installs, calls or runs it would notice, release by release. The form is [Keep a Changelog
1.1.0](https://keepachangelog.com/en/1.1.0/)'s, the numbers [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html)'s. What a
release may change, how to upgrade and how to go back is [Releases, compatibility and upgrades](docs/guide/releases.md).

## [Unreleased]

### Added

- The guide says what a release may change, how to upgrade and go back, and how to learn of a fix:
  [Releases, compatibility and upgrades](docs/guide/releases.md). How to report a vulnerability is [SECURITY.md](SECURITY.md).

### Changed

- Every operation the core and the edge serve is marked `stable` in their documents (`x-gb-stability`): 83 were marked `preview`, and
  1.0.0 promised the same of both. From now on `preview` marks a new operation alone, which a minor release may still change or take away.
- On a server, [the upgrade](deploy/README.md#6-an-upgrade-and-the-schemas-evolution) starts from a copy, with a way to make one by hand,
  and says how to go back.

### Removed

- `x-gb-unit` from the served documents: a name of the project's own work, which no program reads.

## [1.0.0] - 2026-12-22

The first public release of GenesysBrain, a memory for agents and people that you install and run yourself.

A program or a person writes a text into a Space of a project. The masker, a service of its own, reads it first and hides the names and
personal values it finds behind tags. From the masked text the core builds the passages a search finds, the answers a model writes from
them, and the typed records the text states. Agents share that memory through typed writes and a feed of changes, and people talk with it
in a chat that remembers what they said.

Before you install: an installation calls a model provider, OpenAI's API or a gateway compatible with it, with a key of yours; one on a
Mac [stops 90 days after its first
start](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/install-mac.md#it-stops-90-days-after-its-first-start), and
does not start again. [Limits](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/limits.md) says what the product does
not do, or does only in part.

Version 1.x gets security fixes until December 2031 at the least, as [our support policy](https://genesysbrain.com/support.html) says. The
software bills of materials of this release (CycloneDX) are in [its notes on
GitHub](https://github.com/GenesysBrainLLD/brain_core/releases/tag/v1.0.0).

### Added

- The server: the core, and the masker with its two local models, on Postgres with pgvector and pg_textsearch, with OpenID Connect for
  identity.
- The clients: the command line `gb`, the TypeScript and Python SDKs, and two MCP servers, one that runs on your machine and one that the
  installation hosts.
- Two ways to install it: [on a Mac](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/install-mac.md) with Apple
  silicon, for personal use and evaluation; [on a Linux
  host](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/deploy/README.md) with an NVIDIA GPU, for organisations. [Start
  here](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/start-here.md) goes from an empty machine to a first answer.

The repository opened on 21 December 2026, and this release holds what was fixed the day after. Whoever installed from a clone older than
commit `ec20c66c` follows the guide's upgrade, [on a
server](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/deploy/README.md#6-an-upgrade-and-the-schemas-evolution) or [on a
Mac](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/docs/guide/install-mac.md#11-upgrading), and the upgrade notes of
[#2](https://github.com/GenesysBrainLLD/brain_core/pull/2) and [#3](https://github.com/GenesysBrainLLD/brain_core/pull/3). The database's
schema, the API, the SDKs and the command line are the same in both.

### Fixed

- Postgres goes to 17.12. Earlier releases could, rarely, lose a row from a GIN index, and the product finds the rows of a person's
  erasure by such an index: the upgrade rebuilds these indexes.

### Security

- Node, HAProxy, the base images, `drizzle-orm`, `filelock` and `zod` go to releases that fix known vulnerabilities.
- A server's monitoring verifies the certificate of each address it asks, and of its mail server. If your certificates come from an
  authority of your own, [give it that authority
  too](https://github.com/GenesysBrainLLD/brain_core/blob/v1.0.0/deploy/README.md#11-the-watch-and-its-alerts), or its checks turn red.

[Unreleased]: https://github.com/GenesysBrainLLD/brain_core/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/GenesysBrainLLD/brain_core/releases/tag/v1.0.0
