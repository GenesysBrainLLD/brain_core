# gbc/1, the format of what the masker seals under a Space's epoch key

This page covers `gbc/1`, the format of what the masker seals under a Space's epoch key: a registry value, a write's dictionary, a
computation's result and a released answer. Its other ciphertexts have formats of their own: the wraps of its keys, `gbwrap/1`
(`docs/architecture/formats/custody.md`), and the copy of `K_wrap` it seals for an offline recovery key, a JWE
(`services/masker/src/custody/backup.ts`); the rendering it seals for a reply key, `gbreply/1` (`docs/architecture/formats/client.md`);
the continuation, `gbcap/1`, and what it seals for one request to read again itself, `gbrel/1` and `gbstep/1`
(`services/masker/src/custody/gbcap.ts`, `requestSealed.ts`); and the identity step's archives under `K_archive`
(`services/masker/src/identity/archives.ts`). This text and the vectors in `services/masker/src/codec/vectors.json` are enough to write
another implementation, a client that holds the key among them; `services/masker/src/codec/gbc1.ts` and
`services/masker/src/codec/content.ts` are this one. The vectors fix the bytes of every choice this text makes.

## The object kinds

| Kind | What the blob holds | Its object, in the associated data |
|---:|---|---|
| 1 | a registry value: the canonical of an entity, alone | the entity's id |
| 2 | the Tier 3 values of one write of a family, by counter: the values part of its dictionary | the family's id, its Tier 3 namespace, the piece and the count |
| 5 | the forms of one write of a family: every surface the write gave each of its Tier 1 and 2 entities, by id, the first its form to show, and a page's registry of them (below, "A page's registry"): the forms part of its dictionary | as kind 2 |
| 6 | a computation's result: what an operation on Tier 3 values came to, a number, a yes or no, or a mask and an order over a rows input (below, "A computation's result") | the request's results namespace, the result's number, its kind, the size of its input and the families its plan read |
| 7 | a released answer a chat's thread keeps: its released place as its reply's frame holds it, a frame of that place alone (`docs/architecture/formats/client.md`, "The released answer") -- where it comes from, whether it is complete, its total, its text as the model shown the marked names wrote it, and which of its candidates it picks | the answer's id |

Kinds 3 and 4 are no kind's, and given to none: a kind is in every blob's associated data and in its sub-key's label, so a number
keeps the one meaning every implementation reads it by. A context of any kind other than 1, 2, 5, 6 and 7 is refused (`bad_context`),
before a sub-key is derived or an associated data built.

**A family's dictionary is its two parts**, the forms (kind 5) and the Tier 3 values (kind 2), numbered as one dictionary
(below, "Pieces"). They are two kinds, and so two sub-keys, so that the forms open without the values: `derived.mask`, the masking of a
text derived from the write, reads every surface of its names and never a Tier 3 value. The core calls it from a document's
stages, for its brief, a schema step's types and a section's records, and sends each source write's dictionary whole, and
beside a derived write the writes it names. `derived.mask` never opens the values' pieces of a source write, and never derives
their sub-key; it reads their headers alone -- their length and their epoch, as every piece's (`openFamilyForms`). The completion
of an answer opens both parts of its sources' dictionaries: what its model wrote is masked against their values too
(`services/masker/src/calls/completion.ts`, `sourceHeld`). The forms keep every surface, not only the first: a name the write tagged
is known by each way the write wrote it. The first surface of an entity is still its form to show, what a tag is given back as.

**A page's registry.** The forms of a page's write -- the masking of a page, `ingest.mask` -- also say where each of its entities
stood: for each tag of its masked text, which surface stood there and whether the page's coreference linked it; and which identities
the masking gave to a writing inside a URL in place of another, a name's or a value's. The sources are not kept, so what a write does
not say could be had only by sending its document again. A derived write (`derived.mask`) has no registry: its text holds tags a model wrote.

## The blob

```
blob = version (1 byte, 0x01) || epoch (4 bytes, big-endian) || nonce (12 bytes) || ciphertext || tag (16 bytes)
```

33 fixed bytes. The ciphertext is AES-256-GCM of the content, as long as it, one byte at the least: a blob is `33 + n`
bytes, `n >= 1`, `n` a function of what the core sees of the write alone (below, "The widths"). The epoch is in
`[0, 2^31 - 1]`: the epoch columns are 31-bit, and a header past that is refused. Nothing else is stored: no scope, no
object, no kind.

