<p align="center">
  <a href="https://www.genesysbrain.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/lockup-reversed.svg">
      <img alt="Genesys Brain" src="docs/assets/lockup.svg" width="360">
    </picture>
  </a>
</p>

# GenesysBrain

GenesysBrain is source-available under the [brain_core License](LICENSE.md). Commercial use, and use by any organization, requires a paid
license or a separate agreement, except for the client software and evaluations of up to 30 days.

GenesysBrain keeps a memory for agents and people. A writer sends a text into a Space of a project: a service of its own, the masker,
reads it first and hides each name and personal value it finds behind a tag, and the core builds from the masked text the passages a
search finds, the answers a model writes from them, and the typed records the text states. Agents share that memory through typed writes
and a feed of changes; the chat makes it a conversation whose model remembers what its speaker said. It is used from the CLI `gb`, the
TypeScript and Python SDKs and two MCP servers, and runs on Postgres with pgvector, with OpenID Connect for identity.

The site is [www.genesysbrain.com](https://www.genesysbrain.com).

## Where to start

- **To use it**: [Start here](docs/guide/start-here.md) goes from an empty machine to a first answer, and [the guide](docs/guide/README.md)
  takes each part of the product in a page of its own.
- **To install it**: on a Mac, for personal use and evaluation, [A local installation on a Mac](docs/guide/install-mac.md); on a Linux
  host with an NVIDIA GPU, for organizations, [the deploy's guide](deploy/README.md). An installation calls a model provider, OpenAI's API
  or a gateway compatible with it, on a key of yours. A Mac installation started with no model settings runs on doubles of the models
  instead, which show the steps of a write, a search and a turn of the chat: an answer there is the passage nearest to the question in
  words, and begins by saying that a double answers, not a model.
- **To call it from a program of yours**, in TypeScript or in Python: each SDK is a package among the files of each release from
  1.0.2 on, and one command adds it to the program ([The two SDKs](docs/guide/sdks.md)). For another language, there is [the
  CLI](docs/guide/cli-from-a-program.md), a package too from 1.1.0 on ([Installing it](docs/guide/cli.md#installing-it)).
- **To upgrade it**: [Releases, compatibility and upgrades](docs/guide/releases.md) says what a new release may change, what to do first,
  how to go back and how to learn of a fix; [the changelog](CHANGELOG.md) says what each one changed.
- **To read or change the code**: [the architecture](docs/architecture/README.md) says how the repository is laid out, how a request
  travels through the services, how the data is kept and how the code is built and checked. [AGENTS.md](AGENTS.md) is the short form,
  for a coding agent.

## License

GenesysBrain is licensed under the brain_core License, [LICENSE.md](LICENSE.md). The material of third parties it holds stays under
its own license, as [NOTICE](NOTICE) says.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) says how to propose a change, what the CI asks of it and the rules of the code. A contribution is
taken under the [Contributor Agreement](CONTRIBUTOR-AGREEMENT.md).
