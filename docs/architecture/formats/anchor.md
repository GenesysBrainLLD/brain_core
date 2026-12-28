# gbkey/1, the anchor of the masker's keys

This page covers `gbkey/1`, the anchor of the masker's keys. The masker has two public keys, both P-256, and a client trusts
one only through a certificate `gbkey/1` signed by the offline main root. This text and the vectors in
`packages/anchor/vectors.json` are enough to write a verifier in another language; `packages/anchor/src/` is the TypeScript
one and `packages/anchor/python/genesysbrain_anchor/` the Python one, and both pass every vector. The vectors fix the bytes
of every choice this text makes.

## The roots, and what each signs

- **The main root, Rp**: an ECDSA P-256 key of the owner's, offline, in a hardware token. It signs the operational
  certificates.
- **The recovery root, Rr**: an ECDSA P-256 key in a separate custody. It signs **one thing only: the revocation of a
  main root**. Never a certificate, before or after that revocation: whoever holds Rr alone can stop the clients, not
  replace a key.
- The two are each installation's own, and a client is given the anchor that pins them, each by its **kid**, the RFC 7638
  thumbprint of its public key (below): no release brings a root. A new main root comes, on a server, from the ceremony of
  the installation's owner or, on TEST material, from the tool that makes it ([the server's
  guide](../../../deploy/README.md#4-the-installations-own-folder)); on a Mac, whose material is TEST, from each renewal of
  its certificates ([The validities](#the-validities)).

## The two keys

| `use` | The key | Who verifies it |
|---|---|---|
| `ingress-p256` | the masker's P-256 key a client seals its envelope to | every client, before it seals |
| `reply-sign-p256` | the masker's P-256 key that signs a reply's head | every client that reads a reply, looked up by kid (below) |

A compromise of one does not reach the other's function: each has its certificate, its version and its rollback state.

## On the wire

A certificate, and a revocation, is ASCII text: two base64url segments joined by one dot.

```
compact = base64url(payload) "." base64url(signature)
```

**Base64url** is RFC 4648's URL alphabet (`A`-`Z`, `a`-`z`, `0`-`9`, `-`, `_`) with no padding, in its one spelling:
a text whose length is 1 modulo 4 is refused, and the unused low bits of the last character are zero (2 bits when the
length is 3 modulo 4, 4 bits when it is 2). Anything else -- `=`, `+`, `/`, a space, a newline at the end, a last
character with an unused bit set -- is refused, so one value has one text.

- **The payload** is 1 to 2,048 bytes. Its segment is at most 2,731 characters, the length of 2,048 bytes; a longer one is
  refused before it is decoded.
- **The signature** is 64 bytes, its segment 86 characters: r and s of P-256, 32 bytes each, big-endian (IEEE P1363). It
  is ECDSA with SHA-256 over **the payload's bytes** -- the decoded bytes, not the base64url text as a JWS signs.

## The payload: canonical JSON

The payload is UTF-8 (a byte-order mark, an overlong form, an encoded surrogate, a cut sequence are refused) and it is
**exactly the canonical JSON of the value it parses to**. A verifier parses it, writes the canonical JSON of what it
parsed, and refuses it unless the two are the same bytes: so a duplicate member, whitespace, a member out of order, an
escape where none is due, `1.0`, `1e2`, `-0` or `02` never reaches a field, and no two parsers read one payload two ways.
Before it parses, a verifier refuses a payload nested deeper than a body's two objects (the certificate's, then its key's),
its brackets outside its strings counted: a parser or a writer that recurses would otherwise meet a payload of 2,048 bytes
nested some 1,000 deep, which one runtime refuses and another, on a thread's small stack, cannot read.

The canonical JSON is RFC 8785's (JCS) on the values a body holds:

- `null`;
- an integer from 0 to 2^53 - 1, in its shortest decimal form: no sign, no leading zero, no fraction, no exponent;
- a string of Unicode scalar values (no lone surrogate), written between `"` as JSON writes it: `"` as `\"`, `\` as `\\`,
  U+0008, U+0009, U+000A, U+000C, U+000D as `\b`, `\t`, `\n`, `\f`, `\r`, every other code point below U+0020 as `\u00`
  and two lowercase hex digits, and every other character, U+007F, U+2028 and `/` among them, as its own UTF-8;
- an object: its members sorted by their names' **UTF-16 code units**, each `"name":value`, joined by `,` between `{` and
  `}`, with no whitespace anywhere.

Nothing else is a body's: a boolean, a list, a negative number, a fraction, a number past 2^53 - 1, a lone surrogate. A
writer refuses them and so a payload that holds one is refused.

The writer is defined on these values, and each language's writer works on what its own parser read: a number not
written canonically may parse to a value one writer takes and the other refuses -- JavaScript reads `1.0`, `1e2` and
`1e-400` as the integers 1, 100 and 0, Python as floats, which its writer refuses; Python reads `-0` as the integer 0,
JavaScript as a negative zero, which its writer refuses --, and none reaches a verdict: a payload is accepted only when
its parsed body, written again, is its very bytes, which no such text is (the vectors' `2.0`, `2e0`, `1e2`, `1e-400` and
`-0` cases).

On this domain JCS, ECMAScript's `JSON.stringify` of a string, the masker's `services/masker/src/canonicalJson.ts` and
Python's `json.dumps(value, ensure_ascii=False)` write the same string, and the vectors' `canonical` cases pin the bytes.
Two traps for a Python implementation: `sort_keys` orders names by code point, which puts U+E000 before U+1F600 where
UTF-16 puts it after (a vector holds that pair), so sort by `name.encode("utf-16-be")`; and `json.loads` reads `NaN`,
`Infinity`, a duplicate member, an integer past 2^53 and `-0` without a word, which the canonical writer and the byte
comparison refuse.

## The certificate's body

Exactly these eleven members, none other, none missing:

| Member | Grammar and bounds |
|---|---|
| `typ` | `"gbkey/1"`: a revocation, also signed by a root, can never be read as a certificate |
| `iss` | a kid: the root that signs |
| `env` | `"prod"`, `"staging"` or `"dev"` |
| `use` | `"ingress-p256"` or `"reply-sign-p256"` |
| `kid` | a kid: the thumbprint of `pub` (checked in its place in the order, below) |
| `pub` | the key, a JWK of exactly its RFC 7638 members (below) |
| `ver` | an integer from 1 to 2^31 - 1; it grows by one for each certificate of an (`env`, `use`) |
| `min_ver` | an integer from 1 to `ver`: the lowest version still acceptable when it was signed |
| `nbf` | an integer from 0 to 2^53 - 1, seconds since the Unix epoch: valid from this second |
| `exp` | an integer from `nbf` + 1 to 2^53 - 1: valid until this second, excluded |
| `replaces` | `null`, or the kid this key replaces, never its own |

A certificate and a revocation are both signed by a root, and one must never be read as the other: `typ` names the kind
inside the bytes the root signs, so a revocation presented as a certificate, or a certificate as a revocation, fails the
format whatever else it holds. The revocation carries its own, `gbkey-revocation/1`.

A **kid** is the base64url of 32 bytes: 43 characters, its last one with its 2 unused bits zero.

**`pub`** is a P-256 key, for either use: `{"crv":"P-256","kty":"EC","x":...,"y":...}`, each coordinate the base64url of
exactly 32 bytes (leading zero bytes kept: a vector's key has 31 of them in `x`), each **below the field's prime**
p = 2^256 - 2^224 + 2^192 + 2^96 - 1, and (x, y) **a point of the curve**. A coordinate past p is refused although
x mod p would be a point: a verifier checks the bound itself, since libraries differ (node:crypto refuses it, Python's
cryptography accepts it through `EllipticCurvePublicNumbers`, a vector holds it).

A member past these (`use`, `kid`, `alg`, a private `d`), another kind of key or another curve, a coordinate of 31 or 33
bytes: refused. A coordinate is held to base64url's one spelling above: padded, in base64's other alphabet,
with a whitespace, with an unused bit set or with a leading zero byte past its 32, it is refused, though node:crypto
imports each of them as the same key: a verifier checks the text itself. This is the one
grammar of a P-256 key wherever one enters: a certificate's `pub`, an anchor's roots (below), and
in the masker's custody the backup's recovery key and its ephemeral key and the public part of the masker's key pairs.

## The revocation's body

Exactly `{"iss":...,"revokes":...,"typ":"gbkey-revocation/1"}`: `iss` the kid of the recovery root that signs, `revokes`
the kid of the main root revoked, two different kids. Its wire form is a certificate's.

## The thumbprint

RFC 7638: the SHA-256 of the UTF-8 of the canonical JSON of the key's required members alone, in base64url (43
characters): for a P-256 key, `{"crv":"P-256","kty":"EC","x":"...","y":"..."}`. Members past the required ones are not
hashed. The vectors' `thumbprints` hold RFC 9449's own example, a P-256 key and the thumbprint it prints for it, beside
the vectors' keys.

## The signature

ECDSA P-256 with SHA-256, over the payload's bytes, in the P1363 form. Every valid signature verifies: ECDSA's (r, s) and
(r, n - s) both hold, a root's hardware token need not pick the low s, and a verifier must not refuse the high one (a
vector holds a certificate under each). So a certificate has more than one text: nothing may be keyed on its bytes, only
on its body.

## Verification, in order

A client verifies a certificate for **its own environment**, **the use it is about to make** of the key, and **now**, in
seconds, its caller's (no skew is applied: a signer that wants to absorb clients' clocks dates `nbf` back). The first
check that fails gives the code:

| # | Check | Code |
|---:|---|---|
| 1 | the wire form, the payload and the body, as above | `anchor_malformed` |
| 2 | `iss` is a root the anchor pins, main or recovery | `anchor_root_unknown` |
| 3 | `iss` is not revoked: by the anchor, or by a revocation the client accepted | `anchor_root_revoked` |
| 4 | `iss` is not a recovery root: Rr signs no certificate, ever | `anchor_use_mismatch` |
| 5 | the main root's signature holds | `anchor_signature_invalid` |
| 6 | `env` is the client's | `anchor_env_mismatch` |
| 7 | `use` is the one the client is about to make | `anchor_use_mismatch` |
| 8 | now >= `nbf` | `anchor_not_yet_valid` |
| 9 | now < `exp` | `anchor_expired` |
| 10 | `kid` is the thumbprint of `pub` | `anchor_kid_mismatch` |
| 11 | `ver` >= the rollback floor of its (`env`, `use`) | `anchor_rollback` |

Then the key is accepted -- its `env`, `use`, `kid`, `pub`, `ver`, `min_ver`, `nbf`, `exp`, `replaces` and the root that
signed -- and the hot rollback state of its (`env`, `use`) is raised to its `min_ver`.

The order is held pair by pair: for each two checks next to each other, the vectors' group `order` has a certificate
that fails both, and its code is the earlier's, so a verifier that runs the two the other way is red. Checks 8 and 9
have no such certificate -- `exp` is past `nbf`, so no instant is before the one and at or past the other --, and a
verifier may run them either way. Being free, they make 7, 9, 8, 10 a verifier's order too, and its two pairs are held
the same way: a certificate of another use, expired, is refused as `anchor_use_mismatch`, and one not yet valid whose
kid is no key's thumbprint as `anchor_not_yet_valid`. A revocation's three pairs are held the same way.

**Why the format is checked first, whole.** Every later check reads a field; a verifier that reads them from a payload it
has not held to one text reads what another verifier may read otherwise. It costs no signature work: a malformed
certificate is refused before any. And a P-256 key that is not a point of the curve, or whose coordinate is past p, is
refused here rather than at its use, where an import would throw with no code, or, worse, one runtime take it and another
refuse it: a key that passes the format is one every runtime imports, WebCrypto's included.

## The rollback state

Per (`env`, `use`), the slot written `env/use`:

- **hot**: the highest `min_ver` the client has seen, kept between runs if the client can (a CLI on disk, a console in its
  storage);
- **cold**: the floor the anchor sets, which is all a client without state has (an SDK in an ephemeral environment).

A certificate whose `ver` is below either is refused, though still valid. The hot state is raised only by a certificate
accepted, to its `min_ver` -- not its `ver` --, never by one refused. A snapshot of the state, which a client writes and
reads back, is `{"minVer": {slot: n}, "revoked": [kids]}`, and a reader holds it to what a state writes:

- no snapshot at all (`null`) is the empty state;
- else an object with no member past these two, each optional -- absent is none, as in an anchor -- and neither `null`;
- `minVer` an object of known slots, each `n` an integer from 0 to 2^31 - 1, a version's bound, read by its value as a
  floor is (below);
- `revoked` a list of kids, read as a set: a state writes it sorted and without repeats, a reader takes it in any order.

Anything else -- a snapshot that is not an object, a `minVer` that is not one, a member past the two, a misspelled one
among them -- is refused, a TypeError or a ValueError: never read as the empty state, which would forget every floor and
revocation the client had seen.

## A revocation, and what it does

A revocation is checked in this order: the format (`anchor_malformed`); the signer a pinned recovery root -- a main root
revokes nothing (`anchor_use_mismatch`), any other root is unknown (`anchor_root_unknown`); its signature
(`anchor_signature_invalid`); the root it revokes a main root the anchor pins (`anchor_root_unknown`). Accepted, it is
kept in the state, and from then on every certificate of the revoked root is refused, as `anchor_root_revoked`, and the
recovery root's as `anchor_use_mismatch`, as always. With one main root pinned, that is **every** certificate, so the
client verifies no key and seals nothing until it is given an anchor that pins the new main root. An anchor made after a
loss of `Rp`, not a compromise, pins the lost root beside the new one, both live, so that the lost root's certificates
stay valid until they expire; a revocation of one of the two leaves the other's standing. The core serves revocations
beside the certificates and can hide them: only an anchor that no longer trusts the compromised root, given to each
client, closes the compromise.

## The anchor a client is given

A JSON value, not a signed text, that a client is given in a file or in its options: `{"principal": [{"kid", "jwk"}],
"recovery": [{"kid", "jwk"}], "floors": {slot: n}, "revoked": [kids]}`, `floors` and `revoked` optional (absent is none;
`null` is refused, as in a snapshot), and no member past these four, nor past `kid` and `jwk` in a root's entry: a
misspelled `revoked` would leave trusted the root it meant to revoke, and a misspelled `floors` would set no floor. Its
grammar is the certificate's wherever the two meet, so that every verifier takes the same anchors and no other:

- each root's `jwk` a P-256 key in `pub`'s grammar above -- exactly its RFC 7638 members, each coordinate the base64url of
  exactly 32 bytes in its one spelling, below the field's prime, the point on the curve --, checked first, and its `kid`
  the thumbprint of that text;
- `principal`, `recovery` and `revoked` lists, `floors` an object; a kid once and in one role only, at least one main
  root;
- a floor of a known slot, **an integer from 0 to 2^31 - 1**, a version's bound, as a snapshot's `minVer` is: a floor
  above every version would refuse its slot whole. It is read by its value, as a JavaScript reader reads a JSON number:
  `2` and `2.0` are one floor, `1.5`, `2^31` and `9007199254740993` none;
- a revoked root one of its own main roots, the list read as a set, as a snapshot's is (the vectors' anchor
  `revoked-twice`).

Anything else is refused before any certificate is read, by none of the codes below: a verifier raises a TypeError or a
ValueError, which the SDKs answer as `invalid_request`, the CLI as `anchor_missing` and the masker's start as
`anchor_refused`. An anchor made after a compromise pins the new main root beside the old one and lists the old one
revoked (the vectors' anchor `next-release`).

## The reply-signing key, by kid

A reply's head names the kid of the masker's reply-signing key. A client takes that key only from a certificate it has
verified as above with `use` `reply-sign-p256`, and holds the keys by kid. A key held is **usable** while now is in its
window, its root is not revoked, and its `ver` is not below its slot's rollback floor, which a later certificate may have
raised: each is checked at every lookup.

A kid that is not held usable is what a rotation looks like: the client **rereads the certificates** -- the document
the core serves, `{"certificates": [compact, ...], "rootRevocations": [compact, ...]}` --, accepts its revocations first, then
verifies each certificate as a reply-signing key of its environment, skipping what is refused, and takes the key or
refuses with `reply_signing_key_unknown`. The document is an object whose `certificates` is a list and whose
`rootRevocations` is a list or absent, never `null`; a member past the two is ignored, since a document carries nothing
the client trusts but the texts its roots signed. Each entry is verified as a text, and one the verifier refuses is
skipped -- an entry that is not a text among them, refused as `anchor_malformed` --, as a certificate of another use is.
**One reread for a run of lookups**: a kid no certificate names is a forgery or a mix-up, and a client that kept asking
would let whoever sends heads drive its requests. The lookups that miss while a reread runs wait for it and read what it
brought; its failure is theirs alone, and goes with them. After a reread that answered, a miss rereads again only 60 seconds
of the client's clock later or more (`REREAD_INTERVAL_S`), and is refused before then with no fetch: a run of forged heads
costs one fetch, never one a head, and a key rotated in is found at its first use, the client's last reread long past. A
clock set back before the last reread's start rereads at once, the interval running from then. The certificates a client
reads for its ingress key are taken too, that read no reread: their reply-signing keys need none.

**What a client sees within the interval**: for 60 seconds after a reread that answered, a kid not held usable is refused
with `reply_signing_key_unknown` and no request, so a key put in service in that minute is refused until it passes, unless
its certificate was read before its start -- what a masker that publishes its next key ahead of its use gives. The keys
held stay usable throughout, and a failed reread starts no interval.

**A certificate read before its start** is held where every other check admits it at that start,
against the state as it is, no floor raised: at most `PENDING_LIMIT` (4), those that start first. At the first lookup at or
past its start it is weighed against the state and the revocations of that moment, and taken or let go, with no fetch.

**The clients of one process share their rereads**: those built with no coordinator of their own share one for a transport,
an origin and an address their bytes go to, and a `SharedRereads` handed to a client stands for it. A reread any of them
starts serves them all, and each takes what was read once, against its own anchor, environment, clock and state, before
its next lookup and before it weighs a certificate it holds: a hit takes a rotation another client verified, the older key
refused, a miss a certificate another client held to its start, with no fetch, and a held one meets the revocations read.

**Taking a document** -- a reread's or the ingress read's, a client's own or another's, or the certificates held whose start
came --, a client reads the anchor's state its store holds first, verifies the document, and writes its state at once,
merged with the store's: each slot's highest floor, every root revoked. A client that keeps the certificates between runs
(the CLI's state folder) keeps what the anchor admits then, of what was read and of what it held: each certificate valid
for its use, each revocation its recovery root signed. A key still valid stays when a core leaves it out; one expired,
revoked or below its slot's floor is not given it, and neither is one before its start, which the next run finds by one read.
The CLI's file is read as the union of its lines, the latest first, so that a run seals to the key the core served last;
a save under its folder's lock writes it whole on one line -- the save's additions first, what another run added since this
run read it, nothing this run read that the anchor let go --, so that two runs at once each keep theirs; one that finds a
live run's lock appends its additions as a line, a line appended beside a compaction's rename lost, one certificate read
again later. What it gives back is verified again, what the anchor refuses then no key.
A text that is not a kid's shape is refused with no fetch at all. A failure of the fetch itself is the transport's, not a
refusal, and starts no interval, and so is an answer that is not such a document.
The document's text is read as every JSON text a client reads of the core's (`docs/architecture/formats/client.md`): RFC 8259 JSON
-- no `NaN`, no `Infinity` --, its numbers as `JSON.parse` reads them, at most 64 lists and objects deep; a text past that is
the transport's failure, the same in both SDKs, and a document both read holds the same texts for both.

## The validities

A certificate is signed for 90 days, for either use. The verifier checks the window, not its length: a length compiled into
every client would take a release to move, and the bound it adds is the root's to keep anyway, since a root that signs a long
certificate could sign a new one at every expiry. The test roots' tool (`packages/anchor/src/testing/testRoots.ts`,
`DEFAULT_VALIDITY_DAYS`) signs for these by default, and the development provisioning tool
(`services/masker/src/custody/testing/provision.ts`, `VALIDITY_DAYS`) always.

**TEST keys certified again.** The provisioning tool keeps no root's private key, so a Mac's installation gets its next certificates under a
fresh TEST root (`renewDev`, there; `./tools/renew-certificates`, [the Mac's guide](../../guide/install-mac.md#renewing-its-certificates)).
Its anchor, the file a profile names, then pins the fresh root beside those that signed the certificates the renewal found, all live, as
an anchor made after a loss of `Rp` does: wherever a renewal is cut short, what is in place verifies until the end of the certificates that were
there, and past it once a renewal has gone to its end. A certificate's `ver` is one past the highest found of its use, its `min_ver` 1: a
client's kept state takes it, and takes the earlier ones too where a copy of the installation's folder is put back.

## The codes

| Code | When |
|---|---|
| `anchor_malformed` | the wire form, the payload, the body or the key break a rule of this text |
| `anchor_root_unknown` | a certificate's `iss` is no pinned root; a revocation's signer is no pinned root, or the root it revokes no pinned main root |
| `anchor_root_revoked` | a certificate's `iss` is revoked, by the anchor or by an accepted revocation |
| `anchor_signature_invalid` | the root's signature does not hold over the payload's bytes |
| `anchor_env_mismatch` | a certificate of another environment than the client's |
| `anchor_use_mismatch` | a certificate signed by a recovery root; a certificate of another use than the one about to be made; a revocation signed by a main root |
| `anchor_not_yet_valid` | now < `nbf` |
| `anchor_expired` | now >= `exp` |
| `anchor_kid_mismatch` | `kid` is not the thumbprint of `pub` |
| `anchor_rollback` | `ver` below the cold floor or the hot `min_ver` of its slot |
| `reply_signing_key_unknown` | no usable reply-signing key of that kid after one reread, or a kid of no kid's shape |

## The vectors

`packages/anchor/vectors.json`, written by `packages/anchor/src/testing/vectors.ts` and read by both suites
(`packages/anchor/src/vectors.test.ts`, `packages/anchor/python/vectors_test.py`). Every root and key in it is **test
material**: the roots' private JWKs are published so that another implementation can sign new cases. ECDSA signatures are
randomized, so the writer keeps every signature of the file it rewrites, and writing it again changes only the cases it
adds; the committed file is what every verifier is held to.

- `roots`: `main` (Rp), `recovery` (Rr), `next` (the main root made in main's place) and `unpinned` (no anchor pins it),
  each with its kid, its public and its private JWK; `keys`: the operational keys' public JWKs.
- `anchors`: `release`, with the cold floor 2 on `prod/ingress-p256`, `next-release`, which pins `next` beside `main`,
  `main` revoked, and `after-loss`, which pins both live; and the anchors of the group `anchor`: `main` in six other
  spellings and one of 31 bytes, each with its kid recomputed over its text, floors at and past the bound -- two of them
  written `2.0` and `9007199254740993`, texts `JSON.stringify` cannot write --, `revoked` an object, `revoked` and
  `floors` misspelled, a member past the four, one past a root's `kid` and `jwk`, a root pinned twice in one role, and
  `revoked` listing one root twice, which compiles.
- `canonical`: a value, its canonical JSON and that text's UTF-8 in hex; `refusedCanonical`: values no body holds;
  `thumbprints`: a JWK, the canonical JSON of its required members, its kid.
- `cases`: each runs its `steps` in order on one state, which starts as `state` (a snapshot, or `null` for none) under the
  anchor it names and must end as `after`. A case with `"compiles": false` names an anchor a verifier refuses to compile,
  one with `"loads": false` a `state` it refuses to load (the group `snapshot`, one of whose snapshots writes its `minVer`
  `2.0`); neither has a step. A `certificate` step verifies `text` for a client of `env` about to use the key as `use`, at `now`; a
  `revocation` step accepts `text`; its `outcome` is `{"accepted": ...}` (the key, as below, or `{"revoked": kid}`) or
  `{"refused": code}`. A case with `directory` holds one reply-signing key directory of that environment: an `add` step
  verifies a document and holds the kids `added`; a `resolve` step looks `kid` up at `now`, the fetch serving `serves`, and
  calls it exactly `fetches` times. An accepted key is
  `{"env", "use", "kid", "pub", "ver", "minVer", "nbf", "exp", "replaces", "issuer"}`.

Text is ASCII: every character past it is a JSON escape. A case's `model`, where it has one, names the attack or the fault
the case shows.