## The key

The Space's epoch key `K_enc[workspace, Space, epoch]` is 32 bytes of fresh entropy. Each blob is sealed with a sub-key of
it, one per object kind and epoch:

```
subkey = HKDF-SHA256(IKM = epoch key, salt = empty, info = label || 0x00 || epoch (4 bytes, big-endian), L = 32)
```

| Kind | label (ASCII) |
|---:|---|
| 1 | `gbc/1 registry value` |
| 2 | `gbc/1 family dictionary` |
| 5 | `gbc/1 family forms` |
| 6 | `gbc/1 computation result` |
| 7 | `gbc/1 released answer` |

The salt is empty, which RFC 5869 reads as 32 zero bytes. AES-256-GCM with a 12-byte nonce, random for every seal, and a
16-byte tag. A random 96-bit nonce stays far within the 2^32 encryptions a key that NIST SP 800-38D
allows it: a key is one Space's, of one object kind and one epoch.

## The associated data

Rebuilt by whoever opens the blob from the columns of its row; never stored. A sequence of fields, each written as its
length in 2 bytes, big-endian, then its bytes, in this order:

1. the version, 1 byte (`0x01`), the blob's own;
2. the epoch, 4 bytes, big-endian, the blob's own;
3. the label `gbc/1`, 5 bytes of ASCII;
4. the kind, 1 byte;
5. the workspace (the project), UTF-8;
6. the Space, UTF-8;
7. the object, by kind:
   - kind 1: the entity's id, 16 lowercase hex digits as 16 bytes of ASCII;
   - kinds 2 and 5: the family's id (UTF-8); the Tier 3 namespace, 16 lowercase hex digits as ASCII; the piece number, 2
     bytes; the count of pieces, 2 bytes -- the number and the count of the whole dictionary, both parts;
   - kind 6: the request's results namespace, 16 lowercase hex digits as ASCII; the result's number in its request, 4 bytes, from 1;
     its kind, 1 byte, `1` a number, `2` a boolean, `3` rows; the size of its input, 4 bytes; the families its plan read, the results it
     read among them, 2 bytes, a bit for each family of the exit in its place among `PERSON`, `ORGANIZATION`, `LOCATION`, `EMAIL`,
     `PHONE`, `IDENTIFIER`, `DOMAIN`, `AMOUNT`, `ADDRESS`, `DOB`, `CARD`, the first the lowest bit, so an amount alone is `0x0080`;
   - kind 7: the answer's id (UTF-8); its conversation's id and the id of the turn it answers, as that turn's envelope named them (UTF-8);
     its conversation's owner, the kind and the id of the namespace it is its author's in, `kind:id` (UTF-8); and the families it showed,
     2 bytes, a bit for each as kind 6 writes them, one at the least;
8. the tag schema, UTF-8: `gbtag/1` for this masker's material.

Integers are unsigned and big-endian. Every text field is a well-formed string, not empty, of at most 65,535 bytes of
UTF-8 (a lone surrogate has no UTF-8 and is refused, never replaced). The piece number is from 1 to the count, and the
count from 1 to 151 (below, "Pieces"). The Space is never empty: the registry's values are per Space.

## The widths

The core stores every blob and reads its length. So every value takes a **slot** as wide as its kind gives, whatever the
value: no length the core stores, nor the number of pieces a write takes, is a function of a value. What sizes a family's
content is its **shape**, what the write's masked text shows the core already: each Tier 1 and 2 tag, by its id -- its type
and how many times it stands --, and each Tier 3 type's counters of the write's own namespace, its first and its last; and
whether the write is a page's, whose forms hold its registry. An id written under two types takes the type of the wider cap,
the first in the order of the types between two of one.

A slot of width `w` is its **mark**, 2 bytes, then `w` bytes: the mark `0` holds no value -- a hole, a place unused --, its
bytes zeros; `1` to `w` a value of that many bytes of UTF-8, zeros after it; `0xffff` a value past `w`, **too_long**, its
bytes zeros, but a page's name's marks (below, "The marks"). Any other mark is refused (`bad_slot`). The widths:

