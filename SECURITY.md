# Security

This page says how to report a vulnerability and what we answer, what is fixed and until when, how to check what you
install, and how to learn of a fix. What binds us is [our support policy](https://genesysbrain.com/support.html).

## Report a vulnerability

Report it privately, in one of two ways:

- **On GitHub**: open the repository's *Security and quality* tab and choose *Report a vulnerability*, or go straight to [the
  form](https://github.com/GenesysBrainLLD/brain_core/security/advisories/new).
- **By mail**, to [security@genesysbrain.com](mailto:security@genesysbrain.com).

Never in a public issue or a pull request: everyone who runs the product would be exposed before there is a fix.

Say what the vulnerability lets someone do, on which release and in which installation, a server's or a Mac's, and the steps that show it,
on invented data. Leave out every key, password and text of a real person, yours too.

## What we do with it

- We confirm that we have it within two business days, give you our assessment within ten, and keep you informed until it is fixed.
- We ask you to keep it confidential until a fix is published or 90 days have passed, whichever comes first. Where a fix needs longer, we
  agree a later date with you.
- We take no legal action against research done in good faith under the policy, and credit you in the advisory if you wish.
- For each vulnerability fixed in a supported release we publish an advisory once the fix is available, on [our security
  advisories](https://genesysbrain.com/advisories.html): the releases it affects, how severe it is, its effect, the fix and any workaround,
  with a CVE identifier where one is assigned.

## What is fixed

The latest release of 1.x. A fix comes in the next one, or at once in one of its own where the vulnerability can be used against an
installation; no older release gets it, and [an upgrade](docs/guide/releases.md#upgrading) goes from any 1.x straight to the latest. 1.x
gets its security fixes until December 2031 at the least, also once there is a 2.0.

## Checking what you install

A release on GitHub is not changed once it is out, neither its tag nor its files. From the release after 1.0.1 on, the SDKs and `gb` are
among its files as packages, each beside its bill of materials: a CycloneDX file, `.cdx.json`, of what the package brings in. GitHub builds
them from the release's commit and signs, for each file, where and from which commit it was built. With [GitHub's command
line](https://cli.github.com), check a file before you install it:

```sh
gh attestation verify <the file> --repo GenesysBrainLLD/brain_core
```

1.0.0 and 1.0.1 were released as source, at their tags; 1.0.1's files are the bills of materials of the repository's locks. A package you
make yourself from a clone ([Installing them](docs/guide/sdks.md#installing-them)) has the same bill of materials and no signature: nobody
but you saw it built.

## How to learn of a fix

Watch the repository on GitHub: *Watch*, *Custom*, *Releases*. A release that fixes a vulnerability says so at the head of its notes. The
product sends us nothing, and does not tell you of a release by itself.
