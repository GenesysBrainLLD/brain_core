# Limits

This page covers what the product declares it does not do, or does only in part, where a person or an agent using it meets it. The
limits an installation meets are the installation guide's.

## What the masking leaves, joins or splits

Each item below says what the masking's rules do, which holds for every text, what its named-entity model can do -- read a name as another
kind, miss it, split it or join it to the words around it --, or both. What an item says the model does, its examples included, is what a
reading can do, and another text can be read otherwise: check the masked result on input of your own. The masking benchmark's cases are the
files of `tools/masking-benchmark/classes/`, each naming by its `row` the item it measures: the files beside an item's title are its cases,
and the others name [what the masker hides](masking.md#what-the-masker-hides).

### The categories and the profile

- **Six of the thirty categories are offered without a reader in this version**: `personal_date`, `case_number`, `invoice_number`,
  `customer_number`, `cheque_number` and `other_reference`, which no rule and no model reads. Such a value is masked only where another
  reading takes it. Leaving one of these categories in clear masks nothing less, but is stamped on what is masked meanwhile, so that
  masking it again withholds those versions.
- **A change of the profile that withholds versions says how many, not which**: their writers send them again to have them read; a page
  masked under the weaker profile and not built yet ends refused, `masked_under_a_weaker_profile`; and every answer that rested on a
  version it withholds, or on an earlier one of the same document, is retired, with the later answers of its thread, while the turns of a
  conversation stay as they were masked. No read names them, to an administrator or to their writers: a withheld version answers no read
  until its document is sent again.
- **A category a project leaves in clear releases what the model reads only as that category**, even where it is something else; and
  what an organization's name, an e-mail address or a domain left in clear holds by nature stays in clear with it -- an organization's
  places; an e-mail's domain, organization and places; a domain's organization --, where it is not masked elsewhere in the write nor
  among the names the write knows ([below](#identities-one-for-two-and-two-for-one)).
- **Inside a name or a value the profile leaves in clear, the masker looks for what the write masks elsewhere or knows, with three
  exceptions**: a masked person's first or last name alone ("Stone" inside a released "Stone Library", beside a masked "Mary Stone"); a
  name of more than sixteen words; and an amount, a date or a piece of an address with fewer than three letters or digits. These stay in
  clear inside it, and so does a name the project masked before that the write neither masks elsewhere nor knows: a write knows 2,048
  names at the most ([below](#identities-one-for-two-and-two-for-one)).
- **A name the model finds only by reading again, on its own, something the profile leaves in clear is masked only where it stands**:
  under a profile that leaves organizations, addresses, e-mail addresses or domains in clear, the model reads such a name, an e-mail's local
  part or a host's own labels again by themselves. A person or a project's name it finds there is masked in that spot and not carried to
  its other occurrences; written again elsewhere, it stays in clear where nothing else reads it.

### What stays in clear

- **The names given to projects, Spaces, apps and keys, and a Space's description, are stored as written**: no masking reads them.
- **An administrator's declaration of a type is read by the core in clear** before the masker masks it: a name or a value in it that the
  masker does not recognise is stored as written.
- **A secret in a text is not masked**: a password, an API key or a token is no category of the masking, so it is stored, and sent to the
  model provider, as written, unless another reading takes it.
- **A name or a value neither the model nor a rule reads stays in clear.** The masker masks what its readings find; among what it may
  miss are a part of a name written alone, a name the model does not read as a name, and some ways of writing a sum of money. A question, a
  turn and a filter are read by the tags that the stores hold too ([below](#search-answers-and-days)).
- **A name the masker does not read reaches the model provider as written**: the vectors' requests and the ingest's prompts carry a page's
  masked text, and an answer's prompt the rows it reads, so a name no reading found goes in clear. In a page or a memory, a name read
  nowhere stays in clear at every occurrence, even where other pages of the project mask it.
- **A value is masked only where a rule or the model reads it**, but for what the key of a typed write hides
  ([below](#what-is-masked-that-names-no-one-or-as-another-kind)) and, in a question, a turn or a tool's words, what the stores hold under a
  tag: only names are carried to their other occurrences in a text, so a value repeated where nothing reads it stays in clear, and a name
  the model read only in lower case is not carried either.
- **A name masked at one place of a write may stay in clear at another** (`tools/masking-benchmark/classes/inkwell.json`): where another
  value's reading crosses that occurrence, where the model gave the name in small letters alone, or where a rule reads it rather than the
  model. An organization's acronym defined in brackets is masked wherever it is written in its capitals, an everyday word written so among
  them ("IT was late.").
- **A name is carried to its other occurrences only where they are written with a capital, in capitals, or in a script with no case**: the
  same name written in small letters elsewhere -- in a handle or a mailing list's name, say -- stays in clear there unless a reading takes
  it.
- **In a page, a name the project already knows can stay in clear where the model does not read it there**: only questions, chat turns
  and a tool's words are searched for the names that the stores hold ([below](#what-is-masked-that-names-no-one-or-as-another-kind)). A
  known name written as a handle ("jsmith_72") that the model reads as a handle is masked as a value of its own, another identity, and a
  person's initials that the model reads as an organization are masked as an organization.
- **In a question or a turn, a known person's name is read by its first eight words alone**: a later word of it is masked there only where
  the model reads it, or the stores hold it under a tag of its own.
- **A name written in capitals can be read in part**: the model may take some of its words for a name and leave the others, which stay
  in clear. A shop or a town that it takes for a card, in a payment's line, is read again by itself, and stays so where it reads no name.
- **An organization's or a place's name of more than sixteen words can be masked in parts**: it is read whole only from the list's
  conjunction nearest the model's reading; else the parts the model reads are masked and the words between them stay in clear. Two
  organizations a conjunction alone parts are masked as two names, and a generic name -- a court, a committee, Parliament -- is masked
  where the model reads it as a name.
- **Organizations the model may leave in clear**: an acronym written alone, a unit of an institution -- an office, a division, a
  committee, a board --, a department named by its field in a list ("the Departments of X and Y"), an owner in a genitive ("the X's
  rates"), a court abbreviated in a citation, and a name a line break splits.
- **A name inside a link is found only where the model reads it there, where a word of it stands with a capital, as anywhere in the text
  (above), or where it is two words or more and the write masks it outside its links or knows it**
  ([below](#identities-one-for-two-and-two-for-one)), whatever the link's host is: a public domain, one name alone
  (`https://intranet/staff/jane-doe`), an IP address, with a port or a user or without. By the last, `jane-doe` and `JaneDoe` are found
  where the text names Jane Doe; a name in small letters that is one word, or written surname first or with a middle initial, one with a
  percent escape other than a space's, and one run together that has a capital inside a word (`JaneMcDonald`) stay in clear where the model
  does not read them. What stays in clear is stored so, and goes to the model provider with the masked text around it.
- **A name with a footnote number glued after it ("Quillon¹") is not found as that name**: in a page, the name the model reads elsewhere
  is not carried onto it, and in what a model writes, the source's tag is not given to it. Where the model does not read it there, it stays
  in clear. A mark after a space or a comma leaves the name found.
- **A name written with an invisible character inside it, or in styled letters, may stay in clear**
  (`tools/masking-benchmark/classes/fullwidth-names.json`): the model reads a zero-width space, a joiner or a direction mark inside a name
  as written, which can cut the name in two or leave a part of it unread, and may not read a name in mathematical bold or other styled
  letters. Fullwidth letters and other scripts' digits it reads as their ASCII forms.
- **A name joined to another word is read by the runtime's word boundaries**: in a question or a turn, a Hebrew or Arabic word of one
  letter joined to a known person's name ("לדנה", "بنور") is masked whole as a person, whether that letter is a clitic or not, and one of
  two letters joined is left to the model. In a page, a name a script joins to its clitic ("ونور"), one in a script written with no spaces
  ("明" in "后来明说") and a Korean given name joined to its family name are not carried to their other occurrences; and in a script whose
  letters have case but whose texts write none, as Georgian, a name is masked only where the model reads it.
- **A name or a number a line break splits may be masked in part or not at all**, a hyphen at the line's end among them; and values on
  consecutive lines or cells -- a form's line, a bank's header -- may be masked as one span, under one tag.

### What is masked that names no one, or as another kind

- **The masking also masks some words that name nobody**: the model reads each word in its context, with a threshold for each category and
  no list of words to stop it, so it can read a common word as a name -- a role written in small letters as a person, say. Among what may
  be masked are a product's, a program's or a trade's word, a role or a job's title, a number of no person -- a percentage, a count, hours,
  a grade --, a financial or administrative term, a program's, an act's or a form's name, the word for a kind of name or of value ("city",
  "company", "VAT number", "Benutzernamen"), but for those the model is asked for a value by ("IBAN", "account number"), a word of a
  link, in its host or past it (`https://intranet/install.sh`), and, as a domain, a file's or a column's name written with a dot
  ("notes.org", "cost.center"). Such a word stands as a tag in the stores and in what a model reads; a link that holds one comes back as it
  was written to whoever reads it in clear, and is no link to open, nor a command to run, until then. Of one page's percentages some may be
  masked, as amounts, and others not.
- **A new value of a record's key stands as a tag in every record of its write once one record's words make the masker hide it**, whole and
  not a part, so that the key is one ([What holds now](what-holds-now.md#a-records-unit)): a code, a zone, `rose` is hidden so more often
  than in a page's text. Its tag is the same in every record; in clear it reads as it was written. Each other place where the write's words
  write such a value whole, in any case, is hidden with it, but a name in small letters: a note that repeats a lift's code. A number, an
  amount or a date in a field of its own kind stays, and so do a longer word that holds the value, another writing of it (`LB1042` for
  `LB-1042`) and a part of another value of the key.
- **The tag that a key takes is the project's**: whoever writes a key that their own record would leave in clear, and reads a tag there, may
  learn that some Space holds it, one they cannot read among them, as of a name.
- **A first name that is also an everyday word is masked wherever a text that names the person writes it with a capital**: "May" of "May
  Chen" masks "in May", and the month of "11 May 2025", in that text, and "Mark the date" after "Mark Sharrow" is tagged as that person.
  In a question, a word of a person's name among the 2,048 names the reader's Spaces name most -- in a turn, among the project's 2,048
  newest names -- is masked as a person even where the model does not read it as a name, unless the project's stores show that word in
  clear; and a first name the model reads as an organization's is masked as an organization.
- **A handle or a role is masked as the model reads it**: a handle beside a name, as a board's minutes write one in brackets, may be masked
  as a person, an organization or a city, or stay in clear; and a role, an office's title or a job's title may be masked as an identifier.
- **A name can be tagged as another kind than it is** (`tools/masking-benchmark/classes/type-without-context.json`): a company named by one
  word, or a law firm by two surnames, as a person. Nothing of it is left in clear, and its identity is the same but where one kind alone
  reads a title, a legal form or `Smith, Jane` in it; a reader of the masked text, a model among them, reads the wrong kind of name.
- **A name keeps the tag type the project first gave it**, in whichever Space that was, where its masking knows it
  ([below](#identities-one-for-two-and-two-for-one)): such a name is tagged under its saved type, and any other under the type its readings
  in the write weigh most. So a person the model reads there as an organization is tagged as an organization in every write that knows them,
  and a company written with a name the project first knew as a person is tagged as that person where the write knows that name, even where
  the person is known only in a Space its writer cannot read. A card's line alone gives a shop no type for the project: its tag there says
  what its words look like, and the first text that names it in a sentence says what it is. Until one does, a project that keeps the names
  of persons, of organizations or of places masked reads it nowhere in clear.
- **An organization or a place the model reads among capitalized words is masked as the longest name it reads in their run**, the small
  words between them included: it may take in a role before a place ("Harbour Master of Jersey") or a word that is no name's ("RNSF
  Investment"), since no rule tells a role's or a phrase's words from a name's.
- **In Chinese and Japanese the model can read a whole clause as one name** (`tools/masking-benchmark/classes/cjk-coarse.json`): its names,
  a date and a city under one tag. Nothing of it is left in clear, but a reader of the masked text loses the clause, and two persons' names
  may share one identity.
- **A name and the line under it may be read as one name**: the model can read a person's name and the place on the next line, as in an
  address block, as one person, one tag, and nothing splits a name the model reads at a line break. In a sheet the last cell of a row and the
  first of the next may be read so too: the masked text loses the break between the two rows, and a word of theirs that names no one, a vote
  or a shift, may be masked all down the sheet.

### Identities: one for two, and two for one

- **Two persons with one whole name are one identity**, and so are two things of different kinds written the same: one tag, so that a
  question about one reaches the other's facts, and an erasure of one, confirmed whole, takes the other's mentions.
- **One company written two ways can be two identities**: a legal form is part of its name, so `Acme` and `Acme Ltd` are two, and a legal
  form written in lower case (`Acme ltd`) joins the name only where the model read it as part of it. Each is a tag of its own, which the
  identity step joins where its judge reads the two as one: less often where their passages tie nothing. A model that answers takes two tags
  for two things unless it is told that they are one: where the step joined them into a class, or an administrator linked them, but in no
  request that marks a name to be shown to it in clear. So can one person be two whose name is written with a space and without, `Yun Seo`
  and `Yunseo`: they may be two persons, and the judge is told nothing of what parts them.
- **One thing can still make two units, where its key is written two ways.** A key is compared as masked, and a typed write writes a new
  value of it one way in every record ([What holds now](what-holds-now.md#a-records-unit)); these cases are left:
  - a key that the type's records show as a word -- `rose`, say --, whether or not others hold a tag of it, or hold under two tags, as those
    of 1.0.2 and before may, which nothing masks again: it stays as each record reads it, a tag where that record's own words make the
    masker hide it and, where the records show it, a word in the next;
  - a key of which a record hides a part alone, as the name in `dock Marlow`: each keeps its own reading, since a filter by the whole may
    read no name there;
  - a new key in two writes, the second sent before the first one's job has succeeded: neither is told how the other writes it;
  - a key read as an amount, an address or a date of birth, as a code of five digits can be: its counted tag is another in each write, so
    that each write makes a unit of it;
  - a key that is a link with a person's name in it, or that has more than one line or ends with a space: each record writes it as its own
    words make it read;
  - a key that one record of a write reads as a name and another as a code, say: each kind of tag has its own rule of who reads it in clear,
    so that each record keeps its own, until the type's records hold one;
  - a record that a document's third stage reads off masked pages: its key is what each page shows;
  - a key of a type whose records hold very many: a write is told the first 2,048 forms of their words, in the order of an index, a tag
    being one form whatever it hides, and the first 2,048 records of those under a tag. Past the first, any key stays as each record reads
    it; past the second, or beside a key whose word is `[]` to the letter, one whose tag was not told. A field that a record states and its
    unit's key leaves out, beside a reference or a second subject, stays as each record reads it too; of a record of no unit, a write is
    told nothing.

  Where the rows that a reply of the records tool shows hold, in one field of their key, a word in some and a tag in others, or a counted
  tag, the reply says so once, by the field's name (`key_note`), never which rows are one thing: two rows whose key reads alike in clear
  are, and, but of occurrences, what the later one holds is what holds now.
- **Two things whose keys differ by their signs alone may be one unit**: `C` and `C++`, `1.12` and `11.2`. A tag's identity is a value's
  letters and digits, so that two such keys that the masker hides are one, and so is one it would show, once the type's records hold the
  other under a tag. Write a word of difference in the key.
- **A person named in full on one page and by a title or an initial alone on another**
  (`tools/masking-benchmark/classes/identity-forms.json`) can hold an identity for each form, until the identity step joins them; in one
  text, a partial name takes the identity of a full name written before it only where one full name alone has that part, so that a surname
  two full names of the text share keeps an identity of its own.
- **A partial name written after a full name takes that full name's identity, whoever it names**: in "Dana Whitfield came with her
  husband. Mr Whitfield said", the husband is written under her tag, and no step undoes it. So are a namesake after a full name of the
  same first name, a surname with "Jr" or "Sr" after a full name of that surname, a relative after a full name that opens with an office or
  a rank ("Inspector Whitfield"), and an initial after a full name that opens with it, in a question and in what a model writes too.
  Where the relative is named first, his writings stay his own.
- **Two persons named by one surname, each with a title, can be one identity** where the model reads the surname without its title --
  "Mme Okafor" and "M. Okafor" on one page --: a reply in clear then shows both one way.
- **Titles and common first names are read from English lists**: the titles Mr, Mrs, Ms, Miss, Mx, Dr, Prof, Sir and Dame, and as common
  first names the 100 most frequent of each sex among the births of 1926 to 2025 in the United States. A title in another language is a
  word of the name: where the model reads it with the name, "Herr Hans Schmidt" is another identity than "Hans Schmidt", and in one text
  "Herr Schmidt" takes no full name's identity, as "Mr Schmidt" does. A first name written alone that is not on the list is read as a
  surname: "Ingrid" after "Ingrid Solberg" keeps an identity of its own. Each form keeps its own identity until the identity step joins
  them.
- **The named-entity model may read two persons named together as one name**, as "Dana and Tom Whitfield": its first and last words are
  then read as a full name, and a surname written alone after it, a third person of that family, takes its identity.
- **The model may read one person's name as two**, where a nickname or a format character stands between its words, as "Alexandra 'Sandy'
  Merton": its surname alone then takes the identity of the text's one full name of that surname written before it, another person's.
- **A person's name is read whole, as the named-entity model reads it.** Two persons it reads as one name are one identity, which nothing
  parts. The last word of a person's name is their surname, whatever it is -- a qualification such as "KC", a role, a numeral --, so their
  name written without it, or their surname alone, is another identity until the identity step joins them.
- **Two persons' full names with no word in common are one identity only by an administrator's link.** The identity step reads them as two
  persons and asks the judge nothing. Words are compared without case, accents or hyphens, but a word one language spells another way is
  another word: "Jürgen Håse" and "Juergen Haase" stay two identities until an administrator links them.
- **A person's short form that may stand for two persons joins the one the judge reads it as**, the other person's mentions of it with it.
  A short form is one word of a name, a shorter run of its words that opens or ends it, or initials before a word. It is no one's only where
  the judge reads it as the same as two persons it reads apart, and an administrator's link holds against that.
- **One name written two ways can take two tags, in one text too**: a tag stands for a writing's canonical form under its identity's type.
  Two writings whose canonical forms differ -- a title kept before a name typed as an organization, a handle written in two cases -- get two
  tags, both masked. Across pages, the identity step may join two names into one class.
- **An organization's acronym, and a name written inside a link differently than in the text, are identities of their own**, each with its
  own tag, so that a link comes back as written. The identity step joins an acronym to its long name only where every document that writes
  the acronym defines it between brackets after that name.
- **A document's letters in brackets after a long name join that name where the document's text sets it right before them**, and it alone
  of the document's names has those letters for initials. Where the long name starts is read from the words before it and their place. A
  definition after a word that may open the name can so be read with a longer or a shorter name, or not at all.
- **One set of letters written for two organizations is one identity**, as every name written the same is. Where every document that writes
  the letters defines them by one long name, the identity step joins that long name to them, the other organization's mentions of the
  letters with it.
- **An organization and its acronym or short form, and a person's full name and a short form of it, may hold two identities** where the
  identity step leaves them apart; and two names written together -- a genitive, a hyphen, an acronym before the body it qualifies -- may
  be masked as one span, under one tag.
- **A name of a script that writes no space between words is two identities when written once with a space and once without**, as in a
  form and in prose. Each takes its own tag until the identity step joins them. An erasure of one also finds the other writing where it was
  left in clear.
- **A name a hyphen at a line's end breaks is an identity of its own**: where the model reads it as one name, it is read as written, as a
  compound, and the identity step may join it to the whole name's class; an erasure of that person reaches that writing only where the step
  joined it so.
- **A name a typed write copies from a masked read, read again inside a longer name of its kind** -- a title before it, a name after it
  --, stands masked as that longer name, with the identity its reading gives; an erasure of the copied name's person leaves it, as it leaves
  the longer name written in clear.
- **A write knows 2,048 names at the most**, the names its masking receives: a page of a document receives first the
  names its document's pages proposed, the newest first, 256 at the most, then the project's newest names, by when the project first held
  each; any other write, the project's newest alone; each name once, 2,048 in all at the most, and only names a masking read whole. An
  earlier masking protects a name only while a write receives it: one the project masked before that a write does not receive is read there
  as a new one, so a write that leaves its category in clear releases it where the model reads it only as that category, and opening a
  category can expose names the project masked before.
- **A project past the identity step's bounds gets no new generation from the step**: past 256 MiB of inputs, 20,000 identities of
  names, or an item longer than one call to the masker carries, its names across pages stay as its last generation joined them, until an
  administrator's link, veto or removal from a class, or an erasure, publishes another: those bounds are the step's own.
- **A project of more than 2,048 vetoes joins no two names in its maskings**: a partial name then takes no full name's identity.
- **One identity written two ways is shown in clear one way** (`tools/masking-benchmark/classes/second-writing.json`): a name or an
  identifier is rendered by the first spelling of it its write holds, else the first that another write the reply reads in clear in the same
  Space holds.

### Numbers, amounts, dates and identifiers

- **A card number keeps its last four digits readable**: it is written `[CARD_*1234]`.
- **Digits written in a row can be read as one card across two values**: two phone numbers whose digits pass a card's check, 'Call 415 555
  0199 212 555 0123', are masked 'Call [CARD_*2555] 0123', the last group left in clear and the tag's four digits not a card's; a card
  written right after another number can leave its own last group in clear the same way.
- **A name or an identifier longer than 1,024 bytes** is written `[REDACTED]`, with no identity and no value behind it; an amount, an
  address or a date of birth past 64 bytes, 128 for an address, keeps its tag with no value behind it, never shown in clear and left out
  of a computation.
- **An age is written as an amount**: the tags have no type of their own for it. A person's other dates, offered without a reader, are
  masked only where another reading takes them -- the model's of a date of birth among them, written as one.
- **One date, amount or address written in two forms in one write is two values** (`tools/masking-benchmark/classes/`: `tier3-forms.json`,
  `tier3-scripts.json`, `tier3-separators.json`), each its own tag: another separator, order, spelling or script of its digits is another
  form, and the same writing twice is one value. An IBAN or an account written two ways is one identity, and so is a phone where both
  writings give its region.
- **Some identifiers are read by their rule only after an English label that names them**: a bank code after `BIC`, `SWIFT code` or their
  like; a US routing number after `routing`, `ABA`, `RTN` or `transit`; a UK sort code after `sort code` or `s/c`; an account number after
  `account`, `acct`, `acc`, `a/c`, `savings`, `checking` or `chequing`; a US Social Security number written without its hyphens after
  `SSN`, `SS#`, `social security` or `social sec.`; and a UK VAT number after `VAT`, unless it is written with `GB` and passes its check.
  A table's column under such a label reads its cells the same way. Without its label -- a value written again further on, or labelled in
  another language -- such a value is masked only where the model reads it, though these categories are in the floor.
- **A number its label names once may stay in clear where the text writes it again with no label**: an account number, or a social
  security number written with spaces, is read only after its label, and a value is not carried to its other occurrences as a name is. A
  value read by its own form -- a phone, a card, a social security number with hyphens, an amount with its currency -- is masked at each
  occurrence, under one identity.
- **A value written with an invisible character between its parts may stay in clear**
  (`tools/masking-benchmark/classes/dob-direction-marks.json`): the rules read a zero-width space, a joiner, a direction mark or the word
  joiner as a space, but not the Arabic letter mark, a soft hyphen or another format character, so a card or an account number with one of
  those between its groups stays in clear. A zero-width mark beside a space counts as a second space, which keeps the groups apart the same
  way.
- **An id of the product's can hold a card's digits by chance**, as about one document's id in 3,700 does. An answer gives whole an id
  that its sources show; in a question, a page or a memory, such an id is written with a card's tag inside it, and names nothing.
- **A count after a money word is masked as an amount**: a number with a thousands separator or two decimals after a word such as "Total",
  "Balance" or "Price", and any one number under a column or after a key such a word names -- "Total items", `"total": 3` --, is read as a
  sum, in the safe direction.
- **A sum written with no currency and no money word may stay in clear on a statement's line**: the rules read such a number as money only
  before a rate, as a cell written in full as money ("4,182.65"), or as the last cell of a register's row a date in digits opens, beside
  such sums; "Tue CONTACTLESS NIBBLERS 9.20" leaves its sum to the model.
- **A negative sum whose minus follows its currency's sign is read by no rule** (`tools/masking-benchmark/classes/negative-sum-signs.json`):
  '$-1,234.50' or '€-1234.50' stays in clear, where '-$1,234.50' and 'USD -1,234.50' are masked.
- **Some writings of a sum stay in clear where the model does not read them either**
  (`tools/masking-benchmark/classes/astral-digit-sum.json`): a number after a money word in prose with no currency or separator ("fee of
  250"), a decimal comma or thousands apart by spaces before a currency's symbol ("2 318,60 €"), a range's bare end ("£10–20k"), a money
  cell holding a number and words ("36588 (est.)"), digits grouped in twos, a soft hyphen or an invisible character between a number's
  groups, and digits outside the Basic Multilingual Plane.
- **A sum with a scale written after it is masked whole only where the runtime's number formats write that scale**: "₽7 млн", "€1
  Milliarde" or "₹५ लाख" is masked whole, and a computation leaves its value out. A scale written with a capital ("€25 Millones"), one the
  formats write with a Latin letter or two beside a sum in prose ("₹5 Cr from investors"), or one they do not hold ("£2.5 bil") stays in
  clear beside the sum's tag, which reads as the bare sum.
- **A sum another reading holds whole stays under that reading's tag**: a vendor's line, its sum and the line under it read as one
  company, stays under that company's tag, and a reader shown that kind in clear sees the sum in clear with it.
- **Where a rule's value and the model's reading overlap, the rule's tag is written**
  (`tools/masking-benchmark/classes/detector-wins.json`): a time or a date written with a dot right after a money word ("Payment at 9.45",
  "Paid 03.11") takes an amount's tag, and a sum written after such a date and its currency's code ("Paid 03.11 EUR 250.00") is read by no
  rule and left to the model.
- **A phone number written after its label's number word, with no colon, takes that word as its first digit**: "Line two 555-1234" is read
  as 2555 1234, a different identity from 555-1234 written alone.
- **With a colon, an index of two digits or a zero before a phone number stays in its key**: "Tel 06: 1234 5678" and 1234 5678 written
  alone are two identities, while an index from 1 to 9, or a number word from one to nine, belongs to the label ("Tel 1: 555 0100" is 555
  0100).
- **A phone's identity is its number in international form only where its writing gives the region**: a `+`, a spoken "plus" or a
  leading `00` gives it, and so do two national shapes alone -- North America's, ten digits whose first and fourth are 2 to 9, a 1 before
  them or not, read as +1; and the United Kingdom's, a 0 and then nine or ten digits the first of which is not 0, 4 or 6, read as +44. So
  a number of another plan written with its `+` and without it is two identities, each masked under a tag of its own; and written
  nationally in one of those two shapes, it is read as that country's: Sydney's "02 9876 5432" and the British "+44 29 8765 432" are one
  identity, and a reply in clear gives one form back for both.
- **An IBAN whose groups are parted by a dot or a slash is read by no rule**: the rule reads blanks, dashes, soft hyphens and one line break
  between its characters, and no IBAN whose account part opens, after a gap, with two capitals of a country and two digits, as an IBAN's
  head does. Such an IBAN is left to the model, which may read it in pieces.
- **A UK VAT number takes three digits written after it, with the same space as its own groups, as its branch**: a house number or a
  phone's area code written there is masked inside the VAT number's tag, and the rest of that phone may stay in clear.
- **A bank code written after the word Swift is read by its rule only where its place shows a code**: after SWIFT in capitals, when the
  code holds a digit, or when another bank detail stands beside it. In "Wire it by Swift QUIRFRPP before Friday" the code is left to the
  model, and stays in clear where the model does not read it. After SWIFT in capitals, any word shaped like a code ("SWIFT HANDLING") is
  masked as a bank code, except some thirty words forms usually write there.
- **Four numbers joined by dots right after a word and a slash, outside a link's path, are no IP address to the masker's rule**: that shape
  is as often a product's version (`Chrome/120.0.0.0`). So `router/192.168.0.1` is masked only where the model reads it there, and stays in
  clear otherwise. The same holds for a dotted quad glued to a letter, or written after a word that names a version, a build or a part of a
  document.

### Tables, sheets and keys

- **A table's cell is read in the text around it, not under its column's title** (`tools/masking-benchmark/classes/`:
  `csv-sheet-header.json`, `sheet-separators.json`, `tab-table-header.json`), but where a rule knows the title -- an identifier's, a
  phone's, a place's, a postcode's, a street's, a date of birth's, money's: a code whose only label is its column's title, a number or a
  category may stay in clear, or be masked as another kind of value, a deposit as a postcode, a vote or a type as a name.
- **A value read across a table's cells comes back in one cell** (`tools/masking-benchmark/classes/first-form-cells.json`): a card or an
  IBAN written across a row's cells is one tag in the masked text, and a name or an identifier comes back in clear as the first spelling its
  write holds, with that spelling's separators. So a row given back can lose cells, gain a field where that spelling holds a comma, or break
  where it holds a line break.
- **Two cells a tab parts can be read as one value** outside a table whose columns name labels: an account number beside a quantity as one
  phone number, a word beside a code as a company's name. Nothing of them is left in clear, but they share one tag.
- **Some tables are read as text, under no header**: a last row a blank line below the others, read as the table's footer; keys and values
  one pair a line parted by a tab; a value split over two cells. A value whose kind is read after its label -- an account number, a sort
  code -- may stay in clear there.
- **A header that names two values for one cell reads the cell as one of them**: under "Sort code / Account number", the cell "20-00-00 /
  48271639" takes one tag for its first value, and the account after the slash may stay in clear. A header longer than 40 characters is
  read by its last 40 and by its first label with the words after it.
- **A table's header on an earlier page is not read on the pages after it** (`tools/masking-benchmark/classes/sheet-header-lines.json`):
  each page is masked alone, so on a register over several pages a value whose kind is read after its label -- a date of birth, a sort code
  -- may stay in clear on a page its header does not stand on.
- **A number its column's label names is read as such only in a sheet the masker takes for one**: in a sheet parted by commas, semicolons
  or bars, a row of fewer cells than its header, or one that a thousands comma left unquoted gives one cell more, is read as text, and so is
  a sheet whose header has a cell holding a digit, more than five words or a bracket it does not close. A bank account or a sort code there
  is left to the model, which may miss it.
- **A key and its value written with a comma, a semicolon or a bar are read as a label and its value only where the key is a whole label
  and the value is the rest of its line**: a key with other words in it ("VAT Reg No, 123 4567 89"), a line that goes on past its value, or
  a key and a value parted by an en dash or an equals sign leave a bank account, a sort code or a tax number to the model.
- **A value whose kind is read after its label may stay in clear where the label carries an asterisk or a hint of its format** --
  "Account number*:", "Account number (8 digits):" --, and so may a second value under one label, a second account on the line under the
  first.
- **A header or a key names money to the rules only by an English money word**: salary, wage, pay, price, cost, fee, rent, balance,
  total, amount, payment and the like. Under a header or a key that names money in another language -- "Montant", "Gehalt", "Importe" --,
  a sum written without a currency is masked only where the model reads it; a sum written in full as money in a sheet's cell, its
  thousands marked and with two decimals ("4,182.65", "1.234,56"), is masked whatever its header.
- **A column a rate's word alone names is no money column**: under "Rate per Hour", a bare number is read as money only where it is written
  as money is -- a currency, a thousands separator or two decimals --, and is the model's to read otherwise.
- **A sum under a money column or a money key that no rule reads is the model's to read**
  (`tools/masking-benchmark/classes/json-money-key.json`), with the key's words; among what may stay in clear are a key's line holding a
  comma ("Salary (FTE, gross): 52417"), a money list's lists (`"price_history": [[2023, 45.00]]`), a number with other letters written onto
  it ("48,000gross"), a footnote's mark beside a sum ("48000 (1)"), and a fixed-width row a double space splits.
- **A table's column under a label the masker does not know is asked of the model once, for money**: its numbers are masked as amounts
  where the model reads money in the label at any score, so that a label that names none, as "loan terms", may mask its numbers as sums. A
  page's labels past its first 64 leave their cells to the text around them.
- **A column or a key under a label the masker does not know is read for money alone**: an age or another value under it ("Alter" over 54)
  is masked only where the text around it reads it so.

## What a model writes

- **The ingest's stages call their model from the core.** The model reads masked text; what it writes -- a brief, a type, a record --
  is held by the core until the masker masks it, and nothing stores it before.
- **A record may cite no words of its passage**: where the words its model gives are not found in the passage, or pass 2,000
  characters, the record is kept with no citation.
- **A value an answer's model writes that is not the user's data stays as the model wrote it**: the masker masks what it can tell is the
  user's -- a tag a source shows, a name it is handed, a value a source holds -- and what it cannot tell passes to the core as
  written. A card number is the exception: the masker masks it to its last four digits, whoever wrote it, but where it is digits of an id
  that the request's sources show. It tells the user's data by those sources, and names also by the 2,048 persons, organizations and places
  the reader's Spaces name most: an e-mail address, a phone, an identifier, an amount, an address or a date of birth is the user's only
  where a source of the request holds it, and a value of the user's passes as written where neither holds it, or where it is written
  otherwise -- an amount its reader does not read, a date or an address in another writing, a nickname, their initials.
- **A value an answer names that only another of the reader's Spaces holds** is shown as not available in this search: a search renders
  what its own Spaces hold.
- **A tag a model writes that no source shows, and of no name the masker is handed, is written `[REDACTED]`**, as an erasure's rewritten
  forms and a name past 1,024 bytes are: the text does not tell them apart. What a model writes -- a brief, a record, a remembered fact, an
  answer -- keeps a tag only where one of its sources shows that tag, or, for a name, where its masking is handed that identity under that
  type: for a document's brief and records, among the project's 2,048 newest names; for an answer and the facts it remembers, among the
  2,048 that the Spaces its asker reads name most. A name's tag written with another type is `[REDACTED]` too, and so is a tag the model
  copied wrong: a digit short or over, its type in small letters, a bracket of another kind.
- **A word the source's masking took for a name stays tagged in every text a model writes from that source**: every form the source
  tagged takes its tag there, in any case. So a common word tagged by mistake -- a one-word form, an acronym, a pronoun -- is tagged there
  too. Once that identity is erased, the word is `[REDACTED]` in every row that stays, and a record whose only subject it was is deleted.
- **In what a model writes, a form two of its source's identities share takes a tag of its own, linked to neither**: a surname two persons
  of the source hold, say, or one name the source's masking gave two identities.
- **A one-word name that two persons of the request's sources share, written alone by an answer's model, takes the identity of one of
  them** -- a surname two pages each write for a person of their own --: a reader in clear reads that person's name where the model wrote
  the surname.
- **A name a model writes in a form that only a page outside its source holds is masked as another identity.** An answer's masking source
  holds the texts shown, the newest first, then the pages their briefs and records name, as many as fit in 64 writes. A name written only
  in the form of a page left out takes a tag of its own.
- **A public name holding a whole name of the user's takes that person's tag for that part.** A form of two words or more that the sources
  hold is the user's wherever a model writes it, inside a longer name too. So a public figure's name made of a person's given name, their
  surname and another surname comes back with their tag for that part, and a search on it reads their rows.
- **A one-word name of the user's stays as the model wrote it beside an affix, with a legal form, or inside a name made of their other
  one-word names.** It does wherever the named-entity model does not read it alone: a one-word name is the user's in what a model writes
  only where that model reads it whole. So "a Wendlemere-based firm", "Marigold Ltd" or "the Marigold Wendlemere office", where that model
  reads the name with the words beside it, reach the core as written, and a search on them reads none of that person's rows.
- **Before an answer's last step, the model can learn whether a value it guessed is the user's data.** What it writes comes back as a tag
  where the user's data holds it, and as written where it does not. The core's words on a step quote that masking, and a tool's reply
  answers a guess as the memory holds it.
- **A partial name that the model writes in a search of its own, and that the masker keeps as written, reaches no class.** A surname, a
  title or initials with a surname, or a body's letters that nothing the masker reads ties to the user's data send no key, also where they
  are the user's: a key beside words in clear would tell the core which class writes them. The search reads them as words.

## The release

- **A release shows its model the agent's earlier steps**, but for what ties the marked name to another of its tags, left out and marked so.
  A value of the user's that a step wrote in clear, which no rule read, reaches the release's destination as written, and a row's or a page's
  own words may say both names. The release audit's line names the marked tags alone.
- **A released answer that rests on a document the agent's first context lists reads not complete to its reader**, and that document is
  not among the rows it shows; its sources still take the document, so that the document's deletion retires the answer.
- **The core learns of each release whether it answered**, since a release that cannot answer lets the request read on masked. An
  instruction in a page, a question or an agent's write can steer the release's model to answer or not by the marked name -- to answer
  where it begins with one letter and not another --, handing the core one bit of it a request.
- **Where a release answers, the core also learns which documents of the agent's first list its answer rests on or names**, so that their
  deletion retires it, and which versions of the catalog it rests on. A steered model can so hand the core a bit of the marked name for
  each listed document, 40 at the most a request, and for each version.
- **At a chat's turn offered the remember tool, a release that answers also tells the core whether the turn asks to keep or forget
  something**, so that the core runs the masked completion that keeps it and a turn that asks nothing pays no call more. A steered model
  can so hand the core one bit more of the marked name a turn.
- **A release's time reaches the core**: a release answers when its model answers, or at its deadline, so the time it took reaches the
  core and its lines. A model steered to take its time by the marked name -- by an instruction in a page, a question, an agent's write or
  the prompt the core composes -- hands the core part of the name, a duration a request.
- **A marked search is released once**: the masker keeps each request it released, by its envelope's id, in its process's memory, until
  its continuation ends and 70 seconds more have passed, the envelope's longest life and its skew on either side. Asked again in that span,
  the request shows no name and its answer comes masked, every mark unused: the same request sent again, its continuation presented again,
  or its envelope masked again. The same holds for a request whose envelope was issued before the masker's start or in the 5 seconds after
  it; at the edge, which has no envelope, for a marked search the masker takes in its first 5 seconds, its clock read in whole seconds.

## Search, answers and days

- **"Today" is the day in UTC**, for every read and every filter by date, not the asker's day.
- **A statement said with no zone is dated in UTC**: said near midnight away from UTC, its "yesterday" can be a day off. A document, a
  page and a published copy keep no zone: where they state no day of their own, their day is that of their receipt, in UTC, which only
  bounds it. Both SDKs send the machine's zone with each write and each turn, and the CLI and the local MCP send it through them, so a
  statement said through those is dated in the machine's zone; the hosted MCP sends the zone its host gives, and none otherwise
  ([The two SDKs](sdks.md)).
- **Spaces searched together share each channel's 40 places**: one Space's passages may take the places of another's.
- **On a server, a search over many Spaces just written in takes longer**: the database keeps in memory the words just written in some of
  them at a time, and reads the others' from the disk. In 50 Spaces that each keep as many as one can, a search took 0.26 s on a Mac, and
  0.04 without that bound ([the installation's guide](../../deploy/README.md#7-what-the-processes-ask-of-the-deployment), "The database's
  shared memory").
- **A search by meaning reads a text's first 8,192 bytes alone**: a text's vector is made from its first 8,192 bytes of UTF-8, for a
  passage, a record and a question alike, and the cut never splits a character or a masked tag. Past it, a passage's words reach the
  search by words (BM25) alone, and a record's words reach no search by meaning. A table's passage, a single long line, a long record or a
  long question can pass the cut; a script of two bytes a character or more passes it sooner.
- **A computation reads the values of at most 64 writes in one call**, and a call of 32 MiB at the most; an agent computes a larger
  figure in parts. It reads no address's or date's tag, and leaves out, counted, an amount written in words or with a currency word it
  does not know.
- **A search finds the passages nearest a question, never a whole set**: an answer that must count or list reads the records instead,
  and says when what it rests on was not read whole. That is said of the sets its reads rest on, not of its question: an answer whose
  sets were read whole may still miss a document or a case its question asks about that it did not read; and an answer that rests on no
  row and no computation, as one that an empty set holds nothing, is never said complete.
- **What displaces a search's row is read from every statement its reader may read**, whatever writers or source the search names; and a
  row whose passage states two units shows the chain of the unit closed last.
- **A correction can leave a field with no value**, with nothing on the unit's row that says it ended. What a change had closed stays closed
  when that change is found wrong and another value takes its place: so it is where a gate opens on 3 March and shuts on 4 March, and a
  memory dated 2 March says that the second was wrong and the gate is sold. The change of 4 March had closed "open", and "open", of 3 March,
  closes "sold", of 2 March. And of two corrections that find each other's value wrong, neither may stand ([What holds
  now](what-holds-now.md#the-rule)). A later statement or change of the field gives it a value again.
- **What holds of a unit is worked out at each read, from every statement of it that its reader may read**: where a unit has many
  thousands, a read that shows one of them takes seconds, and past 20 seconds it is refused, `503`. To tell a model which values no longer
  hold, the rule is asked again of the fields of which somebody said an end, a correction, a replacement or a day to come, and of those
  between them by name -- of every field, where somebody ended the whole unit: a model's read of such a unit takes about twice a client's,
  and meets that bound at about half the statements.
- **A question on the catalog is the agent's where the direct answer's model leaves it so**: its prompt tells it that its rows never say
  what the catalog holds, and a model that answers such a part from its rows all the same, their writers for the types' creators, is
  answered as any direct answer is. The agent's first context lists the catalog's first 40 versions, by their types' names and numbers
  ([Agents working together](agents-together.md)), in every step's prompt: past them, an answer resting on the list is partial, and no tool
  reads the catalog further.
- **A question asks a value as the project's stores have it**: in clear where they show it and hold no tag of it, but for the floor; by its
  tag, for one to three words that they hold so and show nowhere: `to` can become the name it spells beside addresses in `(TO)`. Written in
  two ways in one question, as `ZHF-52` and `zhf-52`, they take that tag at neither place: write them in one. What may be the question's own
  stays as written, and finds no key by itself: a number, unless a key writes it with a sign, as `#78938`, in a typed write of 1.0.3 or
  later; a code with a space; a word among words that they do not show. Ask the records tool for these, by the field.
- **A question's "I", "me" and "my" name no one the memory holds**: no account is tied to an identity the memory holds, so the masker
  leaves them as written, and every answer's prompt tells its model they are the asker's words, never a person, an organization or a party
  the memory holds. The search ranks no passage higher for naming the asker: a question about the asker's own facts has to name them.
- **A question's name reaches the class of a name its documents write otherwise only where it writes what that class's names write**: its
  initials, all of them, with the surname; the surname alone; an organization's or a place's letters. A nickname ("Andy" for "Andrew"),
  words in another order, the initials of a long name's words, or a surname whose name the documents write with a middle name ("Mr Strand"
  of "Emil Farrow Strand") reaches no class.
- **A question's surname alone, with any title ("Mrs Okafor"), reaches the one person whose name ends in that word**, whatever either's
  title. Where another name of the project writes the word too -- a homonym, a first name, a name in another order --, it reaches neither.
- **A title the masker does not know is read as a given name.** It knows Mr, Mrs, Ms, Miss, Mx, Dr, Prof, Sir and Dame. So "Professor
  Vandle" is read as a given name and a surname, and a question's "P. Vandle" reaches it.
- **A class offers questions three keys of its names at the most**, besides each name's own: a surname alone first, then an organization's
  or a place's letters, then a surname with one initial, then a surname with all its initials. So of a person written "Wilhelm J.
  Ostrander" and "Bill Ostrander", a question's "W. J. Ostrander" reaches the class only where a document wrote that very form.
- **In a project whose names need more work than the keys' publication gives, questions lose those keys.** The publication takes 32 steps
  a person and 64 an organization or a place, pooled over the project. Past the persons' steps, no question reaches a person's class by a
  surname or by initials with a surname; past the bodies', none reaches one by its letters. No key reaches a wrong class.
- **Inside one Space, the passages a reader may not read still count in its keyword statistics**: how often a word stands and how long
  passages run are counted over the whole Space. So the rank of a passage the reader reads moves with passages they cannot see. This never
  crosses Spaces: each Space has an index of its own.
- **What was sent again goes on counting in its Space's keyword statistics**: the words of a version that a newer one replaced are all taken
  out of them only when a deletion or an erasure in that Space has its index rebuilt. Where documents are sent again many times, a worse
  passage can take the place of a better one among the forty that the search by words gives: in a Space of 3,000 passages, each sent again
  some three times, one or two of the forty for one question in eight.
- **An agent's first context lists the reader's first 40 documents**, the first in their ids' order: where the reader may read more, an
  answer resting on that list is partial, the documents past it named unread, and one resting on two of its entries or more is first sent
  back once to read past the list.
- **A question's amount is set against the rows' amounts only where the question's masking reads it as an amount**: one it leaves in
  clear -- "fee of 250" -- is compared with none, and the answer's model cannot tell which row holds it.
- **Where a question masks an amount, the masker tells the answer's model which rows' amounts equal it**, a line the core never reads.
  What the model then does -- the rows its answer rests on, the tools it calls -- can show the core which rows hold an amount equal to the
  question's, by their tags, never a value.
- **A computation reads a value only through a row its reader may read that was written with it**: a passage, a brief or a record whose
  own write holds the value. An amount's tag that a readable record copied from a page its reader cannot read is refused as standing in
  nothing the reader may read, and so is a table's cell whose write is sealed in a Space the read does not name.
- **A computation on a table's lines reads each unit's value on the request's day**: a unit whose values hold only from a later day gives
  no line, counted as `lines_of_a_later_day`, and a unit whose lines give values no source orders gives none, its values listed under
  `units_stated_twice`, so that a sum over such units alone answers 0 beside them.
- **Units two documents state with other values are counted once a set of lines**: an answer whose computations read such units shows
  four of them a computation and says how many it counted (`unitsStatedTwiceTotal`; `gb search` prints "units counted"). A unit that two
  computations of different filters both read counts in each.
- **For a count that must be whole, read the type's records without a filter by a field, in clear, and count there.** Such a filter asks its
  value one way, by the word or by its tag, and misses the rows that hold it the other way: an older release's, a document's, those of a
  field that is not the key's. Give a key whole, spelled as its records spell it: `bell crest` may miss `bell_crest`. A part of a value, in
  `contains` or in a `cell`, misses the rows that hide it: past the 2,048 names most shown it is asked by its letters alone. A value of more
  than three names misses a row that writes one of them by another of its tags.
- **A filter on table lines or on a record's fields, and `private`'s rows, match a name, never its class**: after a link, a sum over a class's
  lines reads the lines of the names it gives alone. The `entity` tool reads the whole class, and its records and passages show the tags to
  name beside it.
- **In a large project a question and a filter may miss a name or a key**: the masker is told what the stores hold up to a bound, the most
  shown first: 65,536 tags, some 17,000 pages, or 65,000 records each with a hidden key; 65,536 phrases in clear, some 115 pages; and 32,768
  entries of the records' keys, more where the phrases leave room: one for a key in clear, two for a hidden one. Past the keys' bound, it is
  the rare ones. Past the phrases', a question no longer takes the tag of two or three words that the stores show one by one, as `Rose Quay`
  beside a rose and a quay, and a filter by a key that every record shows in clear may ask it by the tag that a note gives it, and find none.
  Past the tags', it takes none that the stores hold. What takes no tag so is asked as the question reads it by itself.
- **In a plan of `private`, a choice on a value takes two earlier results as its branches**: a branch that names a step whose result is
  public is refused, as `when_true` and `when_false` each take a result's handle. A choice on a public condition is the step it chooses.
- **A step of an answer can lose what its model wrote under load.** The model is called before the masker takes the step's turn. Where
  that turn is then full, or the named-entity model runs out of time, the model's answer is dropped, its calls spent, and the request
  answers 503 with its `Retry-After`.

## The chat

- **The chat is served by the sealed API alone**: the edge and the hosted MCP serve no turn.
- **A remembered fact is held to its speaker's words, not to their meaning**: a fact made of the speaker's own words that leaves a "not"
  out, or exchanges two roles, is kept; and a fact the model offered in its last reply is kept where the model names beside it any words
  of the speaker's next turn, whatever those words say. The reply shows each fact as written, and a wrong one is corrected by forgetting it.
- **A fact published once is not published again**, unless the turn that published it, or its conversation, is deleted.
- **A deletion retires every later answer of a thread**: where an answer rested on what a deletion takes, it and every answer after it
  in its thread are retired, and a turn's deletion retires every later answer of its thread, whether those read it or not.
- **A partial name in a turn takes only a person the conversation's turns named**: a bare first name or surname, or a titled surname,
  takes the identity of the one person of the last six messages' turns whose name holds that part, never one an answer named; an initial
  with a surname takes none. A first name or surname of fewer than three characters, such as "Li" or "Wu", takes none either: written
  alone, it keeps an identity of its own. Within one text, a full name the text writes earlier still gives it that name's identity.
- **A remembered fact gives a later turn no person to bind a partial name to**: a fact keeps no lookup pairs, so a person only a fact names
  is never the one a later turn's partial name takes.
- **A turn whose masked text passes 20,000 characters is refused**, `413 content_too_long`, before its search and before its model. In that
  text, tags stand in place of values, and each `[REDACTED]` counts as one character, so a turn shorter than 20,000 characters can pass the
  bound once it is masked. An answer its masking makes longer than 20,000 characters is refused the same way, and the turn writes nothing.

## Types and agents

- **A writer's documents create at most 20 types**, a bound no administrator sets.
- **Two types that mean one thing stay two**: a proposed type joins one only by its name and a contract that agrees, and no operation
  merges types.
- **A type left to typed writes alone keeps what texts gave before, and lacks what they say meanwhile** ([Who fills a
  type](agents-together.md#who-fills-a-type)): a record read before the choice stays until its document is sent again or deleted, and no set
  of the type says any more that a document was read only in part for it. Where texts fill the type again, one that was read in between gives
  its records only once it is sent again.
- **What a text says of such a thing is recorded under another type**: a note that tells where a ticket stands may give an event or a finding
  that says so, beside the app's own record. The model that reads the text is told which types are not for it, and to make none that stands
  for one; should it make one that says much the same, nobody refuses it. And since it chooses a text's types knowing it, what the text states
  may be recorded under other types than where texts fill every type.
- **A new project's catalog lists none of the ten built-in types until a document's third stage writes them**, which a typed write's
  does not.
- **A typed write refuses a record whose unit key or whose persons pass their bounds**, `400 records_invalid`: with the issue
  `key_too_long` where its unit key, as masked, passes 2,048 bytes, the key counting the values of its key's fields and the identities they
  name; with the issue `subjects_past_bound` where its type's personal values give one of its amounts, addresses or dates of birth to more
  than 16 persons. Each issue names a field of the record, the first of its key's that it states or the value's own, and the refusal's next
  step says the bound. A record a document's third stage extracts past either bound is not written.
- **Turning the records back on reads no document again**: each third stage reads the records' switch as it runs, so a version whose
  third stage ran while records were off has no extracted records until its document gets a next version.
- **The same call of the hosted MCP's ingest is the same write for five minutes, and another past ten**: between the two it is either, by
  where in the clock the first fell. So a host that lost an answer and calls again later than five minutes on may write the memory twice;
  the refusal it was given says to look for the write first then. Two such calls under way at once may each be given a job, of the one
  memory. And two notes alike by one host, for one person in one Space, within those minutes are one memory ([The
  MCP](mcp.md#the-hosted-server)).
- **The feed does not show a closing grant**: a grant given or deleted changes no document, so the next poll holds no item for it and
  its `reread` is false. An agent that follows the feed reads its units again after one ([Agents working together](agents-together.md)).

## Access

- **A search already admitted, or a call of an agent's tool, is answered on what its admission read; a new one is decided again, whole.**
  The admission reads once the credential, the project's state and what its reader may read. The search that follows it decides none of that
  again: it comes within the same request, and at the edge in a second call to the core, under a ticket that names the credential, the
  Spaces and the project's incarnation, and holds 300 seconds at the most. A masked reply reads nothing of it again. A reply in clear reads
  again, in the statement that reads its values, whether the credential still holds, whether its person is still a member of each Space or
  administers the project, and the levels of the clear, which only narrow it; not whether the project is active, whether it or a Space was
  deleted, or whether it is of the ticket's incarnation. So, for what changes between the admission and the reply to a person:

  | What changes | A masked reply | A reply in clear | A search sent after it |
  |---|---|---|---|
  | The credential ends | given | refused, `401 unauthorized` | `401 unauthorized` |
  | The person loses the last title they read a Space by, their membership of it or their administration of the project | given | refused, `403 not_a_member` | `403 not_a_member` |
  | The project is suspended | given | given | `403 project_not_active` |
  | The Space is deleted | given | given | `404 space_not_found`, or `403 not_a_member` to who was its member |
  | The project is deleted | given | given to a member of the Space, whatever else they are; refused, `403 not_a_member`, to an owner or an administrator who is no member | `404 project_not_found` |

  An API key ends when its holder's administration of the project does, when a Space its write cone names is deleted and when its project is
  ([Spaces and keys](spaces-and-keys.md)): each of these is, for a key's search, the table's first row. A suspended project, and a deleted
  Space of its read cone alone, are for a key what they are for a person.

  What is given is read while it is stored: a deletion's rows go two minutes after its commit
  ([Deletion](deletion.md#a-space-and-a-project)).
- **A write admitted before its writer was barred, or signed out everywhere, is still written**: each stage decides again the writer's
  right to write -- membership or grant, and whether the project and the Space still stand --, not the session. Its mandate, and the
  Space where a memory it replaces is read, stay those its admission read, at the edge for its ticket's 300 seconds.
- **A sign-in token mints a session each time it is presented, until it expires**, with the client's key its sign-in named; and signing
  out everywhere ends the product's sessions even where the identity provider's cannot be ended, its answer saying so.
- **A person the identity provider disables, deletes or signs out keeps what the product minted before**: a session to its end, an hour at
  the most; an MCP host's credential to its 15 minutes; and every API key they hold, to its own end, 90 days after its creation unless its
  issuer named another, a year at the most. The product asks the provider at each sign-in and each renewal, never at a request, and
  receives no event from it. Their keys end sooner where an administrator revokes them, `gb --admin keys revoke --held-by <subject>`
  taking every key they hold in the project, or ends their administration, `gb --admin administrators remove <subject>`; and in every
  project, with their sessions, where the installation's operator bars them, `./tools/bar-subject <subject> --operator <name>`
  ([the installation's guide](../../deploy/README.md), section 7).
- **The CLI gives each run of the system's keychain tool 5 seconds**, at each write, read and removal of a credential, or two where the
  local MCP server's list of tools reads a key, a budget for a tool that answers by itself, so a locked keychain is unlocked before the
  command; and a recovery that signs in or mints again goes to a new file the CLI chooses in its state folder, held to `--out`'s rules, or,
  where a folder above it is writable by its group or by others, as a umask of 002 can leave `~/.local`, is given as a command with `<path>`
  to fill. What a command past the bound answers, and when such a recovery is run, [Calling the CLI from a
  program](cli-from-a-program.md#a-refusal) says.
- **On Linux an item that is none of `gb`'s, left in the place of the administrator's session, costs that session its item too**: the
  keychain's tool removes the two together. The session kept there then lives to its end, 15 minutes at the most from its sign-in, which `gb`
  says; `gb auth login --close-compromise` ends it before.
- **A logout at the instant of a `gb auth login` can miss the administrator's session**: the keychain's tool gives one item at a time, so a
  sign-in takes the person's own out, to end another person's behind it, and puts it back. A logout in another terminal between the two
  finds none there, and the session lives to its end, 15 minutes at the most from its sign-in: run the logout again.
- **No answer carries a CORS header**: the core and the edge send no `Access-Control-*` header, so a web page cannot call them from a
  browser on another origin. A browser application calls through a server of its own.
- **An MCP host's sign-in decides one flow at a time in a browser**: of two started together, the later decides as a rule, and the other's
  approval is refused, `400 invalid_request`, to be started again. Any page can start a flow in that browser, and so make an approval in
  flight fail, never succeed.
- **An administrator may give the administration back to another administrator whom the owner is removing**: the owner removes
  administrators one at a time, each add is audited with who gave it, none of their keys holds again when the grant is given again, and
  whoever is removed last has nobody to give it back. A member cannot leave a Space on their own: an administrator removes them. Nothing
  bounds how many administrators a project has, or how many members a Space has.
- **An administrator's session is judged at the instant of their request**: a write of the administration whose session ends by the clock
  while the write waits, at most 20 seconds, still commits.
- **An administration's write can commit just after its administrator's grant ends**: a change of the exit switches or of the project's
  settings, an app's write -- a host's approval among them -- and a key's revocation read their administrator once, on their statement's
  snapshot. One that waits behind another transaction on the same row, up to its 20 seconds, commits after a removal made meanwhile, its
  audit line after the removal's.
- **A removal that waits for a write of the person it removes commits for its caller as they stood when it began**: the end of a grant, or
  the revocation of the keys a person holds, commits even if its caller logged out, lost their own administration or saw their session end
  during that wait, which lasts at most the statement's 20 seconds. It removes that person and no one else.
- **A list of identities reads the administrator's grant again in the statement that reads its page.** A removal committed before that
  statement withdraws the list in clear, or empties a masked page; one committed after leaves it answered as the statement found it, its
  forms rendered and its audit line written. The next list is refused.

## Writes

- **A document is known by the id its client gives it**: an edited PDF sent under a new id is a new document, beside the old one.
- **A write's text -- a page, a memory -- over 20,000 UTF-16 code units is refused.** The SDKs, the CLI and the local MCP count it before it
  leaves: a document with one page over that bound is refused whole, before any page is sent, and an untyped memory -- no `type`, no
  `records` -- whose text copies no tag before it is sent, each naming its length and the bound. The REST edge and the hosted MCP count
  nothing first: such a write, its body within the edge's 256 KiB, reaches the masker, which refuses it `content_too_long` without its
  length and the bound, at the REST edge `413`, at the hosted MCP in the tool's result ([MCP](mcp.md#the-hosted-server)). So does the
  masker, by any client, for a text that copies a tag, counted once it has made its copies values, and for a typed write, the text its
  records render. A body past the edge's 256 KiB the edge refuses itself, `413 body_too_large`, at the hosted MCP a JSON-RPC error whose
  data names it. A write within the bound is masked whatever its count of the named-entity model's tokens: whole, the model reading it in
  windows of at most 2,304 of its tokens.
- **A text holding a NUL character or an unpaired surrogate is refused**: the core answers such a request `400 unstorable_text` before its
  route runs, reading a JSON body's keys and values, a form's fields and the headers, since no row can hold such text; and the clients
  refuse a document with such a page before they send any page. The masker refuses, whole and before reading any of it, a page, a memory,
  a search's question or a turn holding a lone surrogate, one half of a UTF-16 pair, as a cut through an emoji leaves. The sealed API then
  answers `400 envelope_invalid`, and the clients stop a document at that page; the edge answers `400 invalid_request`. At both the issue
  is `mask_input_refused`, at the member that holds the text: `/content`, `/question`, a turn's `/text`.
- **A write naming more than 512 identities is refused**, `413 content_too_long` naming `too_many_identities`: a page is one write.
- **A write the masker cannot mask in its call's time on its machine is refused**, `413 content_too_long` naming `content_too_slow`, a
  refusal that lasts: the clients stop a document at such a page, to be sent in smaller pages. A page dense in the model's tokens to the
  units' bound -- ideographs, emoji -- meets it on a slow processor, refused at its first window read. A page that met a busy masker and
  ran out of its time is answered `503 deadline_exceeded`, which the clients send again, to their budget of attempts; so is a page whose
  first window alone outruns its call, on a processor too slow to read one, which nothing tells from a model that stopped, and one whose
  own work outruns its call by less than its request spent before the call. The call decides from the times of its own requests read so
  far, so that where other work shares the processor -- another process, or the model's first request after a rest -- a page near the
  bound may be refused for good where the same page sent at a quieter time is read.
- **A search's or a chat's question, and a brief, a type or a record a model writes, over 8,192 of the model's tokens is refused**,
  `content_too_long`, before a rule or the model reads a word of it: each is masked as one text. An answer whose model writes past them
  is unusable for its length, and the facts it offers past them are offered without their masked text.
- **The clients send a PDF's pages alone unless asked otherwise** -- `whole: true` in TypeScript, `whole=True` in Python, `--whole` beside
  `gb memories ingest --document` --: each page then makes a version of its own, complete at once, so that a reader may read the document
  before its last page has come ([The memory](memory.md#how-a-document-enters)). The pages past the end of a shorter edition stay in the
  document.
- **Pages sent alone each ask the model for a brief where their sender does not say that others follow** ([What it is and how it
  works](how-it-works.md#the-ingest-a-write-then-three-stages)): a program that sends them by calls of its own, without `pagesFollow`, or by
  a client of 1.0.x. A brief once begun is paid for, though the next page's version takes its place.
- **A document sent whole fails where a week passes with no new page of it, its version still incomplete**: the pages that had come end
  failed. A page sent after that, or once a newer edition has come, is masked and taken into no version, its `version` 0: `gb` stops there,
  while the SDKs' `ingestDocument` goes on to its last page and gives each one's `version` back. Send the document again from its first
  page, by its `sourceDoc` and `whole`, without `resume`.
- **A document sent whole is written whole or not at all.** Every page waits for the last, and one is refused where the key that sent it has
  ended by then, or where, since it was masked, a person was erased, a veto came or the masking profile began to mask more. One page refused
  refuses the edition: a reader keeps the one before, or has none where none came before, and every page's job ends `refused`, by that
  page's reason. Send the whole file again. Where a newer edition is written first, a page refused already keeps its reason and the others
  end with nothing written, `unchanged` `older_version`: so follow every page's job, and send that file again only where it is still the
  edition to be read. `gb`, with `--wait` or `--wait-all`, says so and gives the line; where another key goes on with a document it sends
  every page again by itself, and the SDKs do not. A page sent alone is refused alone, and takes nothing from what was sent of that page
  before it.
- **While the model provider's quota is spent, a write's job waits**: it goes back to the queue without counting the attempt, and comes
  back after the wait the provider names, a second at least; where the provider names none, it waits 5, 10, 20 and 40 minutes, then an
  hour at a time, and comes to the hour sooner where it had waited for the provider before. A job whose wait would end more than a week
  after its first wait ends failed, `wait_past_horizon`, with `until`, the date it would have waited until, where a date-time can write that
  date: past the year 9999, the job gives no `until`. A refusal that lasts -- the provider refusing the text, its length, the model or the
  key -- fails the job at its first attempt, and the job is not tried again.
- **While the model provider is away, a document's brief and its records wait for it, and its passages do not.** A later stage none of whose
  calls the provider took -- its address not reached, a connection dropped within a second, a rate (`429`), a `5xx` other than `504` -- goes
  back to the queue without counting the attempt. It comes back after a pause that doubles from a second to an hour, or after the wait the
  provider names where that is longer, within the same week: so a document whose passages were written as the provider went away has its
  brief and its records within an hour or so of its return, with nothing to send again. But whoever wrote waits for the first stage: it has
  three attempts, some four seconds in all where each is refused at once, and a write whose job has failed so is sent again, under a new
  Idempotency-Key.
- **A stage is given up sooner where its own text may be why, or where the provider takes some of its calls.** A `500` does not say whether
  the provider is failing or this text fails it, nor does a dropped connection, or a `5xx` other than `502`, `503` and `529`: a stage waits
  for the end of one within its first thirty-six waits alone, from half a day to a day, and then has its three attempts, an hour apart at
  the most. And an attempt whose provider answered a call, or cut it short, counts as one of the three, since the next pays for that call
  again: where the provider takes the call for the types of a document's records and none for the records, three times in a row, the document
  has no record until it is sent again.
- **A document whose calls are refused for a rate can stay `queued` for as long as a week.** Each refusal is waited for, since none says
  whether the provider would ever take the request. Look at the limits of the model account, of its project and of the gateway, those of the
  day among them. Where a single request asks for more than they grant, have the limit raised, or send the text in parts.
- **How far a write's brief and records have come is told for as long as its job is kept**, a day past the job's own end. Where a stage
  waits longer than that, for a quota or for a provider that is away, the job is answered `404 job_not_found`, and `gb jobs get --wait-all`
  ends there; the feed (`readChanges`) still says when the document's stage comes.
- **A long document's brief and records come from its start**: its brief from the start of its masked passages, 24,000 characters at the
  most, and none where that start is past the masker's budget; its records from its first eight sections, each of whole passages of at
  most 18,000 characters but for a longer passage alone, and from none where the schema step chose no type; a section whose own pages are
  past the masker's budget is not read either. Every passage stays within the search's and the tools' reach.
- **A section is read without the brief where its pages, the brief and the pages the brief names pass what one call to the masker
  carries**, 63 writes, a page a write. Its records then come from its own pages, without the brief's parties, terms and sections. In a
  document of many short pages, every section after the first may be read so.
- **A document gives at most 480 records**, shared by its sections: each has its share, sixty where they are eight, and what the others leave.
  Of a document that states more, the facts past them are in no record; its sections are counted read in part, and the records tool says so.
- **A part of a document may give no record**: where the model's provider refuses its text, where it gives no answer for it however little
  of it is asked, or where the time of the job's calls, eight and a half of its 10 minutes, ends first. The records of the rest are written
  and the job succeeds; the records tool says how many documents were not read whole, and the worker's line what the provider said. Sent
  again, the document is read again whole. Of a dense document of eight sections, some fifty facts in each, all is read at 90 tokens a second
  and at half that speed; at a quarter of it, half may be left. An account of ten calls a minute reads it in some four minutes, one of four
  in seven, and one of three or fewer may leave parts of it.
- **What a model itself leaves out is told by nobody.** A fact that it passes over as it reads a section is in no record, and nothing says so.
  What is asked for again is a table that it gave nothing of, where it had no room for its rows, and, in a section of 25 records or more
  whose text mostly states facts, each sentence and each row that it passed over.
- **One line, or one sentence, is not cut**: where its facts are more than an answer holds it is asked for again, what was written of it told,
  for as long as an answer brings something new; where the call for it alone is cut, it is left. The section is then counted read in part.
- **A reference that a text writes with marks around it is joined to an app's only where the app's was there first** ([What holds
  now](what-holds-now.md#a-records-unit)). A text read before the app's first record of `LB-1042` keeps its `[LB-1042]`, a unit of its own, and
  what later texts write so goes on under it. A number, a letter or a word alone, `(2)` or `"Atlas"`, and a sum, `(EUR 1,200)`, are never
  joined. And a reference written otherwise than the app's -- `#LB-1042`, `lb-1042`, `LB 1042` -- is another key.
- **The text that no record was taken from is told by count, not by place**: the records tool says how many documents in a read's reach were
  read only in part, or not at all since a type proposed for them was refused, with their sections, and names five, or of more than a thousand
  none ([What holds now](what-holds-now.md#what-a-reader-is-shown)); not which of a document's pages were left, nor whether they state a fact
  of the type asked, which nobody knows: so it says it of the sets of every type that texts fill. The other tools say nothing of it, nor does
  an answer's `complete`.
- **A document that nothing was read of for another reason is not told of**, and no set of records says that it may lack its facts: one
  whose records are still to come, as where its pages are sent one after another and the last has not come, where a newer version of it has
  just been received or where a stage waits for the model provider, which [its job's `laterStages`](memory.md#how-a-document-enters) say;
  one whose brief or records failed; one written while its project's records were off; one for which no type was chosen -- a short memory
  that states no fact, or any that fits none of the catalog's types once its writer's documents have created [their 20](#types-and-agents)
  --; and one whose every section is past the masker's budget. The worker's line of its third stage counts its sections unread.
- **An end user writes no document of pages**: a page that names its document beside an end user is refused, `400 invalid_request`, by the
  core and by the clients before they send it. A page sent under an end user with no such name is written as a memory of that end user's
  alone, whatever its sealed provenance says.
- **A sealed write's receipt is not encrypted**: it is its job's receipt in plain JSON, its document's id and version among it, the first
  time and when asked again.

## Deletion and erasure

- **A deletion is committed before the masker is told**: it stands where the notice does not arrive, and what the masker keeps of the
  project in memory -- its caches of a document's readings, the parts of an identity step or of an erasure -- ends at its idle end,
  eleven minutes after its last use at the most.
- **A stage that started before its Space was deleted may already have sent the Space's text to the masker or to its model**; its commit
  writes nothing of it.
- **Making a Space waits for what the database is clearing up at that moment after a deletion or an erasure**, one table or one index, and
  for nothing after it; every other write goes on. Where that one thing outlasts the request it is refused, `503`: send it again. The
  clean-up of a table never does; the rebuild of an index may from some seven million memories on, at some three seconds a million on the
  machine tried, or for a minute where a transaction opened since holds it up.
- **Making a Space waits for the search, the write or the backup that it finds at work too**, and whoever comes after waits behind it for two
  seconds at the most, or not at all where what it waits for has gone on for as long already. It is refused, `503`, where that outlasts the
  request, or where searches longer than those two seconds come one upon another with no moment between.
- **The identifier of an erased account, or of an app's deleted end user, may stay in the files of the database's indexes for a day**, and for
  as long as their rebuild then lasts, some half a minute an index on ten million rows: an index copies some of its keys where no clean-up
  reaches, and those that may hold one are rebuilt once a day at the most, for every such deletion by then. No request is given it. It stays
  longer only while something of the operator's holds the rebuild up. An erased person's name stays there too where the name of a record type
  held it in clear, until the operator rebuilds the indexes by that name ([the installation's
  guide](../../deploy/README.md#9-what-an-installation-holds-and-its-copies) says what holds a rebuild up, and how to make one by hand).
- **A deletion leaves what another row still names**: an identity or a value the project still holds elsewhere, and a type a record still
  names, with the id of the document it was made of.
- **The identities only a deleted document's rows named stay sealed in the project's registry** until the worker's batch retires them:
  the batch falls due a day after the deletion that opened it, and runs after the worker's other deletion work, later where it fails and
  is put off.
- **What the identity step read of a deleted document stays in its archives until the project's next step publishes**: the step's cached
  judgments and proposals whose windows came from a deleted document stay until a step publishes, which takes out every row a deletion
  made stale. What stays is their pairs' scores and their windows' provenance, sealed under a key of the masker's, and keyed digests of
  their prompts. A project past the step's bounds, 256 MiB of inputs or 20,000 identities of names, publishes no step, so these rows stay
  until a step publishes or the project is deleted.
- **The id of a memory written through the hosted MCP is drawn of its call, its text among it**, under a key that the masker alone holds
  ([The MCP](mcp.md#the-hosted-server)), and stays where any memory's id does, past an erasure of what it said and past its deletion.
  Whoever lacks that key can try no text against it; whoever holds it beside the database can, until the key is taken out of the masker's
  secrets ([the installation's guide](../../deploy/README.md), section 4, "The continuations' keys").
- **A project's and a Space's creation receipts outlive every deletion and erasure**: each keeps the subject by which the identity
  provider names whoever created it, and a digest of the creation's Idempotency-Key.
- **An erasure leaves the forms of a person's name no masking read**: a part of the name alone, another spelling, and, where nothing
  says a text holds the person, the name in small letters or a first name that is an everyday word.
- **An erasure reads no MCP host's client id and no sign-in flow's client name**: the first, a URL, stays; the second, for its ten
  minutes.
- **A name an administrator writes after an erasure's last reading stays**: a Space's, an app's or a key's name.
- **An erasure by account ends its sign-ins only where no live project still holds it** as an owner, an administrator or a member.
- **A record that a person shares with nobody but a name held as a place goes with their erasure**: a shop that the project has read on
  cards' lines alone is held as one until a text names it in a sentence
  ([above](#what-is-masked-that-names-no-one-or-as-another-kind)), and a place keeps no record.
- **An amount, an address or a date of birth may stay past a person's erasure where the name beside it was read as a place's or an
  organization's**: a value is given to persons alone. Whoever asks for the erasure looks for it in the document the text came from.
- **A person's request names identities, and nothing ties them to the person**: the administrator who acts on it decides whose they are.
- **What a deletion or an erasure took stays in the installation's copies for their days, where it keeps them**: the copies are
  optional; where they are on, it stays in them for the copies' days, 30 unless the installation sets others, and as far past them as
  [the installation's guide](../../deploy/README.md) says (section 9), and a restore of the whole installation from them to a point
  before it brings it back unless its operator asks it again (section 10).
- **An erasure by identities leaves what a writer said of itself**: a record keyed `self` names its speaker by no identity, so that only an
  erasure by account, or a deletion of what its writer wrote, takes it.
- **An erasure by account that its project's deletion cuts short leaves the person's sign-out epoch**: a row naming the identity
  provider's subject and a counter, which the erasure takes at its end.
- **A form two identities share stays after either one's erasure**: in a text a model wrote, a form two of the project's identities share
  -- a surname two persons share -- takes a tag of its own, which neither identity's erasure takes, and a reply in clear shows it.
- **A name the profile leaves in clear inside a link, written with an escape or in camel case, is not found by its erasure**:
  `odalys%20quenfeld` or `OdalysQuenfeld` takes the keys of a different spelling than the name's, and stays.
- **An erasure rewrites a word written as a form of the person's name with a capital in it, even where it means something else**, in any
  text of the project; and another person's whole name that holds a form of theirs, which no masking read and no key says stands whole
  there, is cut where their form stands in it.
- **A name of the person's that no text of the project keyed when a purge or a check let it go has no key an erasure can make** -- no page
  held a key of it and no administrator's text named it --: a page written afterwards that leaves the name in clear, under a profile that
  leaves names in clear, is found by none of their erasures, which still say they finished.
- **An administrator's text that names a person in clear may leave that name with no key** where it commits while the worker reads the
  project's texts to decide which names it keeps -- a Space made or described, an app made or renamed, a key issued or rotated under a name
  --: the text keeps it in clear, and no erasure finds it there.
- **The core is told which names the project still keeps, never whose a key is**; but a name the check after a deletion lets go tells it
  that the rows that deletion took held a key of that name.
- **An erasure reads a stretch of the person's name of at most sixteen words and 1,024 code points**: a longer one, or a name only through
  runs its canonical form drops -- about a thousand spaces, signs or empty cells between two of its words, or marks inside one --, stays in
  clear. A stretch of more than sixteen units that starts or ends exactly where the core cut a passage's side inside a word is read from
  that passage but not from the whole document, and can stay in clear where it reaches the text only through such a run.
- **In a script that writes no space between words, an erasure rewrites a name written inside a longer word only where it spans at most
  sixteen of that script's units**: a longer one written against other letters stays in clear, as a name of more than sixteen words does.
  Written as whole words, it goes.
- **In a script with no capitals, a form of the person's name is read as their name wherever its letters stand**, in a text no key of
  theirs is on, inside a longer word too: a name of two ideographs that is also an everyday word goes from every text of the project that
  writes the word.
- **In a script that writes words apart, a name written against digits or other letters in one word stays in clear after the erasure** --
  a handle, or a name after an Arabic or Hebrew proclitic --; where their key is on that text, their name also standing alone there, the
  erasure takes the key off and leaves the glued mention.
- **An erasure takes every occurrence of the person's value that no record places**: where no record's evidence places their record
  holding the value in its passage -- a paraphrase, or a quote standing twice --, each occurrence of that value outside every record's
  stretch goes with them, another person's among them, whose record keeps the value under a new tag.
- **After an erasure gives a new tag to a value of theirs that another keeps, the typed records holding it are no answer's source until
  written again**: renamed, their digests no longer prove their lines.
- **A passage or a record an erasure rewrites is found by its words alone until a new version of its document replaces it**, where the
  erasure clears its vector ([Deletion](deletion.md#a-persons-erasure) says which vectors it clears): nothing computes that vector again, so
  the erasure waits for no model provider. A search by meaning does not reach such a passage, and the record search (`record_search`,
  `genesysbrain_record_search`) does not return such a record.
- **An erasure is refused on every attempt where a value it gives a new tag stands in a record at its bound**: the new tag is never
  shorter than the one it replaces and is longer where its counter takes another digit, so a unit key at its 2,048 bytes or a citation at
  its 2,000 characters that holds it passes its bound.
- **An erasure that renames a type retires the answers that listed its facts**: where the person's name stood in a type's or a field's
  name, every answer whose thread listed a fact with records of that type is retired, even where the fact names them nowhere.
- **A value a remembered fact copies from another write than its turn's is personal to the persons the fact names** -- a value of an
  earlier turn, of a row or of an offer --, so that an erasure of any of them takes it from the fact.
- **An erasure answers a little before the judge's model process that read the person's text has ended.** The erasure stops the identity
  step running in their project and waits for its end; the judge's runtime looks every 20 ms whether its caller has gone, then ends the
  model's process, its texts and buffers with it.
- **An answer goes with all it was shown, not with what its text uses**: an agent that reads a page of records for one value of one of them
  gives an answer that any document of that page retires, when it is deleted, with every later answer of the thread.
- **A memory written again without a person's name keeps the answers given off the version that named them**: the erasure of that person
  finds an answer by what is kept, and of a memory nothing kept says whom a version named once another took its place. Where the memory still
  names them, every answer given off its earlier versions goes; so does every one given off an earlier version of a document sent by its
  pages, whose last 256 names the project keeps until it erases a person the document holds. What an answer's own text holds of their name is
  written `[REDACTED]` either way.
- **An answer given by 1.0.0 or 1.0.1 goes with the sources it was kept with, which may be fewer than its agent was shown**: of a page of
  records, a unit's history, the values of a period, an identity's summary, a table's first lines or a masked answer's computation, those
  releases kept a part of the documents shown. The deletion of another, or the erasure of a person it names, leaves the answer in its
  thread. [The changelog](../../CHANGELOG.md) has a query that lists the answers resting on a record they kept nothing of; one goes with the
  deletion of its turn, or of its conversation.
- **An answer is tied to a document its agent's first list showed only where it rests on it or names it** -- by its address, its id, a
  value its title writes, or its title in any case. An answer that writes a listed title in its own words -- a paraphrase, the Turkic İ or
  ı, a typographic apostrophe for a straight one, another spacing between two scripts -- is not retired by that document's deletion. A
  title is sought anywhere in the answer's text, inside a longer word too, so a short title ties every answer that writes it.

## Clients of another release

- **An SDK, a CLI or a local MCP server of 1.0.0 may stop at an answer a later release adds to**: it takes a member more where its schema
  leaves the object open, and elsewhere, in most places, it refuses the whole answer, `response_invalid`, a write's among them, once the
  write is done. No 1.0.x release sends one; before an installation goes to a release that does, 1.1.0 or later, each is brought to 1.0.1 or
  later ([The two SDKs](sdks.md#what-a-later-release-may-answer)).
- **From 1.0.1 on a client holds an answer to its types, its required members and the form of its ids, days and tags alone**: a value
  outside its lists, a member it does not know, a text or a number past its bound are handed on as they came, and each choice a program
  makes on a value needs a default. Of a union it holds an answer to what every form requires, so an answer of a known form that lacks a
  member only that form requires is handed on too.
- **A client generated from the served document by a strict generator** stops at an addition to what the document closes, unless its
  generator is told to ignore what it does not know: the document says exactly what its own release answers.
- **The core's lines say with which client and release a key calls, where its requests name them, and never who a person is**: a line names
  the client and the release a request says, and the key it called with, never a session or whose it is; under a session, no client beside
  an id that leads to its person, such as the job of a write. A client of 1.0.0, or of another making, says nothing of itself, and neither
  does one whose header something on the way took off ([the installation's guide](../../deploy/README.md), section 7).

## Bounds

Among the product's bounds are a request's deadline of 20 seconds at the core and 25 at the edge, 90 and 115 for one that asks for an
answer, a job's deadline of 10 minutes, 25 units a page of records, 50 Spaces a read, the feed's two seconds at its head, and its deleted
documents' items kept 30 days. A credential's requests are limited by kind, in each process of the core, and a key's also by its app's limit
of requests a minute where an administrator sets one: past either, a request is answered 429 `rate_limited`, with the seconds to wait. At
the edge, REST and MCP alike, a request is first held to the address it comes from, 120 a minute with a burst of 30, and to all addresses
together, 6,000 with a burst of 600: behind the installation's front every client has the front's address, and those 120 are everyone's
([the installation's guide](../../deploy/README.md#7-what-the-processes-ask-of-the-deployment), "The client's address").

- **The creations of projects and Spaces are limited per credential, in each process of the core**: two sessions of one person, or a
  person who signs in again, each have their own limit. A credential creates 5 projects at once, then 5 a minute, and 10 Spaces at once,
  then 10 a minute; it sends 30 sealed writes at once -- a document's pages, memories --, then one a second. A credential is its bearer
  with the client key its request's proof verified with.
- **An answer, or a reasoned one, also spends a bucket of its own**: a burst of 10, then one every 5 seconds, for each credential in each
  process of the core, and for each person and each MCP host at the edge. Each step of the agent has 25 seconds. Its first context lists
  the first 40 documents its reader may read and the summaries of the question's first 6 identity tags: past 40 documents, an answer
  resting on that list is partial. A tool opened to agents outside the product reads at most 16 texts in clear in one call of `records`,
  and a plan of `private` at most 16 steps and 256 texts in clear.
- **An administrator's list of identities asked in clear carries its material within one call to the masker, 30 MiB.** Past it, an
  identity shows fewer of its forms. Asked with pairs, a side whose first writing does not fit is shown `not_held`, and a state too large
  gives no pairs: the page says 0, and no count of unsure pairs is given.
