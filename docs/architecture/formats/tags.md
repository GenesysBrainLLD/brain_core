# gbtag/1

This page covers `gbtag/1`, the tag schema of the masker, enough to reproduce it from this text and
`services/masker/src/tags/vectors.json` alone. The code is in `services/masker/src/tags/`, but for the grammar of the tags,
their escape and decoding and the Unicode reading, which are in `packages/gbtag/src/` (`grammar.ts`, `escape.ts`,
`unicode.ts`), the package the core reads tags with too. Strings are UTF-16 in the code and UTF-8 on the wire; offsets are
UTF-16 code units, end exclusive.

## Unicode

The format reads Unicode 17.0. Its Character Database, UCD 17.0.0, is what the rules below mean by NFC, NFD and NFKC
(UAX #15); by the lowercase and the uppercase, the full default case conversion of the Unicode Standard's section 3.13
(SpecialCasing.txt's unconditional mappings and Final_Sigma, no language's); by a category (General_Category); by
default ignorable (Default_Ignorable_Code_Point); and by a match in any case, a regular expression's with ECMAScript's
`i` and `u` flags: two code points match when their simple case foldings (CaseFolding.txt, C and S) are equal. A
letter is a code point of category L, a mark of M, a number of N, a dash of Pd, a capital of Lu, a lowercase letter of
Ll. A space is U+0009 to U+000D, U+0020, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 or
U+FEFF (ECMAScript's `\s`); a line break is U+000A to U+000D, U+2028 or U+2029; a horizontal space is a space that is
no line break.

A code point Unicode 17.0 assigns to no character (category Cn, the noncharacters among them) or to private use (Co)
is read as the noncharacter U+FFFF is, whatever a later version assigns there: no normalization and no case changes it,
and it is no letter, mark, number, dash, space or capital. The canonical and the extension read a text with U+FFFF in
place of each such code point, U+10FFFF for one outside the BMP, so that offsets stay. The escape's view leaves out
those of them Unicode 17.0 lists as default ignorable -- U+2065, U+FFF0 to U+FFF8, U+E0000, U+E0002 to U+E001F,
U+E0080 to U+E00FF, U+E01F0 to U+E0FFF -- and reads any other as a character outside its alphabet.

On a runtime at or above 17.0, normalization needs nothing more: by Unicode's Normalization Stability policy the normal
forms of a string of assigned characters are the same in every later version. Case and the categories have no such
policy -- a later version may give an existing letter a new lowercase, or move a character to another category --, so
the masker refuses a runtime older than 17.0, and on a later one checks at its start that the runtime reads every
character 17.0 assigns as 17.0 does: the reading below, hashed with SHA-256, must be
`services/masker/src/tags/vectors.json`'s `unicode.readingSha256`, or the masker refuses the runtime. An update of Unicode
never changes a canonical or an escape of gbtag/1: one that would is refused, and a format that read another version would
be another schema.

The reading of a code point is one line, `<cp>;<NFD>;<NFKC>;<NFC>;<lower>;<capital>;<view>;<classes>;<ascii>` and a
line feed, for every code point whose category is not Cn, Co or Cs, ascending. `<cp>` is its hex in capitals; each of
`<NFD>` to `<lower>` the hex code points, space-separated, of that form of the code point alone (alone, a capital sigma
lowercases to the small sigma); `<capital>` is `1` when its lowercase is not itself and its uppercase is, else `0`;
`<view>` its view in the escape (below), empty when the view leaves it out, else its characters while they are `A` to
`Z` or `0` to `9`, then `_` or, for any other, `#`, and nothing after that; `<classes>` thirteen `0` or `1`: a letter,
a mark, a number, a dash, a capital, a lowercase letter, a space, default ignorable, Cased, Case_Ignorable, a letter,
mark or number in any case, a dash in any case, a decimal digit (Nd: the e-mail and the domain detectors read it, and
their canonicals are identities); `<ascii>` the letter `a` to `z` it matches in any case, or nothing.

## Keys

The workspace's root is 32 bytes, held by the masker alone. Seven stable keys derive from it by HKDF-SHA256 (RFC 5869):
the root is the input key material, the salt is empty, the info is the label, and each key is 32 bytes.

| Key | Label | Used for |
|---|---|---|
| `K_tag` | `gb/1/tag` | the commitment and the id of an identity |
| `K_lookup` | `gb/1/lookup` | the `ml1_` keys, the `mw1_` keys of a person's name's words, and the `nk1_` keys of a generation's classes' names |
| `K_idem` | `gb/1/idem` | the keyed fingerprint of an operation's idempotency |
| `K_erase` | `gb/1/erase` | the `ek1_` and `ec1_` keys of a name a profile leaves in clear |
| `K_vocab` | `gb/1/vocab` | the entries of a project's clear vocabulary |
| `K_judge` | `gb/1/judge` | the keys of the identity step's archives' rows, and of a name's equality keys in them |
| `K_archive` | `gb/1/archive` | the seal of those rows (`services/masker/src/identity/archives.ts`) |

The test root is the bytes 0 to 31 (`services/masker/src/tags/testing/testKeys.ts`); every vector is under it.

## Identity

The class of a type: `PERSON`, `ORGANIZATION` and `LOCATION` are `name`; `EMAIL` is `email`, `PHONE` `phone`,
`IDENTIFIER` `identifier`, `DOMAIN` `domain`. The message is three parts, each written as its length in UTF-8 bytes in
decimal, a colon, then its bytes: `gbtag/1`, the class, the canonical. For `PERSON` and `alice walker`:
`7:gbtag/14:name12:alice walker`. The commitment is HMAC-SHA256 under `K_tag` of the message, 64 lowercase hex; the id is
its first 8 bytes, 16 lowercase hex. A canonical is never empty and never holds a lone surrogate.

## The lexicon

English only (`services/masker/src/tags/lexicon.ts`).

- The titles: mr, mrs, ms, miss, mx, dr, prof, sir, dame.
- The generational suffixes: jr, sr, ii, iii, iv.
- The surname particles: de, di, da, del, des, du, dos, das, van, von, der, den, ter, ten, le, la, mac, mc, st, ste,
  saint, sainte, al, el, bin, ibn, bint, abu, ben, bat, ap, af, zu, vom, zum, zur.
- The legal forms, each its code and the words written as it: inc (incorporated), corp (corporation), co (company), ltd
  (limited), llc (limited liability company), llp (limited liability partnership), lp (limited partnership), lllp
  (limited liability limited partnership), pllc (professional limited liability company), plc (public limited
  company), cic (community interest company), ulc (unlimited liability company, unlimited liability corporation), dac
  (designated activity company), clg (company limited by guarantee), pty, pte, pvt, sdn, bhd, gmbh, ag, kg, se, sa,
  sas, sarl, nv, bv. A spelling of a form is one of its words -- spaces between the words of several --, or its code's
  letters, each followed by an optional `.` ("L.L.C.", "LLC." and "LLC" are `llc`).

A word is a generational suffix alone when its lowercase, every `.`, `,`, `;` and `:` taken out, is one; a title or a
particle when its lowercase, a final `.` taken out, is one.

## The span's extension

Before the canonical the masker moves the border of a name's span over the affixes the rules read, so that they do not
depend on where the NER put it. A spelling or a suffix matches in any case, and only where no letter, mark or number,
nor a `.` or a dash and one of these, each in any case, comes right after it.

- A person, to the left, title by title: right before the span, spaces, or a `.` with or without spaces after it, after
  a run of ASCII letters that is a title and begins with a capital, the code point before that run no letter, mark or
  number. The span then starts at the title.
- A person, to the right, one generational suffix right after the span, after a comma with any spaces around it or
  after spaces; `iii` is tried before `ii`, and `jr` and `sr` take an optional `.`, a roman numeral none. When the
  spaces or the comma before it hold a line break, it is taken only if it ends its line: after it, horizontal spaces,
  then a line break or the end. Otherwise, after a comma, it is taken unless the first character after it on its line,
  past horizontal spaces, is a letter that is no lowercase letter, or a number; otherwise always. And first, a span that
  ends with such a suffix on a line of its own ends where that comma or those spaces begin unless its line ends right at
  the span's end, read there: a `.` the span leaves out after the suffix is on the line. The suffix after the span is
  then tried as above, so a span over `John Smith`, a line break and `Jr`, the dot after it left out, ends after the
  dot.
- An organization, to the right, its legal forms one after another: after a comma with any spaces around it or after
  spaces, a spelling of a form that begins with a capital, the longest where several match.
- A location, never.

## The canonical of a name

Rules 1 to 10, in this order, on the extended span's text read as the Unicode section says. The type decides
rules 3, 5, 6a and 8, so the same surface typed otherwise may have another canonical.

- **1.** NFKC, then every soft hyphen (U+00AD) taken out, with no space in its place and with the line's break that
  follows one: a reader sees it only where a line breaks the word it parts.
- **2.** The spaces at both ends removed, every other run of spaces one U+0020.
- **7b**, right after 2: at the head, a run of `(`, `[`, `{`, U+00AB, U+201C, `"`, `'` and U+2018, then the spaces
  after it, removed; at the end, the longest run of spaces and of `,`, `;`, `:`, `)`, `]`, `}`, U+00BB, U+201D and `"`
  that holds one of those characters, removed.
- **3.** A person's "Last, First" turned around. The text is cut at its commas, each part without the spaces at its
  ends; a part is a name when it is a letter, then letters, marks, `'`, U+2019, `.`, `-` or U+0020, and its words are
  its runs of non-spaces. Two parts, both names of at most three words, the second no generational suffix alone: the
  second, a space, the first -- and when the second has two words or more and its last is a generational suffix alone,
  that suffix goes at the end (`Smith, John Jr.` is `John Smith Jr.`). Three parts, the first two names and the third a
  generational suffix alone: the second, the first and the third, a space between each. Anything else stays.
- **4.** The lowercase.
- **5.** A person's titles, judged on the text before the lowercase. A title at the head of a text is a run of ASCII
  letters that is a title, then a `.` and any spaces, or spaces. While what follows the titles taken so far opens with
  one: let the rest be what follows that title, without the spaces at its ends, and stop if it is empty; take off every
  title at the head of the rest; of its words, leave out each that is a title; stop unless the first word is a full
  given name and another is no generational suffix alone; otherwise that title is taken. The titles taken, ASCII, are
  cut from the head of the lowercase text. A word is a full given name unless it: is a particle; holds a `.`; is two or
  more groups of letters and marks joined by dashes, one of them holding a single letter, its marks aside (J and
  U+0301, which NFKC does not compose, then `-Paul`, is such a word); has one letter, or two, or three that are all
  capitals (a capital here: its lowercase is not itself and its uppercase is); or, its letters lowercased, in NFD,
  without their marks, holds none of `a`, `e`, `i`, `o`, `u` and `y`.
- **6a.** A person's final possessive: an apostrophe -- `'`, U+2019, U+2018, U+02BC or U+0060 -- then `s`, at the end,
  removed.
- **6.** Every apostrophe of 6a removed, with no space in its place.
- **7.** Each `&`, with the spaces around it, written ` and `.
- **8.** A company's legal forms: while the text ends with a spelling of a form after spaces or commas, or is one, the
  longest such spelling goes, with the spaces and commas before it, and its code is kept; the result is what remains,
  then the codes in the order they stood, a space between each.
- **9.** Every character that is no letter, number, mark or space becomes a space; the spaces collapsed and trimmed.
- **10.** NFD, the marks removed, NFC: diacritics folded last.

The canonical is not a fixed point: rule 5 reads a word's capitals and dashes, which the lower-cased canonical has lost;
rule 8 writes a legal form's code before rule 9 takes off the punctuation behind it (`Acme Limited!` gives `acme limited`,
whose own canonical is `acme ltd`); and an invisible character at the head keeps the title's rule from seeing the title.
So a canonical is never canonicalized again.

## Tags

```
TAG     = TIER12 | TIER3 | CARD | PENDING
TIER12  = "[" ("PERSON" | "ORGANIZATION" | "LOCATION" | "EMAIL" | "PHONE" | "IDENTIFIER" | "DOMAIN") "_" HEX16 "]"
TIER3   = "[" ("AMOUNT" | "ADDRESS" | "DOB") "_" HEX16 "_" COUNTER "]"
CARD    = "[CARD_*" DIGIT DIGIT DIGIT DIGIT "]"
PENDING = "[PERSON_PENDING_" COUNTER "]"
HEX16   = 16 ( "0".."9" | "a".."f" )
COUNTER = ( "1".."9" ) *5( "0".."9" )
```

The Tier 3 namespace (`HEX16` of `TIER3`) is 8 random bytes the masker draws for each write of a family, in lowercase
hex; nothing else enters it.

A write's `COUNTER`s count each Tier 3 type from 1, one counter for each surface the write masks under a Tier 3 tag, as
written, in the order the surfaces first stand; a value redacted for its length (over 1,024 bytes, `[REDACTED]`) takes
none. A date of birth, an amount and an address are keyed so in every script of their digits: the same writing twice
in a write is one counter, and a value written with a digit of another script, another mark, letter, sign or
separator is a counter of its own, whatever value its reader takes either for (`services/masker/src/pipeline/mask.ts`).
A write's dictionary holds each counter's surface, so that every occurrence decodes as written.

## The escape

The escape character is U+27E6. A tag form opens with a bracket: `[`, or one of the five a model may copy as one --
U+FF3B, U+3014, U+FE47, U+FE5D, U+FE39, the forms whose NFKC is `[` or U+3014. Each bracket has its escape: `[` one
U+27E6; U+FF3B U+27E6 then `!`, U+3014 U+27E6 then `^`, U+FE47 U+27E6 then `~`, U+FE5D U+27E6 then `=`, U+FE39 U+27E6
then `?` -- a code that is no letter or digit, so that the word after it stays a word of its own for what reads the
escaped text. A tag form follows a position when, on the normalized view of the characters from there, a capital `A` to
`Z` comes first, then capitals or digits `0` to `9`, then `_`. The view of a character is nothing when it is default
ignorable or a mark; else its NFKC in uppercase, with what is default ignorable or a mark left out.

Escaping a clear text, in one pass: U+27E6 becomes two of it; a bracket a tag form follows becomes its escape; every
other character stays.

Decoding a masked text, in one pass from the left: two U+27E6 are one; U+27E6 then one of the five codes is that
code's bracket; one U+27E6 is `[`; a strict `TAG` is its value, or itself when it has none; every other character
stays. A value is never read again. The value of a span over escaped text is the span with its escapes undone (the
same pass without tags); a span never cuts an escape of two characters.

## ml1_

For an identity of the class `name`: the words of its canonical, leading titles and trailing generational suffixes left
out; the first word is the component `first`, the last `surname`, a single word both. Each component gives one key: `ml1_`
and the HMAC-SHA256 under `K_lookup` of `PERSON|<component>|<word>`, 64 lowercase hex; where its word has fewer than 3 code
points, or there is none, of `NONE|<component>|<id>`, the identity's id in its 16 lowercase hex. Every such identity has
the two pairs. A pair names the identity's id.

## mw1_

For an identity of the class `name` the masker proposes as a person: each word of its canonical, as Unicode's word segmentation
(UAX #29) reads it -- every script's words, of any length --, its titles and generational suffixes left out as its `ml1_` components'
are, and its initials, each a word of one letter of an alphabet (a syllable of Han's or Hangul's a word), gives one key: `mw1_` and the HMAC-SHA256 under `K_lookup` of `PERSON|word|<word>`, 64 lowercase hex; each once, at most 8, the
model's widest span. Every such identity has 8: past its words', the key of `NONE|word|<id>|<n>`, the identity's id and the key's place
from 0, which no word's message is and no other identity holds, so that the keys say nothing of how many words a name writes. The core
keeps them with the identity, never with a passage, and hands them back with the names it hands a question, those of the Spaces its asker
reads, and a chat's turn, the project's newest, so that a word there is read as the name it is a word of.

## nk1_

A generation's name key (`services/masker/src/identity/names.ts`): `nk1_` and the HMAC-SHA256 under `K_lookup` of the generation, in
decimal, a `|` and the key's text, 64 lowercase hex: a key is its generation's, and none stands in two. The texts are a person's
`P|s|<surname>` and `P|i|<initials>|<surname>`, a body's `O|a|<letters>` or `L|a|<letters>`; a class's keys past what its names give,
`X|<root>|<slot>`, which no question sends. Every key of a class names its root.
For generation 7 and `P|s|walker`, the HMAC's message is `7|P|s|walker`.

## ek1_

The erasure key of a name a masking leaves in clear, wholly: `ek1_` and the HMAC-SHA256 under `K_erase` of four parts,
each written as an identity's are (its length in UTF-8 bytes in decimal, a colon, its bytes): `ek1`, `gbtag/1`, `name`,
the canonical of the name under the type it was read as. For `alice walker`: `3:ek17:gbtag/14:name12:alice walker`,
64 lowercase hex after the prefix. It is the imprint of the identity the masker would mint for the name, under another
key: it holds no id and is computed from none.

A person's erasure answers two such keys for each name of hers, whatever the name, in the order of their values: its
canonical's, and the canonical's with every space between two letters of a script that writes no space between words
taken out (`packages/masker-wire/src/erasureText.ts`, `joinedUnspaced`), its other writing, or, where it holds no such
space, its identity's padding key: `ek1_` and the HMAC-SHA256 under `K_erase` of five parts written the same way: `ek1`,
`gbtag/1`, `name`, the empty canonical, the identity's id. No canonical is empty, and five parts never write the bytes of
four, so no padding key is a name's. For the id `613f8968d4aaf415`: `3:ek17:gbtag/14:name0:16:613f8968d4aaf415`.

## ec1_

The key of a piece of such a name, for each of its words in clear: `ec1_` and the HMAC-SHA256 under `K_erase` of three
parts written the same way: `ec1`, `gbtag/1`, the piece. A piece is a word as a person's canonical writes it (the
canonical's rules on the word alone), each of that canonical's words once; one of fewer than 3 code points, or one of the
lexicon's titles or generational suffixes, gives no key. For `alice`: `3:ec17:gbtag/15:alice`.

A person's erasure answers 256 such keys for each name of hers, whatever its words: the most pieces a canonical makes, its
1,024 bytes holding at most 256 words of 3 code points, a space between two. They are the keys of its pieces that no name
before it in the call gave, then its identity's padding keys from place 0, all in the order of their values; a call
names each identity once. A padding key is `ec1_` and the HMAC-SHA256 under `K_erase` of five parts written the same
way: `ec1`, `gbtag/1`, the empty piece, the identity's id, the place in three decimal digits (`000` to `255`). Its
message is 40 bytes whatever the name, and no two identities' padding keys meet. No piece is empty, and five parts
never write the bytes of three, so no padding key is a piece's. For `alice walker`'s first, of the id
`613f8968d4aaf415`: `3:ec17:gbtag/10:16:613f8968d4aaf4153:000`.

## The vocabulary's entries

A phrase a masked text shows in clear (`services/masker/src/tags/vocabulary.ts`: from a word's first character to a word's
last, 1 to 3 words of at most 256 UTF-16 units, a word a run of letters, marks and numbers, its escapes undone, read in
lowercase, a final sigma (U+03C2) then written as a sigma (U+03C3), so that a phrase reads the same whatever follows it,
with every run of white space one space, never across a tag or a `[REDACTED]`) is handed to the core as an entry: the
phrase's number of words, one digit, then the base64url, unpadded, of the first 15 bytes of the HMAC-SHA256 under `K_vocab`
of three parts written as an identity's are: `ve1`, `gbtag/1`, the phrase. For `varrin`: `3:ve17:gbtag/16:varrin`, and the
entry is 21 characters. A text's entries are each once, in UTF-16 order.

With a typed write's entries go those of its records' key (`services/masker/src/pipeline/recordKeys.ts`, `keyEntries`): how each field of
the type's key is written, by which a filter of that field asks its value as the rows write it, where they write it one way. Each begins as
the entry of a phrase does once in 2^24 (`VOCABULARY_KEY_ENTRY`, `packages/gbtag/src/vocabulary.ts`), by which the summary lists it apart
from the phrases, and ends with an HMAC-SHA256 under `K_vocab` of five parts, or, for a field's tag, of seven, written as an identity's are:
`vk1`, `gbtag/1`, the type's name, the field's, and what the row holds. A field that holds one identity's tag whole holds `tag `, the tag's
type and its id, then the value it hides, read as a phrase is, a space between each: its entry is `2`, the id and the base64url, unpadded,
of the first 3 bytes. A field that shows a word whole holds `word `, then the word as the store compares it with a filter's text, each
letter in lowercase by itself and nothing else changed (`storedForm`): its entry is `2word` and the base64url of the first 12 bytes. What
the row holds begins with `mixed ` where the type's rows were not told to the end, and, of a tag, where they, the write's among them, hold
the value under another tag too: no filter asks by that entry alone. A field that holds one tag, whole or beside what it shows in clear, has
an entry of no value: `3`, the id and the first 3 bytes over three parts, `field `, the tag's type and its id; what stands before the tag;
and what stands after it, their escapes undone: by it a filter knows that a row holds what it would ask, another spelling's tag or a part's.
Of a word that they show, a tag's entry says nothing, nor a word's of a tag: one that changed as the other came into its field would tell
the core which tag hides the word. The line on which a record shows its key's word goes with the entries that no count counts, by the last
word of the field's name and the first two of the value's (`linePhrase`): one that is counted is of a row that has no such entry. An erasure
takes a tag's entries off by the id they hold (`services/core/src/repositories/storeErasure.ts`), and from a text that it rewrites all of
them, whose lines it counts. For `varrin` in the field `owner` of the type `lease`: `3:vk17:gbtag/15:lease5:owner11:word varrin`, and
`3:vk17:gbtag/15:lease5:owner17:mixed word varrin` beside rows not told to the end; under the tag of a person:
`3:vk17:gbtag/15:lease5:owner34:tag PERSON 613f8968d4aaf415 varrin` and `3:vk17:gbtag/15:lease5:owner29:field PERSON 613f8968d4aaf4150:0:`.
