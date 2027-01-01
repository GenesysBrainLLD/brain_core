# The formats

This page covers the formats the wire and the store use: what each is for, who writes it, who reads it, and the file that specifies it;
then what the code holds of them beyond those files -- the tags as the masker reads them, the stamp `masked_by`, the ids and cursors, the
opened tools' payloads, the widths the core is shown, and the identity step's sealed archives. [The request's path](request-path.md) takes
the routes these bytes travel, the bearer secret and the feed's cursors. [The data](data.md) takes the tables that keep them, and how the
database client reads the store's values. [Building and checking](building-and-checking.md) takes the vectors' writers and the gates that
run them.

## The formats and their specifications

Each specification, with its vectors, is enough to write another implementation: the vectors fix the bytes, and every implementation
passes every vector. The specifications hold a format's bytes; this page does not repeat them.

| Format | What it is for | Who writes it | Who reads it | Specification |
| --- | --- | --- | --- | --- |
| `gbkey/1` | the certificate through which a client trusts the masker's two P-256 public keys: `ingress-p256`, which a client seals its envelope to, and `reply-sign-p256`, which signs a rendered reply's head | the holder of the offline main root; the recovery root signs only a main root's revocation. The core serves the certificates its deploy configures (`GET /v1/masker/certificates`, `services/core/src/http/certificatesRoute.ts`) | every client, before it seals or opens a reply (`packages/anchor/src/`, `packages/anchor/python/genesysbrain_anchor/`), by the installation's anchor, which it is given. The masker, which starts only where each key it holds in service has one for its environment (`masker_key_uncertified`, `services/masker/src/custody/start.ts`); and the core, which holds those it serves to their form and reads in them the ingress keys' kids an envelope may name | [`formats/anchor.md`](formats/anchor.md) |
| the client's proofs | what a client's key signs: the commitment to the key, the exchange's proof, a request's proof, the rotation's two proofs, a key's proof at its issue | the clients: `packages/client/src/` on WebCrypto, `packages/anchor/python/genesysbrain_client/` | the core, through `packages/seal/src/` | [`formats/client.md`](formats/client.md) |
| `gbenv/1` | a sealed request's payload: a compact JWE (`ECDH-ES`, `A256GCM`) to the ingress key, whose header names the key, the project, the Spaces and the bearer's SHA-256 (`kid`, `ws`, `sp`, `sid`), with a detached proof | the clients | the masker, which alone opens it; the core reads its header and relays it | [`formats/client.md`](formats/client.md) |
| `gbcrep/1` | the reply the core encrypts for a request's reply key, a P-256 key new for each request, so that whoever repeats a captured request receives a reply it cannot open | the core (`packages/seal/src/`) | the client that holds the reply key | [`formats/client.md`](formats/client.md) |
| `gbreply/1` | the masker's rendering of a masked result -- its tags' values -- beside `gbcrep/1`, sealed for the same reply key, its head signed by `reply-sign-p256`: for the search, a turn, a conversation's history, an opened `private` call's plan and an administrator's list of identities | the masker | the client; the core relays it and cannot read it | [`formats/client.md`](formats/client.md) |
| `gbc/1` | what the masker seals under a Space's epoch key, by kind: 1 a registry value, 2 the Tier 3 values of a write's dictionary, 5 its forms, 6 a computation's result, 7 a released answer a thread keeps; kinds 3 and 4 are given to none. AES-256-GCM, its blob a version, the epoch, a nonce, the ciphertext and a tag | the masker (`services/masker/src/codec/gbc1.ts`, `content.ts`) | the masker; the core stores each blob opaque and reads only the epoch in its header | [`formats/codec.md`](formats/codec.md) |
| `gbwrap/1` | every key the masker wraps, by purpose: 1 a workspace's root, 2 a Space's epoch key in service, 4 a retired one; AES-256-GCM under `K_wrap`, 60 bytes. A wrap of purpose 3 is refused, `wrap_malformed` | the masker alone: `K_wrap` is never in the core (`services/masker/src/custody/gbwrap.ts`) | the masker; the core keeps the wraps opaque in `core.enclave_wraps` | [`formats/custody.md`](formats/custody.md) |
| `gbtag/1` | the tags that stand for values in a masked text, their escape, a name's canonical and a value's key | the masker, through `packages/gbtag` | the masker; the core reads tags through `packages/gbtag` too, because it may reach no module of the masker | [`formats/tags.md`](formats/tags.md) |

## The vectors

| Format | Vectors | Suites |
| --- | --- | --- |
| `gbkey/1` | `packages/anchor/vectors.json` | `packages/anchor/src/vectors.test.ts`, and the Python verifier's `packages/anchor/python/vectors_test.py` on the same file |
| the client's formats | `packages/client/vectors.json` | `packages/client/src/vectors.test.ts`, which verifies through the server's own reader (`packages/seal`), and its Python twin, `packages/anchor/python/client_vectors_test.py` |
| `gbc/1` | `services/masker/src/codec/vectors.json` | `services/masker/src/codec/gbc1.test.ts` |
| `gbwrap/1` | `services/masker/src/custody/vectors.json` | `services/masker/src/custody/gbwrap.test.ts`, beside a second implementation written from the specification alone, `services/masker/src/custody/testing/gbwrap_oracle.py`, which must agree byte for byte |
| `gbtag/1` | `services/masker/src/tags/vectors.json` | `services/masker/src/tags/vectors.test.ts`, which holds the masker and `packages/gbtag` to them; `services/masker/src/tags/unicode.test.ts` for the Unicode reading |

These suites run every implementation through the cases their vectors hold: a change of a format's bytes in a case they hold is red until
the vectors and every implementation say the same, and one in a case they do not hold passes them, as does a change of a specification's
text, which they read only for the table of functions that ends [`formats/client.md`](formats/client.md). A change of a format changes its
specification, its vectors and every implementation together.

## The calls between the core and the masker

The core calls the masker on mTLS. What each call carries and answers is typed in `packages/masker-wire/src/index.ts`, its paths in
`MASKER_PATHS`, bytes in base64url. No call carries or answers anything in clear the core does not hold already: an envelope only the
masker opens, wraps only the masker opens, ciphertexts, the masked text and what it shows in clear, opaque ids, entries and commitments.
Among the calls, `ingest.mask` and `derived.mask` mask a write, `ingest.fingerprint` keys an operation's idempotency, `epoch.reseal` moves a
write's ciphertexts to the Space's current epoch, `keys.mint` mints a workspace's root or a Space's first epoch key, `question.mask` masks a
search's question, `compute` runs an operation on Tier 3 values, and `completion` sends an answer's masked prompt to the chat model
(`packages/masker-wire/src/completion.ts`). [The request's path](request-path.md) says when each is called.

## gbtag/1 in the code

**One package.** `packages/gbtag` holds the strict grammar and its closed type sets (`TIER12_TYPES`, `TIER3_TYPES` in
`packages/gbtag/src/grammar.ts`), the escape and its decoding (`escape.ts`), the Unicode reading (`unicode.ts`) and the vocabulary's
entries (`vocabulary.ts`). The masker mints and escapes tags with it, and the core reads tags with it. The normative text and the vectors
are the masker's, and `services/masker/src/tags/vectors.test.ts` holds the package to them. The schema keeps two copies of the types,
because it may import nothing outside its directory: `ENTITY_TYPES` and the registry's class CHECK `entity_identity_class_type_chk`,
which `services/core/src/ingest/tags.test.ts` and `tools/sealed/typeClasses.test.ts` hold equal to the package and to the masker's
`classOf` ([the data](data.md) says how). Adding, moving or reclassing a type changes the package, `ENTITY_TYPES`, the CHECK and `classOf`
together, and makes a new tag schema, which the stamp names (`TAG_SCHEMA` in `services/masker/src/entities.ts`).

**Unicode.** The format reads Unicode 17.0. Each service checks its runtime's reading at the load of `packages/gbtag/src/unicode.ts`, before
anything canonicalizes, escapes or reads a tag: an older runtime, or one that reads a character 17.0 assigns otherwise, is refused, and a
code point 17.0 assigns to nothing reads as a noncharacter whatever a later version assigns there. That check covers no IDNA table. A
domain's canonical, and so its identity, is the ACE form `domainToASCII` of `node:url` gives (`asciiLabels` in
`services/masker/src/detectors/publicSuffix.ts`), which reads the IDNA table of the URL parser Node ships. A Node whose parser carries
another UTS #46 table can give an internationalized domain another canonical with `masked_by` unchanged.

**Spaces.** gbtag/1 reads a space as ECMAScript's `\s`. That set holds neither the zero-width space, the joiners nor the word joiner,
which the detectors read as spaces (`SPACE` in `services/masker/src/detectors/separators.ts`: U+200B to U+200F and U+2060). So a title or
a suffix after one of those marks is not read as the name's (`services/masker/src/tags/extend.ts`), and the propagation reads the model's
surfaces with the same `\s` (`services/masker/src/pipeline/propagation.ts`). A change of either reading is a change of gbtag/1 itself.

**A legal form's rule.** Under ORGANIZATION, the canonical's rule 8 matches each legal form's pattern after `[\s,]+` at the text's end
(`TRAILING_LEGAL_FORMS`, `codeLegalForms` in `services/masker/src/tags/normalize.ts`). The expression is not anchored at its start, so it
backtracks over a run of commas from each of its places, in time quadratic in the run's length. A canonical is computed in one stretch, so
a long run of commas holds the event loop past the bound at which an erasure's work yields (`YIELD_MS`, 10 ms, in
`services/masker/src/identity/pace.ts`).

