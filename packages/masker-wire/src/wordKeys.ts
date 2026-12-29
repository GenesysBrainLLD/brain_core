// The keys of a person's name's words on the wire (docs/architecture/formats/tags.md, "mw1_"): what a write proposes with an identity, the
// core keeps and hands back with the names it hands a question, those of the Spaces its asker reads, and a chat's turn, the project's
// newest; their masking reads a word as the name it is a word of.

/** The key of a word of a person's name, as data the schema writes its CHECK from: its prefix, then its digest's lowercase hex digits. */
export const WORD_KEY_FORM = Object.freeze({ prefix: 'mw1_', hexDigits: 64 } as const);
const WORD_KEY = new RegExp(`^${WORD_KEY_FORM.prefix}[0-9a-f]{${WORD_KEY_FORM.hexDigits}}$`);

/** The most word keys a name carries: the model's widest span (the masker's pipeline/alone.ts, SPAN_WORDS), a name it reads whole; words past them read by no question. */
export const WORD_KEYS_MOST = 8;

/** A name's word keys as the wire carries them: WORD_KEYS_MOST, each of WORD_KEY's grammar and each once, how many words it writes told by none. */
export const isWordKeys = (value: unknown): value is readonly string[] => Array.isArray(value) && value.length === WORD_KEYS_MOST
    && value.every((k) => typeof k === 'string' && WORD_KEY.test(k)) && new Set(value).size === value.length;
