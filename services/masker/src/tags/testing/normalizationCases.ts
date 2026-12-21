// The cases of the canonical and of the span's extension, each canonical and each extension measured apart: 112 pairs, in four
// sets (`set`) of 45, 12, 25 and 30, the two findings, the span pairs, controls and findings, the border cases of each rule and the
// 17 forms of six names, English only. A span control with no extension measured apart holds `measured: null`; for a finding,
// extend.test.ts pins what the extension gives (FINDINGS_MEASURED_HERE). Each `source` says what its case holds. The suites that
// read the cases are normalize.test.ts and extend.test.ts.

import type { NameType } from '../../entities.ts';

export type Outcome = 'one' | 'two';
export type PairCase = {
    readonly label: string;
    readonly set: 'first' | 'second' | 'third' | 'fourth';
    readonly a: string; readonly b: string; readonly typeA: NameType; readonly typeB: NameType;
    readonly expect: Outcome; readonly canonicalA: string; readonly canonicalB: string; readonly source: string;
};
/** A form the rules fold or split against the conservative expectation: a declared limit, pinned as measured. */
export type FindingCase = {
    readonly label: string; readonly a: string; readonly b: string; readonly typeA: NameType; readonly typeB: NameType;
    readonly conservative: Outcome; readonly measured: Outcome; readonly canonicalA: string; readonly canonicalB: string;
    readonly source: string;
};
export type SpanSide = { readonly sentence: string; readonly ner: string; readonly extended: string };
export type SpanPairCase = {
    readonly label: string; readonly type: NameType; readonly expect: Outcome; readonly source: string;
    readonly a: SpanSide; readonly b: SpanSide;
};
export type SpanControlCase = {
    readonly label: string; readonly type: NameType; readonly sentence: string; readonly ner: string;
    readonly expectText: string; readonly measured: string | null; readonly finding: boolean; readonly source: string;
};
export type BorderCase = {
    readonly rule: string; readonly type: NameType; readonly sentence: string;
    readonly narrow: readonly [number, number]; readonly wide: readonly [number, number];
    readonly dependsWithExtension: boolean; readonly dependsWithoutExtension: boolean;
};

