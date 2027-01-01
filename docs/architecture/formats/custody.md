# gbwrap/1, the format of the keys the masker wraps

This page covers `gbwrap/1`, the format of the keys the masker wraps. Every key the masker wraps is a `gbwrap/1` blob: a
workspace's root, a Space's epoch key, a retired root or epoch key. This text and the vectors in
`services/masker/src/custody/vectors.json` are enough to write another implementation; `services/masker/src/custody/gbwrap.ts`
is this one, and `services/masker/src/custody/testing/gbwrap_oracle.py` a second, in Python, sharing no code and no AES-GCM
library with it. The vectors fix the bytes of every choice this text makes.

## The purposes

| Purpose | What is wrapped | For whom | Construction | Blob |
|---:|---|---|---|---:|
| 1 | a workspace's root | the masker | AES-256-GCM under `K_wrap` | 60 bytes |
| 2 | a Space's epoch key, in service | the masker | AES-256-GCM under `K_wrap` | 60 bytes |
| 4 | a root or an epoch key, retired: to decrypt alone | the masker | AES-256-GCM under `K_wrap` | 60 bytes |

What is wrapped is always 32 bytes. Only the masker can write a wrap: `K_wrap` is 32 random bytes in its secret store,
never in the core. No purpose 3 is written or opened: a wrap of purpose 3 is `wrap_malformed`.

## The associated data

Rebuilt from the row of the wrap and the request, never stored in the blob. A sequence of six fields, each
written as its length in 2 bytes, big-endian, then its bytes, as `gbc/1` writes its fields
(`docs/architecture/formats/codec.md`), in this order:

1. the label `gbwrap/1`, 8 bytes of ASCII;
2. the purpose, 1 byte;
3. the workspace (the project's id), UTF-8;
4. the Space (the cluster's id), UTF-8; empty, a field of length 0, for a root (purpose 1, or 4 when the key retired
   is a root);
5. the recipient, 32 bytes: the kid of the `K_wrap` the blob is sealed under, decoded from its base64url;
6. the counter, 4 bytes, big-endian: the epoch of an epoch key, the generation of a root. A counter is read by its value:
   a row's integer is a number, and 1 and 1.0 are one counter where a reader distinguishes them.

The workspace and the Space are each 1 to 128 characters of `[A-Za-z0-9_-]`, the ids the core names them by, which the
envelope's `ws` and `sp` name in the narrower forms the server mints, so their UTF-8 is their ASCII. A root names
no Space; purpose 2 always names one; purpose 4 names one exactly when it
retires an epoch key. The counter is an integer in `[0, 2^31 - 1]`, the range of the core's 31-bit columns. A kid is the
base64url (RFC 4648, the URL alphabet, unpadded) of 32 bytes: 43 characters, in its one spelling, the unused low bits of
its last character zero.

The workspace is the one the masker works under -- the request's, never one the core names -- so a wrap of another
workspace fails the tag.

## The kid of `K_wrap`

```
kid = base64url(HMAC-SHA256(key = K_wrap, message = the ASCII "gbwrap/1 kid")), unpadded, 43 characters
```

A key check value: it names the key and says nothing of it, and two replicas holding one `K_wrap` agree on its kid. The
continuation key `K_cont` is named the same way with the message `gbcap/1 kid`, so the two are never confused
(`services/masker/src/custody/keyring.ts`).

`K_cont` has one use more than its continuations, under a key made of it for that use alone: HMAC-SHA256(key = `K_cont`, message = the ASCII
`gbcall/1 key`), 32 bytes, the key of the MAC of a hosted MCP's call, which its write's ids are drawn of (`callMacs` in
`services/masker/src/custody/custody.ts`; [the same call](../request-path.md#the-same-call-at-the-hosted-mcp)). They are drawn for no caller,
and what is stored is the caller's own: the lowercase hex SHA-256 of four lines -- what it is, what was drawn, the host's client id and the
subject (`callersOwn` in `packages/masker-wire/src/edge.ts`). For the operation's key the first two are `gbcall/1 operation` and the SHA-256
of the key drawn; for the memory id, `gbcall/1 memory` and the 32 digits drawn, the digest's first 32 then taken in a client's form.

## Purposes 1, 2 and 4: under `K_wrap`

```
blob = nonce (12 bytes) || ciphertext (32 bytes) || tag (16 bytes)          60 bytes
```

AES-256-GCM under `K_wrap`, a 12-byte nonce random at every seal, the associated data above, a 16-byte tag.
The recipient field is the kid of the very `K_wrap` used, so an opener finds the key by the row's kid and opens under
it.

## Opening, in order

1. **The fields and the blob**: the purpose one of 1, 2 and 4, the workspace, the Space and the counter in their
   grammar, the recipient a kid, the blob 60 bytes. Anything else is `wrap_malformed`, refused before any key is
   touched.
2. **The key** the recipient names: the `K_wrap` of that kid among those the masker holds. None: `wrap_key_unknown`.
3. **AES-256-GCM** under the associated data the opener rebuilds: a tag that does not verify is `wrap_unopenable`,
   whatever is wrong -- another workspace, Space, counter, purpose or recipient, a wrap the masker did not write, a bit
   changed -- indistinguishable on purpose.
4. **The use**: an opener says what it opens a key for, `encrypt` (an epoch key to encrypt with, a root to mask with)
   or `decrypt` (an epoch key to decrypt with). A key of purpose 4 opened to `encrypt` is `epoch_retired`: the masker
   never encrypts under a purpose 4. The use is checked once the wrap is authentic, so the refusal always names a wrap
   the masker wrote.

The masker's cache of opened keys (`services/masker/src/custody/cache.ts`) answers step 3 for a wrap equal, byte for
byte, to the one it opened **for the same workspace, Space and counter**, of the same purpose and kid -- the slot one
unambiguous text of the checked fields --, and applies step 4 all the same.

## The codes

| Code | When |
|---|---|
| `wrap_malformed` | a purpose other than 1, 2 and 4 (or not the one a call opens); a workspace or Space out of its grammar; a root naming a Space, or an epoch key naming none, or opened under none; a counter outside `[0, 2^31 - 1]` or not an integer; a recipient that is not a kid; a blob of another length than 60 bytes |
| `wrap_key_unknown` | a recipient that names no key the opener holds |
| `wrap_unopenable` | a tag that does not verify |
| `epoch_retired` | a key of purpose 4 opened to encrypt or to mask |

## The vectors

`services/masker/src/custody/vectors.json`. Hex is lowercase; every character outside ASCII in a text is a JSON escape.
`wrapKeys` names three `K_wrap` keys -- `test` (the bytes `0x00` to `0x1f`), `other` (`0x20` to `0x3f`) and `absent`
(`0x60` to `0x7f`) -- each with its kid; `ring` names the two an opener holds. `continuationKid` is the kid of `test`
under `gbcap/1 kid`. None is a real key.

For each `positive` vector: the purpose, the workspace, the Space, the recipient, the counter, the key it is sealed
under (`key`), the secret, the nonce the sealer drew, the use it opens for, and the stages: the associated data and the
blob. Sealing the secret with that nonce gives the blob; opening the blob gives the secret. Each `negative` vector is a
row and a blob, with the use, that an opener holding the `ring` refuses with the code given.