| What | Width |
|---|---:|
| a registry value's canonical (kind 1) | 1,024 |
| a family's surface, a Tier 3 value: its family's cap | `PERSON` 64, `ORGANIZATION` 128, `LOCATION` 64, `EMAIL` 256, `PHONE` 128, `IDENTIFIER` 128, `DOMAIN` 256, `AMOUNT` 64, `ADDRESS` 128, `DOB` 64 |

The caps are the sealed rendering's (`packages/seal/src/formats.ts`, `FAMILY_CAPS`): a surface or a Tier 3 value past its
family's cap is held as too_long, as the rendering holds it, and opens as none -- its tag stays a tag, its length shows
nowhere --, a page's name with the words of its canonical it writes short. A canonical is never too_long: 1,024 bytes is the
most of any value, past which the masking redacts it and mints no identity, and a person's erasure and the identity
step read every canonical. A canonical past its width is refused (`value_too_long`), as an empty one is (`value_empty`).

## The content

A **varint** is an unsigned LEB128: 7 bits a byte, the low group first, the high bit set on every byte but the last;
minimal (a last byte of 0 is refused unless it is the only byte); at most 5 bytes and `2^32 - 1`. An id is the entity's id,
the first 8 bytes of its commitment, written as its 8 bytes. An entity's type is a byte: `1` PERSON, `2`
ORGANIZATION, `3` LOCATION, `4` EMAIL, `5` PHONE, `6` IDENTIFIER, `7` DOMAIN. No compression, and no padding: a
content ends with what it holds, and a byte past it is refused (`bad_length`).

**Kind 1**: the content is the canonical's slot alone, 1,026 bytes.

**Kind 6** is a fixed layout, its length a function of the result's kind and the size of its input alone (below, "A computation's
result").

**Kind 7**: a frame of the released place alone, as `docs/architecture/formats/client.md` lays it out ("The released answer"): the
section's head, 5 bytes -- its place, 5, in 1 byte, then its index, 0, and its count of slots, 0, in 2 bytes each --; then where the
answer comes from, 1 byte; whether it is complete, 1 byte; its total, 4 bytes; its text's length, 2 bytes, and its text in 8,192 bytes
whatever its length, zeros after it; how many candidates each of its four lists holds, 2 bytes each, in the order rows, reads, units,
handles; and a byte for each of its candidates. It is 8,213 bytes and one for each candidate, so that no blob tells how long the
answer is. A content that is not such a frame is refused, `bad_released`.

**Kind 2, a family's Tier 3 values**: a run for each Tier 3 type of the shape, in the order of their codes -- `0x01` AMOUNT,
`0x02` ADDRESS, `0x03` DOB --, each type once: its code, its first counter (varint, from 1), its count (varint, from 1), then
a slot at its type's cap for each counter from the first, in order, a counter with no value a hole. A write whose shape has
no Tier 3 counter has no values part.

**Kind 5, a family's forms**: `0x10`; the count of the dictionary's pieces that are forms, 1 byte (below, "Pieces"); the
flags, 1 byte, `0x01` where the write is a page's and the part holds its registry, every other bit 0; the count of entries
(varint), its rooms among them; then a room for each entry a person's erasure took out, first, in their order (below,
"Rooms"); then an entry for each Tier 1 and 2 id of the shape, in increasing id (bytewise), each once:

```
entry    = id (8) || type (1) || stands (varint, from 1) || surface{stands}  [ || occurrence{stands} || pairs (2) || pair{stands} ]
surface  = a slot at the type's cap
occurrence = 2 bytes: (place × 4 + detected) × 2 + linked
pair     = 8 bytes: an id in whose place this id's writing stands, or 8 zeros
```