export const PAIRS: readonly PairCase[] = [
    { label: 'positive-width', set: 'first', a: 'Ｌｕｃａ', b: 'Luca', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'luca', canonicalB: 'luca', source: 'rule 1: NFKC folds the full width' },
    { label: 'positive-name-order', set: 'first', a: 'Walker, Alice', b: 'Alice Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'alice walker', canonicalB: 'alice walker', source: 'rule 3: a person\'s "Last, First" turned around' },
    { label: 'different-legal-entities', set: 'first', a: 'Acme Inc', b: 'Acme LLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'acme inc', canonicalB: 'acme llc', source: 'rule 8: each legal form kept as its own code' },
    { label: 'different-person-diacritics', set: 'first', a: 'Jose Silva', b: 'José Silva', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'jose silva', canonicalB: 'jose silva', source: 'rule 10: the diacritics folded, a declared limit' },
    { label: 'positive-org-abbreviation', set: 'first', a: 'Acme Co.', b: 'Acme Company', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme co', canonicalB: 'acme co', source: 'rule 8: a legal form\'s spellings coded alike' },
    { label: 'same-name-punctuation-split', set: 'first', a: 'O\'Neil', b: 'ONeil', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'oneil', canonicalB: 'oneil', source: 'rule 6: the apostrophes removed without a space' },
    { label: 'company-person-class-name', set: 'first', a: 'Alice Walker Ltd', b: 'Alice Walker', typeA: 'ORGANIZATION', typeB: 'PERSON', expect: 'two', canonicalA: 'alice walker ltd', canonicalB: 'alice walker', source: 'rule 8: the legal form kept, so a company is not the person it is named after' },
    { label: 'typographic-apostrophe', set: 'first', a: 'O’Neil', b: 'O\'Neil', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'oneil', canonicalB: 'oneil', source: 'rule 6: a typographic apostrophe removed as the ASCII one is' },
    { label: 'title-stripped', set: 'first', a: 'Dr. Alice Walker', b: 'Alice Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'alice walker', canonicalB: 'alice walker', source: 'rule 5: a title goes before a full given name and another word' },
    { label: 'title-mrs-surname', set: 'first', a: 'Mrs. Walker', b: 'Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mrs walker', canonicalB: 'walker', source: 'rule 5: a title before one word alone stays' },
    { label: 'mr-vs-mrs-same-surname', set: 'first', a: 'Mr. Walker', b: 'Mrs. Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr walker', canonicalB: 'mrs walker', source: 'rule 5: a title before one word alone stays' },
    { label: 'dr-vs-mr-same-surname', set: 'first', a: 'Dr. Smith', b: 'Mr. Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'dr smith', canonicalB: 'mr smith', source: 'rule 5: a title before one word alone stays' },
    { label: 'prof-vs-bare-surname', set: 'first', a: 'Prof. Walker', b: 'Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'prof walker', canonicalB: 'walker', source: 'rule 5: a title before one word alone stays' },
    { label: 'sir-first-name', set: 'first', a: 'Sir John', b: 'John', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'sir john', canonicalB: 'john', source: 'rule 5: a title before one word alone stays' },
    { label: 'title-before-full-name', set: 'first', a: 'Mr. John Smith', b: 'John Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'john smith', canonicalB: 'john smith', source: 'rule 5, its positive control: a title before a full given name and a surname goes' },
    { label: 'mrs-husband-name-limit', set: 'first', a: 'Mrs. John Smith', b: 'Mr. John Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'john smith', canonicalB: 'john smith', source: 'declared limit: the old-style married name folds' },
    { label: 'generational-kept', set: 'first', a: 'John Smith Jr.', b: 'John Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'john smith jr', canonicalB: 'john smith', source: 'a generational suffix kept: no rule takes it off' },
    { label: 'generational-comma-form', set: 'first', a: 'Smith, John, Jr.', b: 'John Smith Jr', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'john smith jr', canonicalB: 'john smith jr', source: 'rule 3: "Last, First, Suffix" turned around' },
    { label: 'location-comma-not-inverted', set: 'first', a: 'Paris, France', b: 'France Paris', typeA: 'LOCATION', typeB: 'LOCATION', expect: 'two', canonicalA: 'paris france', canonicalB: 'france paris', source: 'rule 3: a person only, never a place' },
    { label: 'legal-form-spellings', set: 'first', a: 'ACME, INC.', b: 'Acme Incorporated', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme inc', canonicalB: 'acme inc', source: 'rule 8: a legal form\'s spellings coded alike, after a comma' },
    { label: 'bare-vs-suffixed', set: 'first', a: 'Acme', b: 'Acme Inc', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'acme', canonicalB: 'acme inc', source: 'linked by an alias, not by the canonical' },
    { label: 'stacked-legal-forms', set: 'first', a: 'Acme Co. Limited', b: 'Acme Co Ltd', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme co ltd', canonicalB: 'acme co ltd', source: 'rule 8: every trailing legal form coded, one after another' },
    { label: 'ampersand', set: 'first', a: 'Johnson & Johnson', b: 'Johnson and Johnson', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'johnson and johnson', canonicalB: 'johnson and johnson', source: 'rule 7: "&" read as "and"' },
    { label: 'hyphen', set: 'first', a: 'Mary-Jane Smith', b: 'Mary Jane Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'mary jane smith', canonicalB: 'mary jane smith', source: 'rule 9: other punctuation, a hyphen among it, read as a space' },
    { label: 'nfd-vs-nfc', set: 'first', a: 'Zoe\u{308} Mu\u{308}ller', b: 'Zoë Müller', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'zoe muller', canonicalB: 'zoe muller', source: 'rule 1: NFKC composes a decomposed writing' },
    { label: 'fullwidth-ideographic-space', set: 'first', a: 'Ａｌｉｃｅ\u{3000}Ｗａｌｋｅｒ', b: 'Alice Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'alice walker', canonicalB: 'alice walker', source: 'rule 1: NFKC folds the full width and the ideographic space' },
    { label: 'sharp-s-limit', set: 'first', a: 'Straße', b: 'Strasse', typeA: 'LOCATION', typeB: 'LOCATION', expect: 'two', canonicalA: 'straße', canonicalB: 'strasse', source: 'declared limit: no rule writes the sharp s as "ss"' },
    { label: 'dotted-capital-i', set: 'first', a: 'İstanbul', b: 'Istanbul', typeA: 'LOCATION', typeB: 'LOCATION', expect: 'one', canonicalA: 'istanbul', canonicalB: 'istanbul', source: 'rule 10: the capital I\'s dot folded last, the word whole' },
    { label: 'vietnamese-diacritics', set: 'first', a: 'Nguyễn', b: 'Nguyen', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'nguyen', canonicalB: 'nguyen', source: 'rule 10: the diacritics folded' },
    { label: 'comma-person-typed-org', set: 'first', a: 'Walker, Alice', b: 'Alice Walker', typeA: 'ORGANIZATION', typeB: 'PERSON', expect: 'two', canonicalA: 'walker alice', canonicalB: 'alice walker', source: 'rule 3 turns only a person around: declared' },
    { label: 'g2-initial-mr-vs-mrs', set: 'first', a: 'Mr. J. Smith', b: 'Mrs. J. Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j smith', canonicalB: 'mrs j smith', source: 'rule 5.1: an initial holding a dot keeps the title' },
    { label: 'g2-initial-caps-statement', set: 'first', a: 'MR J SMITH', b: 'MRS J SMITH', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j smith', canonicalB: 'mrs j smith', source: 'rule 5.3: a single letter keeps the title, in capitals too' },
    { label: 'g2-initial-mr-vs-ms', set: 'first', a: 'Mr. A. Walker', b: 'Ms. A. Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr a walker', canonicalB: 'ms a walker', source: 'rule 5.1: an initial holding a dot keeps the title' },
    { label: 'g2-initial-no-dot', set: 'first', a: 'Mr J Smith', b: 'Mrs J Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j smith', canonicalB: 'mrs j smith', source: 'rule 5.3: a single letter keeps the title' },
    { label: 'g2-particle-de', set: 'first', a: 'Mr. De Luca', b: 'Mrs. De Luca', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr de luca', canonicalB: 'mrs de luca', source: 'rule 5.6: a surname particle keeps the title' },
    { label: 'g2-particle-van', set: 'first', a: 'Dr. Van Helsing', b: 'Mrs. Van Helsing', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'dr van helsing', canonicalB: 'mrs van helsing', source: 'rule 5.6: a surname particle keeps the title' },
    { label: 'g2-particle-mac', set: 'first', a: 'Mr. Mac Donald', b: 'Mrs. Mac Donald', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr mac donald', canonicalB: 'mrs mac donald', source: 'rule 5.6: a surname particle keeps the title' },
    { label: 'g2-particle-st', set: 'first', a: 'Mr. St. John', b: 'Mrs. St. John', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr st john', canonicalB: 'mrs st john', source: 'rule 5.6: a surname particle keeps the title' },
    { label: 'g2-control-hyphen-surname', set: 'first', a: 'Mr. Walker-Smith', b: 'Mrs. Walker-Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr walker smith', canonicalB: 'mrs walker smith', source: 'control: a hyphenated surname alone after the title, which stays' },
    { label: 'g2-control-apostrophe-surname', set: 'first', a: 'Dr. O\'Neil', b: 'Mrs. O\'Neil', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'dr oneil', canonicalB: 'mrs oneil', source: 'control: a surname with an apostrophe alone after the title, which stays' },
    { label: 'g2-control-full-name', set: 'first', a: 'Mr. James Smith', b: 'James Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'james smith', canonicalB: 'james smith', source: 'control: a title before a full given name and a surname goes' },
    { label: 'v3-given-name-before-particle-surname', set: 'first', a: 'Dr. Mary De Luca', b: 'Mary De Luca', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'mary de luca', canonicalB: 'mary de luca', source: 'rule 5, its positive control: a title before a given name and a surname with a particle goes' },
    { label: 'v3-caps-full-name', set: 'first', a: 'MR JOHN SMITH', b: 'John Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'john smith', canonicalB: 'john smith', source: 'rule 5, its positive control: a title in capitals before a full given name goes' },
    { label: 'v3-title-before-initial-vs-bare', set: 'first', a: 'Ms. A. Walker', b: 'A. Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'ms a walker', canonicalB: 'a walker', source: 'declared split: an alias joins them' },
    { label: 'v3-given-name-spelled-like-particle', set: 'first', a: 'Mr. Van Morrison', b: 'Van Morrison', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr van morrison', canonicalB: 'van morrison', source: 'declared split: an alias joins them' },
    { label: 'r20-initial-no-final-dot', set: 'second', a: 'Mr. J.R Smith', b: 'Mrs. J.R Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j r smith', canonicalB: 'mrs j r smith', source: 'rule 5.1: an initial holding a dot keeps the title' },
    { label: 'r20-initial-hyphen', set: 'second', a: 'Mr. A.-B. Smith', b: 'Mrs. A.-B. Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr a b smith', canonicalB: 'mrs a b smith', source: 'rule 5.1: initials joined by a dash, holding a dot, keep the title' },
    { label: 'r20-initial-three-letters', set: 'second', a: 'Mr. J.R.R Tolkien', b: 'Mrs. J.R.R Tolkien', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j r r tolkien', canonicalB: 'mrs j r r tolkien', source: 'rule 5.1: three initials holding dots keep the title' },
    { label: 'r20-initial-complete-positive', set: 'second', a: 'Mr. J.R. Smith', b: 'Mrs. J.R. Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j r smith', canonicalB: 'mrs j r smith', source: 'rule 5.1: the control with the final dot' },
    { label: 'r20-full-name-positive', set: 'second', a: 'Dr. James Robert Smith', b: 'James Robert Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'james robert smith', canonicalB: 'james robert smith', source: 'rule 5: a title before a full given name and a surname goes' },
    { label: 'r20-legal-positive', set: 'second', a: 'Neural Labs L.L.C.', b: 'Neural Labs LLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'neural labs llc', canonicalB: 'neural labs llc', source: 'rule 8: a dotted spelling coded as its form' },
    { label: 'r20-different-companies-positive', set: 'second', a: 'Neural Labs LLC', b: 'Neural Labs LLP', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'neural labs llc', canonicalB: 'neural labs llp', source: 'rule 8: two legal forms, two codes' },
    { label: 'r20-same-company-final-comma', set: 'second', a: 'Neural Labs L.L.C.,', b: 'Neural Labs LLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'neural labs llc', canonicalB: 'neural labs llc', source: 'rule 7b: the trailing comma taken off, then rule 8' },
    { label: 'r20-same-person-title-no-space', set: 'second', a: 'Dr.Alice Walker', b: 'Dr. Alice Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'alice walker', canonicalB: 'alice walker', source: 'rule 5: a title glued by its dot goes as with a space' },
    { label: 'r20-person-legal-word', set: 'second', a: 'John Company', b: 'John Co', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'john company', canonicalB: 'john co', source: 'rule 8: legal forms coded for an organization only' },
    { label: 'r20-title-span-included', set: 'second', a: 'Mr. J.R. Smith', b: 'J.R. Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j r smith', canonicalB: 'j r smith', source: 'rule 5.1: a title before initials stays' },
    { label: 'r20-type-dependency', set: 'second', a: 'Smith, Alice', b: 'Alice Smith', typeA: 'ORGANIZATION', typeB: 'PERSON', expect: 'two', canonicalA: 'smith alice', canonicalB: 'alice smith', source: 'rule 3: the type decides, a person alone turned around' },
    { label: 'v4-initials-two-capitals', set: 'third', a: 'Mr. JR Smith', b: 'Mrs. JR Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr jr smith', canonicalB: 'mrs jr smith', source: 'rule 5.4' },
    { label: 'v4-initials-two-capitals-statement', set: 'third', a: 'MR JR SMITH', b: 'MRS JR SMITH', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr jr smith', canonicalB: 'mrs jr smith', source: 'rule 5.4' },
    { label: 'v4-initials-hyphen-no-dot', set: 'third', a: 'Mr. J-R Smith', b: 'Mrs. J-R Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j r smith', canonicalB: 'mrs j r smith', source: 'rule 5.2' },
    { label: 'v4-initials-spaced-dots', set: 'third', a: 'Mr. J. R. Smith', b: 'Mrs. J. R. Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j r smith', canonicalB: 'mrs j r smith', source: 'rule 5.1' },
    { label: 'v4-initials-three-dotted', set: 'third', a: 'Mr. J.R.R. Tolkien', b: 'Mrs. J.R.R. Tolkien', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j r r tolkien', canonicalB: 'mrs j r r tolkien', source: 'rule 5.1' },
    { label: 'v4-initials-three-capitals', set: 'third', a: 'Mr. JRR Tolkien', b: 'Mrs. JRR Tolkien', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr jrr tolkien', canonicalB: 'mrs jrr tolkien', source: 'rule 5.4' },
    { label: 'v4-initials-three-no-vowel', set: 'third', a: 'Mr. Jrr Tolkien', b: 'Mrs. Jrr Tolkien', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr jrr tolkien', canonicalB: 'mrs jrr tolkien', source: 'rule 5.5' },
    { label: 'v4-initial-accented', set: 'third', a: 'Mr. É. Dupont', b: 'Mrs. É. Dupont', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr e dupont', canonicalB: 'mrs e dupont', source: 'rules 5.1 and 5.3' },
    { label: 'v4-initials-two-capitals-vowel', set: 'third', a: 'Mr. AJ Smith', b: 'Mrs. AJ Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr aj smith', canonicalB: 'mrs aj smith', source: 'rule 5.4' },
    { label: 'v4-statement-two-letter-name', set: 'third', a: 'MR AL SMITH', b: 'MRS AL SMITH', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr al smith', canonicalB: 'mrs al smith', source: 'rule 5.4: in capitals a short name reads as initials' },
    { label: 'v4-initials-hyphen-dotted', set: 'third', a: 'Mr. J.-P. Dupont', b: 'Mrs. J.-P. Dupont', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j p dupont', canonicalB: 'mrs j p dupont', source: 'rule 5.1' },
    { label: 'v4-initials-two-no-vowel', set: 'third', a: 'Mr. Tj Smith', b: 'Mrs. Tj Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr tj smith', canonicalB: 'mrs tj smith', source: 'rule 5.5' },
    { label: 'v4-initials-title-no-space', set: 'third', a: 'Mr.J.R. Smith', b: 'Mrs.J.R. Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr j r smith', canonicalB: 'mrs j r smith', source: 'the glued title of rule 5, then rule 5.1' },
    { label: 'v4-full-name-al', set: 'third', a: 'Mr. Al Smith', b: 'Al Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr al smith', canonicalB: 'al smith', source: 'control: a two-letter word reads as initials (rule 5.4), so the title stays, a declared split an alias joins' },
    { label: 'v4-full-name-ed', set: 'third', a: 'Dr. Ed Jones', b: 'Ed Jones', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'dr ed jones', canonicalB: 'ed jones', source: 'control: as v4-full-name-al' },
    { label: 'v4-full-name-hyphenated', set: 'third', a: 'Mr. Jean-Pierre Dupont', b: 'Jean-Pierre Dupont', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'jean pierre dupont', canonicalB: 'jean pierre dupont', source: 'control: no one-letter group' },
    { label: 'v4-full-name-tom', set: 'third', a: 'Mr. Tom Jones', b: 'Tom Jones', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'tom jones', canonicalB: 'tom jones', source: 'control' },
    { label: 'v4-statement-three-letter-name', set: 'third', a: 'MR TOM JONES', b: 'Tom Jones', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr tom jones', canonicalB: 'tom jones', source: 'the declared split of rule 5.4: an alias joins them' },
    { label: 'v4-legal-llc-no-final-dot', set: 'third', a: 'Acme L.L.C', b: 'Acme LLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme llc', canonicalB: 'acme llc', source: 'rule 8 spellings' },
    { label: 'v4-legal-comma-dotted', set: 'third', a: 'Acme, L.L.C.', b: 'Acme LLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme llc', canonicalB: 'acme llc', source: 'rule 8' },
    { label: 'v4-legal-plc-no-final-dot', set: 'third', a: 'Acme P.L.C', b: 'Acme PLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme plc', canonicalB: 'acme plc', source: 'rule 8 spellings' },
    { label: 'v4-legal-co-company', set: 'third', a: 'Acme Co', b: 'Acme Company', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme co', canonicalB: 'acme co', source: 'rule 8' },
    { label: 'v4-legal-llc-vs-llp', set: 'third', a: 'Acme LLC', b: 'Acme LLP', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'acme llc', canonicalB: 'acme llp', source: 'rule 8' },
    { label: 'v4-legal-word-person-vs-org', set: 'third', a: 'John Company', b: 'John Company', typeA: 'PERSON', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'john company', canonicalB: 'john co', source: 'rule 8: an ORGANIZATION only' },
    { label: 'v4-legal-word-location', set: 'third', a: 'Acme Co', b: 'Acme Company', typeA: 'LOCATION', typeB: 'LOCATION', expect: 'two', canonicalA: 'acme co', canonicalB: 'acme company', source: 'rule 8: an ORGANIZATION only' },
    { label: 'found-two-titles-glued', set: 'fourth', a: 'Prof.Dr.Alice Walker', b: 'Alice Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'alice walker', canonicalB: 'alice walker', source: 'two titles, each glued by its dot (rule 5: one or more titles)' },
    { label: 'found-title-glued-one-word', set: 'fourth', a: 'Mr.Smith', b: 'Mrs.Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr smith', canonicalB: 'mrs smith', source: 'a glued title before a single word stays, as with a space' },
    { label: 'found-initial-en-dash', set: 'fourth', a: 'Mr. Jean–P Dupont', b: 'Mrs. Jean–P Dupont', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr jean p dupont', canonicalB: 'mrs jean p dupont', source: 'rule 5.2 with any dash, the conservative reading of hyphen (with the ASCII hyphen only, these two fold)' },
    { label: 'found-abbreviated-given-name', set: 'fourth', a: 'Mr. Wm Smith', b: 'Mrs. Wm Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr wm smith', canonicalB: 'mrs wm smith', source: '\'Wm\' (William) has no vowel, so the title stays (rule 5.5)' },
    { label: 'found-diacritic-vowel', set: 'fourth', a: 'Dr. Zoë Müller', b: 'Zoë Müller', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'zoe muller', canonicalB: 'zoe muller', source: 'rule 5.5 folds the diacritics before it looks for a vowel' },
    { label: 'found-o-stroke-no-vowel', set: 'fourth', a: 'Mr. Bjørn Larsen', b: 'Bjørn Larsen', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr bjørn larsen', canonicalB: 'bjørn larsen', source: 'the o with a stroke does not decompose and is not in the vowel list, so the title stays: a split an alias joins, never a merge' },
    { label: 'found-non-latin-given-name', set: 'fourth', a: 'Dr. Иван Петров', b: 'Иван Петров', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'dr иван петров', canonicalB: 'иван петров', source: 'rule 5.5 knows only Latin vowels, so a Cyrillic given name keeps the title: a split an alias joins, never a merge' },
    { label: 'found-hyphenated-surname-alone', set: 'fourth', a: 'Mr. Al-Hashimi', b: 'Mrs. Al-Hashimi', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr al hashimi', canonicalB: 'mrs al hashimi', source: 'one word after the title, which stays (the control of found-arabic-article-al)' },
    { label: 'found-legal-sa-vs-sas', set: 'fourth', a: 'Acme S.A.', b: 'Acme S.A.S.', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'acme sa', canonicalB: 'acme sas', source: 'the optional dots never turn one form of the list into another' },
    { label: 'found-legal-lp-vs-llp', set: 'fourth', a: 'Acme L.P.', b: 'Acme L.L.P', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'acme lp', canonicalB: 'acme llp', source: 'the optional dots never turn one form of the list into another' },
    { label: 'found-legal-co-vs-corp', set: 'fourth', a: 'Acme Co.', b: 'Acme Corp.', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'acme co', canonicalB: 'acme corp', source: 'the optional dots never turn one form of the list into another' },
    { label: 'found-legal-dotted-gmbh', set: 'fourth', a: 'Acme G.m.b.H.', b: 'Acme GmbH', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme gmbh', canonicalB: 'acme gmbh', source: 'a dot after each letter, for every abbreviated form' },
    { label: 'found-legal-spaced-dots', set: 'fourth', a: 'Acme L. L. C.', b: 'Acme LLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two', canonicalA: 'acme l l c', canonicalB: 'acme llc', source: 'spaces inside a dotted form are not one of its spellings: a split an alias joins, never a merge' },
    { label: 'found-trailing-semicolon', set: 'fourth', a: 'Acme Limited;', b: 'Acme Ltd', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme ltd', canonicalB: 'acme ltd', source: 'rule 7b with a semicolon' },
    { label: 'found-trailing-colon-spaced', set: 'fourth', a: 'Acme L.L.C. :', b: 'Acme LLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme llc', canonicalB: 'acme llc', source: 'rule 7b with a colon and the space before it' },
    { label: 'found-legal-word-no-type', set: 'fourth', a: 'Acme Company', b: 'Acme Co', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'acme company', canonicalB: 'acme co', source: 'rule 8 for an ORGANIZATION only, so not for a null type; the null type is unreachable (canonicalName takes a NameType): typed PERSON, the same rule' },
    { label: 'found-arabic-article-al', set: 'fourth', a: 'Mr. Al Hashimi', b: 'Mrs. Al Hashimi', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr al hashimi', canonicalB: 'mrs al hashimi', source: 'the Arabic article that opens a surname has two letters (rule 5.4) and is a particle (rule 5.6)' },
    { label: 'found-title-cased-initials', set: 'fourth', a: 'Mr. Aj Smith', b: 'Mrs. Aj Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr aj smith', canonicalB: 'mrs aj smith', source: 'initials that a system title-cased (AJ -> Aj) have two letters (rule 5.4)' },
    { label: 'found-particle-bin', set: 'fourth', a: 'Mr. Bin Rashid', b: 'Mrs. Bin Rashid', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr bin rashid', canonicalB: 'mrs bin rashid', source: 'an Arabic particle of three letters (rule 5.6)' },
    { label: 'found-particle-ben', set: 'fourth', a: 'Mr. Ben David', b: 'Mrs. Ben David', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr ben david', canonicalB: 'mrs ben david', source: 'a Hebrew particle (rule 5.6)' },
    { label: 'found-particle-vom', set: 'fourth', a: 'Dr. Vom Stein', b: 'Mrs. Vom Stein', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'dr vom stein', canonicalB: 'mrs vom stein', source: 'a German particle (rule 5.6)' },
    { label: 'found-given-name-ben-split', set: 'fourth', a: 'Mr. Ben Smith', b: 'Ben Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'mr ben smith', canonicalB: 'ben smith', source: 'Ben is a given name and a particle, so the title stays: a declared split an alias joins' },
    { label: 'found-generational-not-the-other-word', set: 'fourth', a: 'Dr. Smith Jr.', b: 'Mr. Smith Jr.', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'dr smith jr', canonicalB: 'mr smith jr', source: 'a generational suffix is not the other word after a given name' },
    { label: 'found-generational-comma-not-the-other-word', set: 'fourth', a: 'Dr. Smith, Jr.', b: 'Mr. Smith, Jr.', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'dr smith jr', canonicalB: 'mr smith jr', source: 'the same with the comma form of the suffix' },
    { label: 'found-generational-control', set: 'fourth', a: 'Dr. John Smith Jr.', b: 'John Smith Jr.', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'john smith jr', canonicalB: 'john smith jr', source: 'control: a given name, a surname, then the suffix, and the title goes' },
    { label: 'found-possessive-person', set: 'fourth', a: 'John Smith\'s', b: 'John Smiths', typeA: 'PERSON', typeB: 'PERSON', expect: 'two', canonicalA: 'john smith', canonicalB: 'john smiths', source: 'a person\'s final possessive goes before the apostrophes (rule 6a)' },
    { label: 'found-possessive-person-typographic', set: 'fourth', a: 'John Smith’s', b: 'John Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'john smith', canonicalB: 'john smith', source: 'control: the possessive with a typographic apostrophe is the person' },
    { label: 'found-trailing-comma-before-inversion', set: 'fourth', a: 'Walker, Alice,', b: 'Alice Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'alice walker', canonicalB: 'alice walker', source: 'rule 7b goes before rule 3, which then reads Last, First' },
    { label: 'found-trailing-closing-paren', set: 'fourth', a: 'Acme L.L.C.)', b: 'Acme LLC', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one', canonicalA: 'acme llc', canonicalB: 'acme llc', source: 'rule 7b takes closing brackets and quotes as well' },
    { label: 'found-leading-opening-quote', set: 'fourth', a: '“Dr. Alice Walker', b: 'Alice Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one', canonicalA: 'alice walker', canonicalB: 'alice walker', source: 'rule 7b takes an opening quote at the head, so rule 5 sees the title' },
];

export const FINDINGS: readonly FindingCase[] = [
    { label: 'finding-double-surname', a: 'Mr. Lloyd Webber', b: 'Mrs. Lloyd Webber', typeA: 'PERSON', typeB: 'PERSON', conservative: 'two', measured: 'one', canonicalA: 'lloyd webber', canonicalB: 'lloyd webber', source: 'declared limit: a two-word surname after the title reads as a given name and a surname, so the title goes and two people who share the surname fold' },
    { label: 'finding-org-apostrophe', a: 'Lloyd\'s', b: 'Lloyds', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', conservative: 'two', measured: 'one', canonicalA: 'lloyds', canonicalB: 'lloyds', source: 'declared limit: rule 6 drops the apostrophe without a space and, for a company, the final \'s is often its name (McDonald\'s), so it is not trimmed: Lloyd\'s and Lloyds, two companies, fold' },
];

export const SPAN_PAIRS: readonly SpanPairCase[] = [
    { label: 'span-title-left-out', type: 'PERSON', expect: 'two', source: 'the NER leaves the title out', a: { sentence: 'Mr. J.R Smith paid.', ner: 'J.R Smith', extended: 'Mr. J.R Smith' }, b: { sentence: 'Mrs. J.R Smith paid.', ner: 'J.R Smith', extended: 'Mrs. J.R Smith' } },
    { label: 'span-legal-form-left-out', type: 'ORGANIZATION', expect: 'two', source: 'the NER leaves the legal form out', a: { sentence: 'Acme Inc. signed.', ner: 'Acme', extended: 'Acme Inc.' }, b: { sentence: 'Acme LLC signed.', ner: 'Acme', extended: 'Acme LLC' } },
    { label: 'span-generational-left-out', type: 'PERSON', expect: 'two', source: 'the NER leaves Jr. out', a: { sentence: 'John Smith Jr. arrived.', ner: 'John Smith', extended: 'John Smith Jr.' }, b: { sentence: 'John Smith arrived.', ner: 'John Smith', extended: 'John Smith' } },
];

export const SPAN_CONTROLS: readonly SpanControlCase[] = [
    { label: 'span-control-mr-and-mrs', type: 'PERSON', sentence: 'Mr. and Mrs. Smith', ner: 'Smith', expectText: 'Mrs. Smith', measured: 'Mrs. Smith', finding: false, source: 'only the title right before the span' },
    { label: 'span-control-dear', type: 'PERSON', sentence: 'Dear Smith', ner: 'Smith', expectText: 'Smith', measured: 'Smith', finding: false, source: 'no title, no extension' },
    { label: 'span-control-title-glued', type: 'PERSON', sentence: 'Dr.Alice Walker paid.', ner: 'Alice Walker', expectText: 'Dr.Alice Walker', measured: 'Dr.Alice Walker', finding: false, source: 'a title glued by its dot, as rule 5 reads one' },
    { label: 'span-control-generational-comma', type: 'PERSON', sentence: 'Smith, John, Jr. arrived.', ner: 'Smith, John', expectText: 'Smith, John, Jr.', measured: 'Smith, John, Jr.', finding: false, source: 'the comma form of the suffix, so rule 3 sees all of it' },
    { label: 'span-control-two-forms', type: 'ORGANIZATION', sentence: 'Acme Co. Limited signed.', ner: 'Acme', expectText: 'Acme Co. Limited', measured: 'Acme Co. Limited', finding: false, source: 'the forms one after the other, as rule 8 codes them' },
    { label: 'span-control-longest-form', type: 'ORGANIZATION', sentence: 'Acme S.A.S. signed.', ner: 'Acme', expectText: 'Acme S.A.S.', measured: 'Acme S.A.S.', finding: false, source: 'the longest spelling, never S.A inside S.A.S.' },
    { label: 'span-control-dash-goes-on', type: 'ORGANIZATION', sentence: 'Acme co-founded Beta.', ner: 'Acme', expectText: 'Acme', measured: 'Acme', finding: false, source: 'a form that a dash continues is a word, not a form' },
    { label: 'span-control-form-not-for-person', type: 'PERSON', sentence: 'Acme Inc. signed.', ner: 'Acme', expectText: 'Acme', measured: 'Acme', finding: false, source: 'legal forms extend only an ORGANIZATION' },
    { label: 'span-control-title-not-for-org', type: 'ORGANIZATION', sentence: 'Mr. Smith Jr. signed.', ner: 'Smith', expectText: 'Smith', measured: 'Smith', finding: false, source: 'titles and suffixes extend only a PERSON' },
    { label: 'span-control-verb-sa', type: 'ORGANIZATION', sentence: 'Acme limited its losses.', ner: 'Acme', expectText: 'Acme', measured: null, finding: false, source: 'the capital rule: the lowercase verb "limited", spelled like the legal form Limited, stays out' },
    { label: 'span-control-verb-miss', type: 'PERSON', sentence: 'I miss J. Smith.', ner: 'J. Smith', expectText: 'J. Smith', measured: 'J. Smith', finding: false, source: 'the verb \'miss\', spelled like the title but in lowercase, stays out' },
    { label: 'span-control-job-title-sr', type: 'PERSON', sentence: 'John Smith, Sr. VP of sales, signed.', ner: 'John Smith', expectText: 'John Smith', measured: 'John Smith', finding: false, source: '\'Sr.\' for senior, after a comma and before a capitalized word, stays out' },
    { label: 'span-control-suffix-before-sentence', type: 'PERSON', sentence: 'I met John Smith Jr. He paid.', ner: 'John Smith', expectText: 'John Smith Jr.', measured: 'John Smith Jr.', finding: false, source: 'control: with no comma the suffix is taken before a new sentence as well' },
    { label: 'span-control-title-capitals', type: 'PERSON', sentence: 'MR. J.R SMITH PAID.', ner: 'J.R SMITH', expectText: 'MR. J.R SMITH', measured: 'MR. J.R SMITH', finding: false, source: 'control: a title in capitals is capitalized' },
    { label: 'span-control-form-capitalized', type: 'ORGANIZATION', sentence: 'Acme Plc has signed.', ner: 'Acme', expectText: 'Acme Plc', measured: null, finding: false, source: 'the capital rule: only the first letter of the form must be a capital' },
    { label: 'finding-span-title-lowercase', type: 'PERSON', sentence: 'i saw mr. j.r smith yesterday.', ner: 'j.r smith', expectText: 'mr. j.r smith', measured: null, finding: true, source: 'the declared limit of a text written in lowercase: a title the NER leaves out stays out' },
    { label: 'finding-span-form-lowercase', type: 'ORGANIZATION', sentence: 'acme llc has signed.', ner: 'acme', expectText: 'acme llc', measured: null, finding: true, source: 'the declared limit of a text written in lowercase: a legal form the NER leaves out stays out' },
    { label: 'finding-span-suffix-comma-before-sentence', type: 'PERSON', sentence: 'I met John Smith, Jr. He paid.', ner: 'John Smith', expectText: 'John Smith, Jr.', measured: 'John Smith', finding: true, source: 'declared limit: after a comma a suffix before a capitalized word stays out, so the comma form at the end of a sentence is lost (the other side of \'Sr. VP\')' },
    { label: 'finding-span-job-title-no-comma', type: 'PERSON', sentence: 'John Smith Sr. VP of sales signed.', ner: 'John Smith', expectText: 'John Smith', measured: 'John Smith Sr.', finding: true, source: 'declared limit: with no comma the suffix is always taken, so \'Sr.\' for senior right after the name joins it' },
    { label: 'finding-span-verb-in-capitals', type: 'ORGANIZATION', sentence: 'ACME LIMITED ITS LOSSES.', ner: 'ACME', expectText: 'ACME', measured: null, finding: true, source: 'the declared limit of a text written in capitals: a verb spelled like a form is taken as the form' },
];

export const BORDERS: readonly BorderCase[] = [
    { rule: '1 NFKC: a no-break space at the border', type: 'PERSON', sentence: 'Luca\u{a0}paid.', narrow: [0, 4], wide: [0, 5], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '2 trim and collapse: spaces at the border', type: 'PERSON', sentence: 'We met Alice Walker today.', narrow: [7, 19], wide: [6, 20], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '3 Last, First (PERSON): a trailing comma', type: 'PERSON', sentence: 'Walker, Alice, paid the bill.', narrow: [0, 13], wide: [0, 14], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '3 Last, First (PERSON): the comma form of a generational suffix', type: 'PERSON', sentence: 'Smith, John, Jr. arrived.', narrow: [0, 11], wide: [0, 16], dependsWithExtension: false, dependsWithoutExtension: true },
    { rule: '4 lowercase: a space at the border of a name in capitals', type: 'PERSON', sentence: 'ALICE WALKER paid.', narrow: [0, 12], wide: [0, 13], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '5 titles (PERSON): the title before an initial', type: 'PERSON', sentence: 'Mr. J.R Smith paid.', narrow: [4, 13], wide: [0, 13], dependsWithExtension: false, dependsWithoutExtension: true },
    { rule: '5 titles (PERSON): the title before a full given name', type: 'PERSON', sentence: 'Dr. Alice Walker paid.', narrow: [4, 16], wide: [0, 16], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '5 titles (PERSON): the generational suffix, kept', type: 'PERSON', sentence: 'John Smith Jr. arrived.', narrow: [0, 10], wide: [0, 14], dependsWithExtension: false, dependsWithoutExtension: true },
    { rule: '6a a person\'s possessive', type: 'PERSON', sentence: 'John Smith\'s car was red.', narrow: [0, 10], wide: [0, 12], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '6 apostrophes: the possessive of a company, not trimmed', type: 'ORGANIZATION', sentence: 'Acme\'s results were good.', narrow: [0, 4], wide: [0, 6], dependsWithExtension: true, dependsWithoutExtension: true },
    { rule: '7 ampersand: a stray one at the border', type: 'ORGANIZATION', sentence: 'Acme & partners signed.', narrow: [0, 4], wide: [0, 6], dependsWithExtension: true, dependsWithoutExtension: true },
    { rule: '7b punctuation at the edges: a comma at the tail', type: 'ORGANIZATION', sentence: 'Acme Limited, Beta LLC and others signed.', narrow: [0, 12], wide: [0, 13], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '7b punctuation at the edges: a closing parenthesis', type: 'ORGANIZATION', sentence: 'The seller (Acme L.L.C.) signed.', narrow: [12, 23], wide: [12, 24], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '7b punctuation at the edges: an opening quote before a title', type: 'PERSON', sentence: 'He signed as “Dr. Alice Walker” then.', narrow: [14, 30], wide: [13, 30], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '8 legal forms (ORGANIZATION): the form', type: 'ORGANIZATION', sentence: 'Acme Inc. signed.', narrow: [0, 4], wide: [0, 9], dependsWithExtension: false, dependsWithoutExtension: true },
    { rule: '8 legal forms (ORGANIZATION): the second of two forms', type: 'ORGANIZATION', sentence: 'Acme Co. Limited signed.', narrow: [0, 8], wide: [0, 16], dependsWithExtension: false, dependsWithoutExtension: true },
    { rule: '9 other punctuation: the full stop of the sentence', type: 'PERSON', sentence: 'I saw John Smith.', narrow: [6, 16], wide: [6, 17], dependsWithExtension: false, dependsWithoutExtension: false },
    { rule: '10 diacritics: a combining mark at the border', type: 'PERSON', sentence: 'Jose\u{301} paid.', narrow: [0, 4], wide: [0, 5], dependsWithExtension: false, dependsWithoutExtension: false },
];

/** The 17 forms of six names, typed as the NER would type them. */
export const PROOF3_FORMS: readonly (readonly [string, NameType])[] = [
    ['Alice Walker', 'PERSON'],
    ['ALICE WALKER', 'PERSON'],
    ['alice walker', 'PERSON'],
    ['Alice  Walker', 'PERSON'],
    [' Alice Walker ', 'PERSON'],
    ['Walker, Alice', 'PERSON'],
    ['Alice Walker Ltd', 'ORGANIZATION'],
    ['Acme Corp', 'ORGANIZATION'],
    ['Acme Corp.', 'ORGANIZATION'],
    ['ACME CORP', 'ORGANIZATION'],
    ['Acme Corporation', 'ORGANIZATION'],
    ['Acme Inc', 'ORGANIZATION'],
    ['Acme L.L.C.', 'ORGANIZATION'],
    ['Acme LLC', 'ORGANIZATION'],
    ['Zoe Muller', 'PERSON'],
    ['Zoë Müller', 'PERSON'],
    ['Zoe\u{308} Mu\u{308}ller', 'PERSON'],
];
