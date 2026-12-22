# Releases, compatibility and upgrades

This page says what a new release may change, how to upgrade and how to go back, and how to learn of a fix. It holds from 1.0.0.

## The number

brain_core follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html), with one number for the server, the SDKs, the CLI and the
MCP servers. Each release is a tag of the repository, [a release on GitHub](https://github.com/GenesysBrainLLD/brain_core/releases) with
its notes, and a section of [the changelog](../../CHANGELOG.md).

- **A patch**, 1.0.1 and those after it, fixes. Where a fix touches what a script may have relied on, the notes open with it.
- **A minor**, 1.1 and those after it, adds, and says what 2.0 will take away.
- **A major**, 2.0, may take away or change what this page promises.

`GET /v1/openapi.json`, which asks no credential, gives a server's number in `info.version` from 1.0.1 on; 1.0.0 gives the date
`2026-10-25` there. `gb --version` gives the CLI's.

## What you can rely on, in every 1.x

- **The API** keeps each operation's path and inputs, the members of its answers, its refusals' codes with their status and action, and the
  four ends of a job. An answer may come to hold a member, a value or a form your program does not know: ignore it, and give each choice a
  default. A client generated from the served document has to be told to do so.
- **The SDKs**, for what [their page](sdks.md) names, **the CLI and the MCP tools** keep their methods, commands, flags, exit statuses,
  tools and arguments, and the members of the CLI's JSON. A TypeScript type may list one value more, and a `switch` that names every value
  then asks for it.
- **What you keep** stays good: settings, stored data, a folder's manifest, the CLI's configuration, credentials files. A new setting has
  a default that changes nothing.
- **Not promised**: the words of messages and of the help, `--format text`, the standard error, log lines, the database's tables.

An operation marked `preview` promises less: a minor may change it or take it away, and its notes say so. 1.0.0 marked so most of what it
serves, and promised it all ([Stability](promises.md#stability)). What 2.0 will take away is told at least twelve months before, in the
notes, in the help and in the `Deprecation` and `Sunset` headers of the operation's answers, and works until then.

## Upgrading

Go from any 1.x straight to the latest: read the notes of each release between, then follow [the server's
guide](../../deploy/README.md#6-an-upgrade-and-the-schemas-evolution) or [the Mac's](install-mac.md#11-upgrading), as the new release
holds it. An installation on a Mac [ends 90 days after its first start](install-mac.md#it-stops-90-days-after-its-first-start), and no
upgrade lengthens it.

- **First, a copy**, made as that guide says; on a server, keep the images that run too.
- **The server or its programs first?** Either, but for one case. An SDK, a CLI or an MCP server of 1.0.0 stops at an answer that holds
  anything new, and a write is done by then: bring each to 1.0.1 or later before a server goes to 1.1. Where the programs are others', stay
  a while on the last 1.0.x first: from 1.0.1 on, the server's log names the release of the program that calls and its key, and for a
  program of 1.0.0 the key alone.
- **Can I go back?** The notes say how far: `Way back: 1.0.1` would mean that 1.0.1 starts again on the data as the new release leaves it.
  To an older one, where they say `a copy alone`, and always on a Mac, only the copy goes back: what was written after it is lost, and what
  was deleted, erased or revoked after it is there again.
- **What is already stored** stays as it was masked and read. Where a fix concerns it, the notes give a query that lists the texts done
  before: whoever wrote a document sends it again, and a chat's message can only be deleted.

## Fixes and vulnerabilities

Every fix comes in the latest release alone. To learn of one, watch the repository on GitHub: *Watch*, *Custom*, *Releases*. The product
sends us nothing, and does not tell you of a release by itself. What 1.x gets once there is a 2.0 will be said here before 2.0.

To report a vulnerability, use the private report of the repository's *Security and quality* tab, never a public issue
([SECURITY.md](../../SECURITY.md)). A fix may, rarely, have to break a promise of this page: it goes out at once, as a 1.x, and its notes
open with what to do.