The bracketed fields stand in a page's part alone. An entry's surfaces are every surface the write gave the entity, held
first, in the order the write gave them -- its first, its form to show --, one surface once, then slots of none: never a
value after a slot of none (`bad_slot`). In a page's part each occurrence is a time the id's tag stands in the masked text, in
their order: the k-th occurrence the k-th time it stands. Its place is that, among the entity's held surfaces and from 0, of
the surface that stood there in the clear, under 8,192; its type the one the masking's reading detected there, a name's --
`0` none, `1` PERSON, `2` ORGANIZATION, `3` LOCATION: the model's reading there, or, where the name was carried there from
another mention, that one's; none where a card's words alone, read out of any context, gave the name a type --, never the type the
identity is saved under, which its tag carries; it is linked where the
coreference gave it another canonical than its own span's. An entry that holds no surface, a room among them, holds every
occurrence `0`, which is none. The pairs: their count, 2 bytes, at most `stands`, then that many ids,
in increasing id, each once, then zeros to `stands` of them: each an identity in whose place a writing of this id inside a
URL stands, under its span's type -- a name's, an e-mail's, a phone's, an identifier's, a username's among them, or a
domain's --, maybe none of the write's entities: a name it leaves in clear elsewhere, a value no other writing of it holds.
No key of that identity reaches the writing's, and an erasure that confirms it reaches the writing by the core's relation
of the pair, which `ingest.mask` answers in clear (`core.url_writings`).

A **derived write**'s entries hold its own writings of each name first, then its sources' first forms of it: its shape stands
each tag as many times as it stands in the write's texts, a form a standing; its part holds no registry. Its sources' other
forms stay in their own writes, which the write names and a later masking reads beside it.

**Rooms.** A person's erasure leaves of each entry of hers a room: an entry whose id is 8 zeros, which no entity's id is
(an id is 8 bytes of a commitment), of her entry's type and standings, its every slot none, and in a page's part its every
occurrence `0` and no pair. So the write keeps its length, and no byte of it names her. The rooms stand before every entry of
an id, in increasing type, then standings, two alike in either order: where her entry stood among the others, a function of
her id, is lost with it. The shape holds them apart from its ids, by their type and standings alone.

**The marks.** A page's name held too_long -- a surface of an entry of type `1`, `2` or `3` in a page's part -- keeps in its
slot the words of its identity's canonical it writes short, so that the persons' veto reads it as it reads a name within its cap:
the slot's first 64 bytes are a bit for each place of the canonical's words, split at its spaces and counted from 0 -- 512
places, the most words of 1,024 bytes --, the place `k` the bit `0x80 >> (k mod 8)` of the byte `k div 8`, set where the
surface writes that word short as the veto reads it (`services/masker/src/tags/vetoes.ts`, `formInitials`: a word of one
character, or one a full stop follows within the name, not a particle). Each place of such a word is set, a word the canonical
holds twice at both, and none past its last word; a name that writes none short holds zeros and opens with no places. The
slot's bytes past the 64 are zeros, as every other slot held too_long is: a derived write's, another type's, a Tier 3
value's. The parser reads the places, and cannot tell a place past the canonical's words, which is a blob apart.

**The encoder writes one encoding per content**: its fields as above, every value
in its slot, the least varints. It refuses what the shape has no room for, `bad_shape`: a form or a pair of an id the shape
does not show; more surfaces of an id than it stands; a Tier 3 value at a counter outside the shape's run of its type; a page's
id that holds surfaces and as many occurrences as it does not stand; a registry in a part that is not a page's; marks on a
form that is no page's name held too_long, or of places not increasing from 0 to 511, or of none; rooms out of their order. An
occurrence of an id that holds no surface, the shape's or not, is `bad_occurrence`; an id of the shape of 8 zeros, a room's,
`bad_id`.

**The parser refuses**, each with its code (below): a code it does not know where a run, a part or an entry opens; a
length, a count, a varint or an id that runs past the content; a varint not minimal or past 32 bits; UTF-8 that is not valid
(overlong, a surrogate, a cut sequence, a stray continuation); a Tier 3 run of a code not higher than the run's before; a
first counter of 0, a count of 0, or a last counter past `2^32 - 1`; a slot's mark past its width and not too_long, a value
after a slot of none; a byte of a slot past its value, or past a page's name's marks, that is not 0, and a pair's byte past
the pairs' count that is not 0 (`nonzero_padding`); an entry of an id not past the one before it
(`ids_out_of_order`, or `duplicate_id` for the same), a room after an entry of an id or after a room of a later type or more
standings (`ids_out_of_order`); a room holding a surface, held or too_long (`bad_slot`), or a pair (`bad_shape`); an entity
type it does not know; an entry that stands no time; one surface of one id twice (`duplicate_form`); an occurrence whose
place is past its entity's held surfaces, or one other than `0` of an entry that holds none (`bad_occurrence`); a pairs'
count past the entry's standings, an id of a pair not past the one before it; a family's first piece that does not open with
`0x10` and the count of its forms pieces, a count of 0, or one other than the forms pieces given; flags other than `0x00` and
`0x01`; a byte past the last entry of a forms part (`bad_length`), and past the last run of a values part, which is read
as a run's code.

