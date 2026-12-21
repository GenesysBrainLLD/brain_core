// The characters the person model's library reads as a word's own, Python 3.11's (Unicode 14.0) where Node 24 reads Unicode 17.0: a
// letter, a number, a combining mark, an underscore or a joiner, U+200C or U+200D, less what Unicode assigned after 14.0 (AFTER_14),
// which the library reads as no word character. The model's tokens are counted by its words (ner/tokens.ts), and the persons' veto tells
// by them a sign no reader sees that joins a word's letters from one that ends a word (tags/vetoes.ts). Counted over every code point
// against the library in ner/tokens.test.ts.

/** The code points Unicode assigned as letters, numbers or marks after 14.0, the dense ranges' among them. */
const AFTER_14 = '\\u{088F}\\u{0897}\\u{0C5C}\\u{0CDC}\\u{0CF3}\\u{0ECE}\\u{1ACF}-\\u{1ADD}\\u{1AE0}-\\u{1AEB}\\u{1C89}-\\u{1C8A}\\u{A7CB}-\\u{A7CF}\\u{A7D2}\\u{A7D4}\\u{A7DA}-\\u{A7DC}\\u{A7F1}\\u{105C0}-\\u{105F3}\\u{10940}-\\u{10959}\\u{10D40}-\\u{10D65}\\u{10D69}-\\u{10D6D}\\u{10D6F}-\\u{10D85}\\u{10EC2}-\\u{10EC7}\\u{10EFA}-\\u{10EFF}\\u{1123F}-\\u{11241}\\u{11380}-\\u{11389}\\u{1138B}\\u{1138E}\\u{11390}-\\u{113B5}\\u{113B7}-\\u{113C0}\\u{113C2}\\u{113C5}\\u{113C7}-\\u{113CA}\\u{113CC}-\\u{113D3}\\u{113E1}-\\u{113E2}\\u{116D0}-\\u{116E3}\\u{11B60}-\\u{11B67}\\u{11BC0}-\\u{11BE0}\\u{11BF0}-\\u{11BF9}\\u{11DB0}-\\u{11DDB}\\u{11DE0}-\\u{11DE9}\\u{11F00}-\\u{11F10}\\u{11F12}-\\u{11F3A}\\u{11F3E}-\\u{11F42}\\u{11F50}-\\u{11F5A}\\u{1342F}\\u{13440}-\\u{13455}\\u{13460}-\\u{143FA}\\u{16100}-\\u{16139}\\u{16D40}-\\u{16D6C}\\u{16D70}-\\u{16D79}\\u{16EA0}-\\u{16EB8}\\u{16EBB}-\\u{16ED3}\\u{16FF2}-\\u{16FF6}\\u{187F8}-\\u{187FF}\\u{18CFF}\\u{18D09}-\\u{18D1E}\\u{18D80}-\\u{18DF2}\\u{1B132}\\u{1B155}\\u{1CCF0}-\\u{1CCF9}\\u{1D2C0}-\\u{1D2D3}\\u{1DF25}-\\u{1DF2A}\\u{1E030}-\\u{1E06D}\\u{1E08F}\\u{1E4D0}-\\u{1E4F9}\\u{1E5D0}-\\u{1E5FA}\\u{1E6C0}-\\u{1E6DE}\\u{1E6E0}-\\u{1E6F5}\\u{1E6FE}-\\u{1E6FF}\\u{2B739}-\\u{2B73F}\\u{2CEA2}-\\u{2CEAD}\\u{2EBF0}-\\u{2EE5D}\\u{31350}-\\u{33479}';
const WORD_CHAR = new RegExp(`[[\\p{L}\\p{N}\\p{M}_\\u200C\\u200D]--[${AFTER_14}]]`, 'v');

/** Whether the library reads a code point as one of a word's characters: read through a function, which no caller can change. */
export const isWordChar = (point: string): boolean => WORD_CHAR.test(point);