**Offsets.** Every span the masker reads, a rule's or the model's, is a pair of UTF-16 code-unit offsets into the text as written, the end
exclusive (`DetectorSpan` in `services/masker/src/detectors/types.ts`, `NerSpan` in `services/masker/src/ner/port.ts`). The NER runtime
answers in code points; its adapter maps them to UTF-16 and checks each span whole before any reader takes it (`codePointOffsets` in
`services/masker/src/ner/adapter.ts`). A view a reader reads in place of the written text keeps every character's length in UTF-16 units,
so that a span read on it stands on the written text's offsets:

| View | How it keeps the length | Where |
| --- | --- | --- |
| a table header's labels | one inert mark per UTF-16 unit (`INERT.repeat`) | `services/masker/src/detectors/index.ts` |
| the digits' view | one unit written for one (`readDigits`) | `services/masker/src/detectors/separators.ts` |
| gbtag's noncharacter view | a character of the same width in place of each | `packages/gbtag/src/unicode.ts` |

The escape alone writes a character as two units, and maps every span back to the clear text's offsets (`toClearOffsets` in
`services/masker/src/pipeline/mask.ts`). A view that changed a character's length would shift every span after it, and leave a value's
last characters in clear.

**A value's key.** A value's key is the canonical form of a phone, an IP address, an e-mail address, a domain, an IBAN or another
identifier. The key drops or normalizes part of the text only where both forms are surely one value; in doubt it keeps that part, in its
place. One value may then take two tags, but two values never share one: a shared tag would join their facts, and a reply in clear would
give one value back for the other. The header of `phoneKey` in `services/masker/src/pipeline/modelValues.ts` (THE KEY'S MAP) lists what
a phone's key drops or normalizes, and `services/masker/src/pipeline/phoneKey.test.ts` checks each row with a property over pairs of
numbers that differ only where that row acts.

## Tags in what a model writes

A counted tag, a Tier 3 value's, carries sixteen hexadecimal digits that name the write whose dictionary seals its value. A derived text
keeps a counted tag its source shows unchanged, under the source write's namespace, and mints a namespace of its own only for the values it
masks itself (`maskDerived` in `services/masker/src/pipeline/derived.ts`). Rendering opens a counted tag by the row's own write, or by the
one write the core names beside it -- the row's passage for its brief, the page a record rests on (`valuesOf` in
`services/masker/src/edge/render.ts`) --, and an answer's by its question's write, or by the own write of a row its reader reads
(`renderAnswer`, there); any other stays a tag, `not_held`.