**The parser accepts**, since each has one reading: a hole anywhere in a run, the first and the last counter included; a
derived write's entry that holds no surface; a part's pieces cut elsewhere than the encoder cuts them, each a piece of the
stream in its order (below, "Pieces"). The vectors have each of these under `accepted`: a parser made stricter than this
text refuses a valid blob. It accepts too an occurrence of any of the four detected types, whatever its entity's: one of
another class with a type, which the masker never writes, is the reader's to refuse.

## Pieces

A part's content is one stream, cut in pieces of one family: each piece's content is at most the cap less
the 33 fixed bytes, every piece full but the last. The cap of a blob is 18,000 bytes, its 33 fixed bytes included; at most
151 pieces in all, the most the densest page within its content's bound takes, so that every page within it is sealed: its
forms part with 512 entries (the most
identities a request names) standing 10,000 times in all (20,000 units of content, each tag a character and a separator at the
least), each standing at the widest family's slot, 258 bytes, its occurrence and its pair's place -- 2,686,661 bytes, 150
pieces -- and a piece of its own for its values. A dictionary that needs more is refused, `too_many_pieces`; the ingest answers
it `dictionary_too_large`. Since a stream's length is a function of the write's shape, so is the number of its pieces, and the
forms' count of pieces fits its byte.

**A family's pieces** are its forms, then its values, numbered as one dictionary from 1 to the count, both parts in the
count. The forms take one piece at least, the first, whose second byte is the count of the forms pieces; the values start in
a piece of their own after the last piece of forms, and take none where the shape has no Tier 3 counter. The core stores
the pieces opaque and in their order: no column tells the parts apart, and none needs to, since the first piece says where
the forms end.

Each piece's associated data holds its number and the count, so the opener needs every piece, in the order of its
number: one missing or one more changes the count and fails the tag of every piece; two swapped fail the tags of those
two. Either way the dictionary is refused. The pieces of one dictionary are of one epoch.
A part is read from its pieces' contents joined in order: a cut elsewhere than the encoder's has one reading, the stream it
joins to.

**What the parts show the core**: each part's length, and so each piece's and their number, is a function of the shape --
the tags of the masked text, their types and standings, the Tier 3 counters -- and of the cap alone. Two writes whose
values differ and whose masked texts show one shape store the same bytes of length, a value past its cap among them. A
person's erasure seals a write again with each entry of hers a room, the pairs that name her none and her values holes, so
that its length stays and no id of hers is left in it. The pieces are bound to their write by its namespace, not to one
sealing: two sealings of one dictionary under one namespace would open mixed, which one dictionary a namespace rules out.

## A computation's result

What an operation on Tier 3 values came to (`services/masker/src/calls/compute.ts`), sealed under the
epoch key of the first Space of the request that asked for it. The core carries it with its handle, its kind and the size of its input,
and nothing a model reads of it depends on a value: so its length is a function of its kind and that size alone. Integers are unsigned and
big-endian; a value is an IEEE 754 binary64, big-endian, finite, `+0` for zero; a unit is 8 bytes, its UTF-8 (`''` none, `%`, a
currency's ISO 4217 code, or `$` or `¥`, signs that name several currencies) and zeros after it, read through one table of those units
(`packages/seal/src/units.ts`) and written as two words drawn from it, so that a unit's bytes take the same steps whatever unit they hold.

| Kind | Body | Bytes |
|---|---|---:|
| a number | its state, 1 byte (`0` undefined, `1` defined); its value; its unit; the operands it rests on not read whole, an earlier result one operand, read whole where it read all it rests on, 4 bytes; all of them, 4 bytes; its branch, 1 byte | 26 |
| a boolean | its state, 1 byte (`0` undefined, `1` no, `2` yes); the operands it rests on not read whole; all of them; its branch, 1 byte | 10 |
| rows | the rows of its input not read whole -- and those whose test is undecided, by a value not read whole or by units that do not agree --, 4 bytes; all the rows of its input, 4 bytes; then for each place of its input, in order: selected, 1 byte (`0` or `1`); its rank in the result's order, 4 bytes, `0` when not selected; read, 1 byte; its value; its unit; then its branch, 1 byte (`0` none, `1` a choice's yes, `2` its no) | 9 + 22 a place |

