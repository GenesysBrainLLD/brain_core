# Releases, compatibility and upgrades

This page says what a new release may change, how to upgrade and how to go back, and how to learn of a fix. It holds from 1.0.0.

## The number

brain_core follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html), with one number for the server, the SDKs, the CLI and the MCP
servers, but for two things: a patch adds where that is the fix itself, and the fix of a vulnerability may, rarely, break a promise in a
minor. Each release is a tag of the repository, [a release on GitHub](https://github.com/GenesysBrainLLD/brain_core/releases) with its
notes, and a section of [the changelog](../../CHANGELOG.md).

- **A patch**, 1.0.1 and those after it, fixes, and adds only where that is the fix itself, as a refusal that says its next step in place of
  an error that says nothing. Where a fix touches what a script may have relied on, the notes open with it.
- **A minor**, 1.1 and those after it, adds, says what 2.0 will take away, and may raise the oldest `cryptography`, TypeScript or
  `@types/node` that [an SDK](sdks.md#installing-them) takes.
- **A major**, 2.0, may take away or change what this page promises.

`GET /v1/openapi.json`, which asks no credential, gives a server's number in `info.version` from 1.0.1 on; 1.0.0 gives the date
`2026-10-25` there. `gb --version` gives the CLI's.

## What you can rely on, in every 1.x

- **The API** keeps each operation's path and inputs, the members of its answers, its refusals' codes with their status and action, and the
  four ends of a job. From 1.1 on an answer may come to hold a member, a value or a form that your program does not know, and a longer text
  or list: ignore what you do not know, and give each choice a default. A client generated from the served document has to be told to do so.
- **The SDKs**, for what [their page](sdks.md) names, **the CLI and the MCP tools** keep their methods, commands, flags, exit statuses,
  tools and arguments, and the members of the CLI's JSON. A TypeScript type may list one value more: a `switch` written to cover them all
  then stops compiling until it names the new one.
- **What you keep** stays good: settings, stored data, a folder's manifest, the CLI's configuration, credentials files. A new setting has
  a default that changes nothing.
- **Not promised**: the words of messages and of the help, `--format text`, the standard error, log lines, the database's tables.

An operation marked `preview` promises less: a minor may change it or take it away, and its notes say so. 1.0.0 marked so most of what it
serves, and promised it all ([Stability](promises.md#stability)).

What 2.0 will take away works until then, and is told at least twelve months before: in the changelog, under Deprecated, with what to use in
its place; in the served document, `deprecated: true`, and so in the help; and, where a whole operation goes, in its answers' `Deprecation`
header and, once the day is fixed, their `Sunset`.

## Upgrading

Go from any 1.x straight to the latest: read the notes of each release between, then follow [the server's
guide](../../deploy/README.md#6-an-upgrade-and-the-schemas-evolution) or [the Mac's](install-mac.md#11-upgrading), as the new release
holds it. On a Mac the certificates [last 90 days](install-mac.md#its-certificates-last-90-days), and no upgrade lengthens them: a command
of their own [renews them](install-mac.md#renewing-its-certificates).

- **First, a copy**, made as that guide says; on a server, keep the images that run too.
- **The server or its programs first?** Either, but for one case. An SDK, a CLI or a local MCP server of 1.0.0 may stop at an answer that
  holds something new, its write done by then: bring each to 1.0.1 or later before a server goes to 1.1. The other way about nothing stops:
  a program of a later release than its server is refused only what came after that server: an operation, an input, or a value or a longer
  text or list in one. An SDK is brought there by the command that added it to the program, with that release's number ([the
  SDKs](sdks.md#installing-them)); the CLI, which runs the local MCP server, and an SDK used from a clone, by moving the clone of the
  repository to that release's tag ([the CLI](cli.md)).
- **Where the programs are others'**, stay a while on the last 1.0.x first, though no fix comes to it once 1.1 is out. Its log gives the
  client and the release that each key's requests name. A key whose requests name none may be a program of 1.0.0, or one of another making,
  or one whose name something on the way took off ([what the log says](../../deploy/README.md#7-what-the-processes-ask-of-the-deployment)).
- **Can I go back?** The notes say how far: `Way back: 1.0.1` would mean that 1.0.1 starts again on the data as the new release leaves it.
  To an older one, where they say `a copy alone`, and always on a Mac, only the copy goes back: what was written after it is not in it, and
  stays set aside until you remove it, and what was deleted, erased or revoked after it is there again.
- **What is already stored** stays as it was masked and read. Where a fix concerns it, the notes give a query that lists the texts done
  before: whoever wrote a document sends it again, whoever wrote a memory writes it again under its id, and a chat's message, or a fact
  the chat remembered, can only be deleted.

## Fixes and vulnerabilities

Every fix comes in the latest release of 1.x, and 1.x gets security fixes until December 2031 at the least, also once there is a 2.0
([SECURITY.md](../../SECURITY.md#what-is-fixed); [our support policy](https://genesysbrain.com/support.html)). To learn of one, watch the
repository on GitHub: *Watch*, *Custom*, *Releases*. The product sends us nothing, and does not tell you of a release by itself.

To report a vulnerability, write to us privately, never in a public issue: [SECURITY.md](../../SECURITY.md) says how, and what we answer and
when. A fix may, rarely, have to break a promise of this page: it goes out at once, as a minor, and its notes open with what to do.