What a model writes is read for tags by the strict grammar (`tagFormEnd` in `packages/gbtag/src/escape.ts`). The derived masking writes
`[REDACTED]` whole for a tag form that opens with one of the escape's brackets but is no strict tag -- a digit too few or too many,
capitals, a bare counter, a run broken after twelve hexadecimal digits --, and for a strict tag that the source does not show and that is of
no name the masking is handed. So a miscopied tag never passes as another. Any other run stays text: its bracket is the escape's literal,
and its digits are a fragment of a keyed hash, not a value.

## The stamp masked_by

The masker stamps every family it writes with `masked_by` (`services/masker/src/maskedBy.ts`, `MaskedBy`): what masked it, and against
what state of its project, so that two maskers are told apart and a query can list the texts an older one masked; no code masks a stored
text again ([what is already stored](releases.md#what-is-already-stored)). Its one canonical text, JSON with its keys sorted at every level
and no whitespace, makes two stamps one masker only when they are equal byte for byte. Each field is one whose change masks a text
otherwise or mints other ids, and `maskedBy.test.ts` holds each:

| Field | What it records |
| --- | --- |
| `schema` | the tag schema, `gbtag/1` |
| `pipeline` | the pipeline's version, `PIPELINE_VERSION`, raised by hand |
| `ner`, `privacyFilter`, `windows` | the NER model and its configuration's digest, the privacy filter, the windows the NER reads |
| `detectors`, `locale` | what the detectors read as data, the one locale |
| `rootGeneration`, `registryGeneration` | the project's state the masking read; the registry's generation comes from the request's first statement, null where no core named one |
| `profile` | the masking profile's version and the categories it switches off |
| `derived`, `question` | a derived write's rules and placeholders (`DERIVED_RULES`); a question's rules (`QUESTION_RULES`) and the digest of the entries' summary handed to it |

No stamp sees code it is not told about, so a change of what a masking masks raises its version by hand, as
[`CONTRIBUTING.md`](../../CONTRIBUTING.md) says. What no field records, such as the IDNA table of Node's URL parser, can change a
canonical under one stamp.

## Ids and cursors

**A memory id** is 32 lowercase hex characters in one of two forms, told apart by the top bit of its first digit (`MEMORY_ID`,
`inClientForm`, `inReservedForm` in `packages/masker-wire/src/index.ts`; `CLIENT_MEMORY_ID`, `RESERVED_MEMORY_ID` in
`packages/masker-wire/src/completion.ts`):

| Form | First digit | Who mints it |
| --- | --- | --- |
| the client's | 0 to 7 | a client: 16 random bytes, the bit cleared (`newMemoryId`) |
| the reserved | 8 to f | the product: the SHA-256 of `<documentId>:<version>` for a version's stage family (`stageJobOf`), of `derived:<documentId>:<version>:<what>` for a derived write (`derivedFamily`), of `record:<documentId>:<version>:<index>` for a record (`recordMemoryId`), each its first 32 digits with the bit set; and random ids for an answer's family (`mintAnswerId`) and for a fact the chat remembers (`mintFactId`) |

A write binds the client's form alone. One that names a reserved-form id is refused, `400 memory_id_reserved`, by the masker in a sealed
payload (`services/masker/src/envelope/payload.ts`), by the core's body reader but on a chat's fact, whose id the product mints
(`ingestBody.ts`), and by the binding's door (`enqueueAdmitted` in `services/core/src/http/ingestWrite.ts`). So no id a write names is
one the product minted. Every table's CHECK and every reader of an id accepts either form. `docs/architecture/formats/client.md` gives
the form a client writes.

**Cursors.** The records tool's cursors hold their place in the clear, each element held to its form before any statement:

| Cursor | What it holds | Where |
| --- | --- | --- |
| `unit_history` | a statement's place -- its day, counted in days from 1970-01-01, and its record's id -- and the generation of its read; no Space, because a record's id is unique in its project, minted from its document's | `historyCursorOf`, `unitHistory` in `services/core/src/search/tools.ts` |
| the records' | the type's id, the digest of the last unit's key, and the generation of its read | `unitCursorOf`, `cursorOf` in `services/core/src/search/tools.ts` |

Neither carries a MAC: a cursor written by hand reads only what its reader may read, from another place. The feed's cursors, `gbfc1`, are
keyed, and [the request's path](request-path.md) gives their key, as it does the bearer secret's form.

## The opened tools' payloads

An opened tool's call is held by two readers: the JSON Schemas the surface publishes (`packages/surface/src/schemas/tools.ts`), which both
SDKs and the local MCP check before sealing, refusing by member (`invalid_request`); and the masker's reader of the sealed payload
(`ToolPayload`, `toolMemberFault` in `services/masker/src/envelope/payload.ts`), whose refusal says the same place in the same words ([A
payload off its form](formats/client.md#a-payload-off-its-form)). A JSON Schema cannot tie a cursor's Space to the call's Spaces
(`CURSOR_TEXT` admits any Space id), so the masker alone refuses a cursor that names a Space the call does not (`cursorText`,
`payload_invalid`), and the request is answered `400 envelope_invalid`, its issue that Space's place in the cursor
(`services/core/src/masker/refusals.ts`). The schemas refuse an empty identity, role or question; the masker's reader takes an empty text,
and what a member means is the tool's to read in the core, by name.

## Widths: what the core is shown

No length the core holds or is sent follows a value of the user's beyond the size class a padding gives it:
- every value the masker seals into a stored blob takes its kind's full width, its two-byte mark giving the value's length or
  `too_long`, and a dictionary's slots and pieces follow the masked text's tags alone (`packages/masker-wire/src/blobWidths.ts`;
  `gbc/1`'s "The widths");
- a client's envelope pads its payload to the least power of two that holds it (`packages/seal/src/envelopePlaintext.ts`);
- the identity step's sealed rows and states pad to a power of two from 64 bytes to 64 KiB, then to a multiple of 64 KiB (`PAD_LEAST`,
  `ARCHIVE_PAD_BOUND` in `services/masker/src/identity/archives.ts`), and the schema's CHECK holds those lengths (`sealedShape` in
  `services/core/src/schema/identity-steps.ts`);
- a rendering's frame is as long as the masked result makes it (`packages/seal/src/frame.ts`).

The two-worlds suites hold this at the four doors (`tools/sealed/twoWorlds.test.ts`, `tools/sealed/testing/twoWorlds.ts`). Two worlds that
differ only in the user's values must give the core the same bytes: every exchange with the masker, every row, statement and line. The
only exceptions, each with why, are what the product makes public, a tag's id and a card's last four digits, compared apart; members
keyed from a value, ciphertexts, and the machine's and the database's own draws, each of one length in both worlds (`APART`); the
server's own, its clock, its transactions and its pool's connections, read as one; and, set aside, the identity step's sealed archives,
whose length says the class of their size, a chat turn's sealed values and dictionary pieces among its statement's parameters, whose
length the rows they are stored in still compare, and how many passes a runner made. A change that lets the core see a value's length
turns them red.

The masker lays out a rows result's frame (`reply.render`) and runs a computation by the same steps whatever rows they choose and whatever
their values and units (`services/masker/src/edge/render.ts`, `services/masker/src/compute/evaluate.ts`). It uses flags of 0 and 1 and
masks, with no branch, short-circuit or conditional that a value, a flag or a unit decides; a unit is found by one look-up in one table,
and an order comes from a sorting network its size fixes. So the steps each takes follow its operation and its size alone. The suites count
the work, never the time:
- `services/masker/src/calls/replyRender.test.ts` and `services/masker/src/compute/evaluate.test.ts` count every builtin call and field
  read across many choices and units;
- `tools/work/layout.test.ts` and `tools/work/computation.test.ts` count every range of every function the layout and the computation run;
- `layout.test.ts` also refuses, in a function run for each row, a product, a quotient, a remainder, a negation, a `typeof` compared with
  `'boolean'`, or `Object.is`, which the optimizing compiler turns into branches.

What the core can still observe by timing a call or counting its rows is listed in [the request's path](request-path.md).

## The identity step's sealed archives

A generation's state is one JSON text, sealed whole (`services/masker/src/identity/archives.ts`). Its seal is paced
(`sealArchivePaced`), yielding as the step's work does; its opening (`openArchive`) decodes, deciphers and parses the text in one stretch,
which no pace can cut, because the text parses only whole. So a call that reads a state (`services/masker/src/calls/identityClasses.ts`,
`identityUnlinked.ts`) holds the event loop for that whole stretch, which grows with the project, where the step yields every 10 ms
(`YIELD_MS`). A paced opening needs a state sealed in pieces that each parse alone.