Then the 0 byte and zeros to the least multiple of 32 that holds them, its layout's own. A rows result is a mask and an order over its
input's places, never the rows chosen: every place stands, its value as read carried on, so that an operation on the result needs nothing
else. The size of a rows result's input is the size of a rows input's places, a listing's rows or an earlier result's own size.

**A choice's branch.** Every result's last byte names the branch a `choose` took -- `1` the condition's yes (`whenTrue`), `2` its no
(`whenFalse`) --, of a number, a boolean or rows, its result not defined among them, so that a reader says which side its value is of. A
choice between two rows results is laid over the larger of their sizes, its places the chosen one's input's, those past it empty, so that
a reader maps the places to that branch's own rows when the two list different rows. Every other result, and a choice whose condition is
undefined, holds `0`; an operation on a choice's result names none of its own. The byte is the sealed content's, private, and fixed:
whatever it names, a result's length is its kind's and size's.

**One encoding per result.** The parser refuses, `bad_result`: a state or a flag of no value of its own; an undefined number, or a place
not read, holding a value other than `+0` or a unit; a value that is not finite; the operands not read past all of them, all of a rows
result's past the size of its input; a place selected and not read; the selected places' ranks other than 1 to their count, each once,
and a rank on a place not selected; a branch of no value; a unit's bytes after its first 0 other than 0, and a unit none of the table's. A
unit's text that is no UTF-8 is `invalid_utf8`; the 0 byte or the padding other than zeros, `nonzero_padding`; and before it is opened, a blob of another length than
its kind and size fix, `bad_length`.

## Opening, in order

1. The header: a blob of `33 + n` bytes, `n >= 1`; version 1; an epoch at most `2^31 - 1`. The core reads the epoch
   here to bring that epoch's key. A dictionary's pieces are all of one epoch.
2. The sub-key of the kind and the header's epoch; the associated data of the context given, the header's version and
   epoch, and, for kinds 2 and 5, the piece's place among the pieces given. A kind other than 1, 2, 5, 6 and 7 is refused here.
3. AES-256-GCM: a tag that does not verify is `material_unauthentic`, whatever is wrong: another key, another
   context (a workspace, a Space, an object, a piece, a kind, a schema), a header rewritten, a bit changed.
4. The content, by the strict parser: kind 1 a slot of its width exactly, kind 6 its layout, kind 7 a frame of one section, its
   released place, index 0, no slot, as the frame's reader reads it, a part its pieces' contents joined.

**A family's dictionary** is opened from every piece, in the order of its number: the first as kind 5, whose second byte
says how many pieces are forms; those as kind 5; the rest as kind 2. **Its forms alone**, a page's registry among them,
are opened the same way and stop there: the values' pieces are never opened, nor read, and their sub-key never derived,
so that a values' piece no key opens, or one the parser would refuse, does not keep the forms from opening. A piece in
another place, or of the other part, fails its tag; so does a count of forms pieces that is not the truth, which opens a
piece of one part as the other.

## The codes

