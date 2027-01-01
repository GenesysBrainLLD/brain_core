// The tag schema gbtag/1 as both services read it: its strict grammar, the escape of a clear
// text and the decoding of a masked one, the Unicode 17.0 reading the escape's view depends on, and the entries of a
// project's clear vocabulary, which the core counts and hands to each question (vocabulary.ts). The masker mints and escapes
// with it, the core reads tags with it, and neither may reach the other (.dependency-cruiser.cjs, core-reaches-no-masker and
// masker-reaches-no-core): the one copy is here.

export {
    CARD_OPENS, ONE_NAME, REDACTED, TIER12_TYPES, TIER3_TYPES, VALUE_HIDDEN_ANYWHERE, cardTag, oneWriting, parseTags, tagAt, tier12Tag, tier3Tag,
    type ParsedTag, type Span, type Tier12Type, type Tier3Type,
} from './grammar.ts';
export { BRACKET_ESCAPE_PAIRS, ESCAPE, decodeMasked, escapeAt, escapeLiterals, tagFormEnd, unescapeLiterals } from './escape.ts';
export {
    READING_SHA256, UNICODE_VERSION, UnicodeRuntimeRefused, checkRuntime, ignoredUnassigned, pinned, readsAsNoncharacter,
    runtimeReading,
} from './unicode.ts';
export {
    VOCABULARY_ENTRY_LENGTH, VOCABULARY_KEY_ENTRY, VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_MOST_KEYS, VOCABULARY_NAMES_FIRST, VOCABULARY_NAME_LETTERS,
    VOCABULARY_NO_NAME, VOCABULARY_WORD_CLASS, insideAWord, isVocabularyEntry, isVocabularyId, isVocabularyTypes, vocabularyBytes, vocabularyKeysRoom,
} from './vocabulary.ts';