| Code | When |
|---|---|
| `bad_key` | an epoch key that is not 32 bytes |
| `bad_epoch` | an epoch that is not an integer in `[0, 2^31 - 1]` |
| `bad_context` | a context field missing, empty, not well formed, longer than 65,535 bytes, or of the wrong shape (an id or a namespace that is not 16 lowercase hex, a piece); an object kind other than 1, 2, 5, 6 and 7 |
| `bad_random` | a source of nonces that did not give 12 bytes |
| `cap_too_small` | a cap that holds no piece: under 36 bytes, the 33 fixed and a forms part's three first |
| `value_empty` | a value, a Tier 3 value, a form or a canonical of length 0 (sealing); a slot of kind 1 that holds none (opening) |
| `value_too_long` | a canonical past 1,024 bytes, sealing or opening |
| `value_not_well_formed` | a value that is not a well-formed string (sealing) |
| `bad_counter` | a counter that is not an integer from 1 to `2^32 - 1`; a run's first counter of 0, its count of 0, or its last counter past `2^32 - 1` |
| `duplicate_counter` | two Tier 3 values of one type and counter (sealing) |
| `bad_id` | an id that is not 16 lowercase hex, or an id of the shape of 16 zeros, a room's (sealing) |
| `duplicate_id` | one pair twice; an entry of the id before it (opening) |
| `duplicate_form` | one surface of one id twice, in a family's forms, sealing or opening |
| `bad_type` | a Tier 3 type outside the schema (sealing) |
| `bad_shape` | a shape out of its form, or a content the shape has no room for (above, "The content"), sealing; an entry that stands no time, a pairs' count past its standings, or a room's pair, opening |
| `too_many_pieces` | more than 151 pieces, sealing or opening |
| `no_pieces` | a dictionary opened from no piece |
| `bad_length` | a blob of 33 bytes or fewer; a computation's result of another length than its kind and size fix; a slot of kind 1 of another length than its width; a byte past the last entry of a forms part |
| `unknown_version` | a version byte other than 1 |
| `epoch_out_of_range` | a header epoch past `2^31 - 1` |
| `piece_epoch_mismatch` | the pieces of one dictionary of more than one epoch |
| `material_unauthentic` | the tag does not verify |
| `truncated` | a read past the content |
| `varint_not_minimal` | a varint with a last byte of 0, not alone |
| `varint_too_large` | a varint past 32 bits |
| `unknown_run_type` | a code not of the content where a run opens: a values part's Tier 3 run |
| `runs_out_of_order` | a Tier 3 run of a code not higher than the one before |
| `ids_out_of_order` | an entry of an id lower than the one before; a room after an entry of an id, or after a room of a later type or more standings; a pair lower than the one before it |
| `unknown_entity_type` | an entity type outside 1 to 7 |
| `invalid_utf8` | a value that is not valid UTF-8 |
| `bad_slot` | a slot's mark past its width and not too_long; a value after a slot of none; a room's surface |
| `nonzero_padding` | a slot's byte past its value or a page's name's marks, or a pair's past the pairs' count, that is not 0; kind 6's 0 byte or padding other than zeros |
| `padding_too_long` | a computation's result longer than its kind and size fix |
| `bad_forms_part` | a family's first piece that does not open with the count of its forms pieces; a count of 0, or other than the forms pieces given; flags other than `0x00` and `0x01` |
| `bad_occurrence` | an occurrence whose place is past its entity's held surfaces, or other than `0` of an entry that holds none; an occurrence with no mark of the coreference, or whose detected type is none of PERSON, ORGANIZATION, LOCATION and null (sealing) |
| `bad_result` | a computation's result out of its layout, sealing or opening (above, "A computation's result") |
| `bad_released` | a released answer that is no frame of its released place alone, sealing or opening |

## The vectors

`services/masker/src/codec/vectors.json`, written by `services/masker/src/codec/testing/vectors.ts`. The keys `test` (the bytes `0x00`
to `0x1f`) and `other` (`0x20` to `0x3f`) are no real key. Hex is lowercase; every character outside ASCII in a text is a JSON escape.
For each `positive` vector: the kind, the key, the epoch, the context, the shape where the kind has one, the content, the cap (when not
18,000), the nonces the sealer drew in order, and for each piece the sub-key, the associated data, the plaintext and the blob, so that an
implementation can be checked stage by stage; a family dictionary's pieces each name their kind, 5 or 2. Sealing the content in its shape
with those nonces gives the blobs; opening them gives the content, and a family's dictionary its shape. Among them, two family dictionaries of one shape whose values differ
in length and pass their caps, whose blobs are of one length, and rooms a person's erasure left. The `formsAlone` vectors are a family dictionary's blobs opened for their
forms alone, one of them with a values piece no key opens. The `accepted` vectors are valid contents a parser opens to the content given, a
part cut elsewhere than the encoder cuts it among them; the `negative` ones are blobs, with their context and key, that a parser refuses with the code given:
kind 2 opens a family dictionary whole, kind 5 its forms alone. A computation's result's vectors (kind 6) give its context with its
results namespace, number, kind, size and families, and its content as the result opened. An encoder and a parser that import nothing of
the codec read every vector of a family's dictionary (`services/masker/src/codec/testing/formsReader.ts`).
