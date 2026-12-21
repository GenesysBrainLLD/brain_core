// The model's tokens, what its work on a text grows with, counted by the masker before any rule or the model reads the text, with no
// request to the runtime: its encoder reads each token of a window with every other, and neither a text's length nor its words bound
// them -- a run of one letter is one word, 20,000 units of U+FB2D are 60,001 tokens --, so what one text it reads holds (MAX_MODEL_TOKENS) and
// the windows' width (ner/windows.ts) are counted in tokens. A text is read as the model's library reads it (gliner2 2.1.0, the pinned
// tokenizer.json): none where it is spaces alone, else ended with a period where it ends with none, "!" or "?", split in its words
// (libraryWords, each read once, in time linear in the text), each lowercased and tokenized alone. A word ASCII once lowercased is
// counted over the vocabulary's ASCII pieces (ner/pieces.txt) by the library's own search, its count the model's; any other 1 and the
// code points of its lowercase decomposed (decomposedPoints), never fewer: each character NFC leaves is at most one piece, and Python's
// lowercase decomposes no code point longer than Node's. tokens.test.ts holds the counts against the real tokenizer and the words
// against the library.

import { readFileSync } from 'node:fs';
import { isWordChar } from './wordCharacters.ts';
import { escapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import { readDigits } from '../detectors/separators.ts';

/**
 * The most tokens of the model one text it reads holds, counted as the model reads it (modelTokens): a window holds fewer (ner/windows.ts).
 * A question and a derived write past it are refused, content_too_long, before a rule or the model reads a word; a completion's answer past
 * it is unusable for its length, facts it offers past it go without their masked text (calls/completion.ts). A page is bounded by its units.
 */
export const MAX_MODEL_TOKENS = 8_192;

/** The pieces an ASCII word is read in, as ner/pieces.txt writes them: each a score and a piece, the word start written U+2581. */
const PIECES_TEXT = readFileSync(new URL('./pieces.txt', import.meta.url), 'utf8');

/** The vocabulary's lowest score, which the file's header writes: an unknown character scores it less 10, the library's penalty. */
const LOWEST = Number((PIECES_TEXT.match(/^\/\/ The vocabulary's lowest score: (-?[0-9.e-]+)\./m) ?? [])[1]);
const UNKNOWN_SCORE = LOWEST - 10;

/**
 * The word start, U+2581 in a piece, and its code in the trie: 128, past every ASCII code, so that no character of a word walks its
 * edges, a NUL among them, which the tokenizer reads as an unknown character and the library keeps inside a URL's word.
 */
const START = 0x2581;
const START_CODE = 128;
/** The trie's base: the ASCII codes and the word start's. */
const BASE = 129;

/**
 * The pieces as a trie of their characters, each node a number, an edge `node * BASE + code` of the map, a node's score where a piece
 * ends at it (NaN where none does). A character of a piece is ASCII or the word start: a code under BASE.
 */
const EDGES = new Map<number, number>();
const SCORES: number[] = [Number.NaN];
let pieceCount = 0;
for (const line of PIECES_TEXT.split('\n')) {
    if (line === '' || line.startsWith('//')) continue;
    const tab = line.indexOf('\t');
    const score = Number(line.slice(0, tab));
    const piece = line.slice(tab + 1);
    let node = 0;
    for (let i = 0; i < piece.length; i++) {
        const c = piece.charCodeAt(i);
        const code = c === START ? START_CODE : c;
        if (c !== START && c >= 128) throw new Error(`ner/pieces.txt: a piece holds a character past ASCII: ${JSON.stringify(piece)}`);
        const key = node * BASE + code;
        let next = EDGES.get(key);
        if (next === undefined) {
            next = SCORES.length;
            SCORES.push(Number.NaN);
            EDGES.set(key, next);
        }
        node = next;
    }
    SCORES[node] = score;
    pieceCount++;
}
if (!Number.isFinite(UNKNOWN_SCORE) || pieceCount === 0) throw new Error('ner/pieces.txt: no pieces, or no lowest score in its header');

/** How many pieces the count read, and the unknown character's score: the suite holds them to the file. */
export const PIECES = Object.freeze({ pieces: pieceCount, unknownScore: UNKNOWN_SCORE } as const);

/**
 * The tokens of each prefix of a word that is ASCII once lowercased, the word start before it, by the library's search over the pieces:
 * the most likely path, each position's the first that scores the most, consecutive unknown characters one piece. A position's best path
 * is its own, the same for the word cut there, so one pass gives counts[m], the first m characters read as a window cut there reads them.
 */
function asciiPrefixCounts(word: string): Int32Array {
    const length = word.length + 1;
    const code = (i: number) => (i === 0 ? START_CODE : word.charCodeAt(i - 1));
    const best = new Float64Array(length + 1);
    const from = new Int32Array(length + 1).fill(-1);
    const unknown = new Uint8Array(length + 1);
    from[0] = 0;
    for (let s = 0; s < length; s++) {
        const base = best[s]!;
        let node = 0;
        let single = false;
        for (let e = s; e < length; e++) {
            const next = EDGES.get(node * BASE + code(e));
            if (next === undefined) break;
            node = next;
            const score = SCORES[node]!;
            if (Number.isNaN(score)) continue;
            const end = e + 1;
            const candidate = base + score;
            if (from[end]! < 0 || candidate > best[end]!) {
                best[end] = candidate;
                from[end] = s;
                unknown[end] = 0;
            }
            if (end === s + 1) single = true;
        }
        if (!single) {
            const end = s + 1;
            const candidate = base + UNKNOWN_SCORE;
            if (from[end]! < 0 || candidate > best[end]!) {
                best[end] = candidate;
                from[end] = s;
                unknown[end] = 1;
            }
        }
    }
    // Each position's tokens on its best path, read forward: one more than its piece's start, an unknown piece after an unknown one none.
    const onPath = new Int32Array(length + 1);
    for (let end = 1; end <= length; end++) {
        const s = from[end]!;
        onPath[end] = onPath[s]! + (unknown[end] === 1 && unknown[s] === 1 ? 0 : 1);
    }
    return onPath.subarray(1);
}

/** The tokens of a word that is ASCII once lowercased, the word start before it: its whole prefix (asciiPrefixCounts). */
function asciiWordTokens(word: string): number {
    return asciiPrefixCounts(word)[word.length]!;
}

const ASCII = /^[\x00-\x7f]*$/;

/** The code points of a string: a surrogate pair is one, a lone surrogate one. */
function codePoints(s: string): number {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
            const d = s.charCodeAt(i + 1);
            if (d >= 0xdc00 && d <= 0xdfff) i++;
        }
        n++;
    }
    return n;
}

/**
 * The code points of a text's canonical decomposition, a Hangul syllable counted one: NFC gives a syllable back whole whatever stands about
 * it -- its jamo are starters, its leading one never the second of a composition, a trailing one only joining it --, where its
 * decomposition is two or three, so that Korean prose counts about a token a unit, as Chinese and Japanese do.
 */
const HANGUL_SYLLABLES = /[\uAC00-\uD7A3]/gu;
function decomposedPoints(s: string): number {
    return codePoints(s.replace(HANGUL_SYLLABLES, 'x').normalize('NFD'));
}

/**
 * The tokens of each prefix of a stretch the library reads as one word, the word start before it, counts[i] for its first i units: exact
 * while the prefix is ASCII once lowercased (asciiPrefixCounts), past its first other unit 1 and the prefix's lowercase decomposed, never
 * fewer, as wordTokens bounds a word. One pass over the stretch alone: a window cut inside a long word reads no unit past its own.
 */
export function prefixTokens(text: string, from: number, to: number): Int32Array {
    const length = to - from;
    let ascii = 0;
    let lowered = '';
    while (ascii < length) {
        const lower = text[from + ascii]!.toLowerCase();
        if (lower.length !== 1 || lower.charCodeAt(0) > 0x7f) break;
        lowered += lower;
        ascii++;
    }
    const counts = new Int32Array(length + 1);
    counts.set(asciiPrefixCounts(lowered).subarray(0, ascii + 1));
    if (ascii === length) return counts;
    // Past it the bound, read on: the word start and each code point's lowercase decomposed; a unit inside a pair counted with its pair.
    let bound = 1 + ascii;
    for (let i = ascii; i < length;) {
        const point = String.fromCodePoint(text.codePointAt(from + i)!);
        const units = point.length > 1 && i + 1 < length ? 2 : 1;
        bound += decomposedPoints(point.toLowerCase());
        for (let k = 1; k <= units; k++) counts[i + k] = bound;
        i += units;
    }
    return counts;
}

/** A word's tokens counted, by the word as written: the same word is read again in every text. */
const WORD_TOKENS = new Map<string, number>();
const MOST_REMEMBERED = 1 << 16;

/** The tokens of one word as the library splits it: exact where it is ASCII once lowercased, never fewer where it is not. */
export function wordTokens(word: string): number {
    const known = WORD_TOKENS.get(word);
    if (known !== undefined) return known;
    const lower = word.toLowerCase();
    const tokens = ASCII.test(lower) ? asciiWordTokens(lower) : 1 + decomposedPoints(lower);
    if (WORD_TOKENS.size >= MOST_REMEMBERED) WORD_TOKENS.clear();
    WORD_TOKENS.set(word, tokens);
    return tokens;
}

// The library's characters, Python 3.11's (Unicode 14.0), where Node 24 reads Unicode 17.0: a word character is its own
// (ner/wordCharacters.ts); a space is one of Python's (PY_SPACE: U+001C to U+001F and U+0085 among them, U+FEFF not). Counted over every
// code point against the library in tokens.test.ts.
/** The library's spaces, Python's: what its pattern's \S does not match. */
const PY_SPACE = '\\u{0009}-\\u{000D}\\u{001C}-\\u{0020}\\u{0085}\\u{00A0}\\u{1680}\\u{2000}-\\u{200A}\\u{2028}-\\u{2029}\\u{202F}\\u{205F}\\u{3000}';
const SPACE_CHAR = new RegExp(`[${PY_SPACE}]`, 'v');
/** The library's URL: http://, https:// or www. -- the s also the long s, the pattern being case-insensitive --, and what follows up to a space. */
const URL_AT = new RegExp(`(?:[hH][tT][tT][pP][sS\\u{017F}]?://|[wW][wW][wW]\\.)[^${PY_SPACE}]+`, 'vy');
// The e-mail address's and the handle's classes, case-insensitive as Python reads them: a to z with their capitals, and the four
// characters Python's case folding takes for one of them (U+0130, U+0131, U+017F, U+212A), measured over every code point.
const LOCAL = /[a-zA-Z0-9._%+\-\u0130\u0131\u017F\u212A]/;
const DOMAIN = /[a-zA-Z0-9.\-\u0130\u0131\u017F\u212A]/;
const LETTER = /[a-zA-Z\u0130\u0131\u017F\u212A]/;
const HANDLE = /[a-zA-Z0-9_\u0130\u0131\u017F\u212A]/;

/** A code point of the text, read at `at`: its value and its length in units, a lone surrogate one unit. */
function pointAt(text: string, at: number): { readonly point: string; readonly units: number } {
    const c = text.charCodeAt(at);
    if (c >= 0xd800 && c <= 0xdbff && at + 1 < text.length) {
        const d = text.charCodeAt(at + 1);
        if (d >= 0xdc00 && d <= 0xdfff) return { point: text.slice(at, at + 2), units: 2 };
    }
    return { point: text[at]!, units: 1 };
}

/**
 * Whether the library reads every piece of a word of `text`, [start, end), as one word, each of its code points a word character: a window
 * that cuts it holds a run read whole (prefixTokens). A URL, an address, a handle or a hyphen's join splits where a window cuts it, its
 * pieces counted by the words they split in, read alone (pieceTokens).
 */
export function readsWhole(text: string, start: number, end: number): boolean {
    for (let p = start; p < end;) {
        const { point, units } = pointAt(text, p);
        if (!isWordChar(point)) return false;
        p += units;
    }
    return true;
}

/** The end of a run of `cls`'s characters from `at` (BMP classes), one pass from the right: run[at] is where it stops. */
function runEnds(text: string, cls: RegExp): Int32Array {
    const ends = new Int32Array(text.length + 1);
    ends[text.length] = text.length;
    for (let i = text.length - 1; i >= 0; i--) ends[i] = cls.test(text[i]!) ? ends[i + 1]! : i;
    return ends;
}

/**
 * The words the library splits a text in, as [start, end) in UTF-16 units, in order, its pattern's alternatives tried at each place in
 * its order: the URL, the e-mail address, the handle, the run of word characters, any other character but a space. An address's parts
 * are read once each: its local part's run, the domain after each @ (its run's rightmost dot two letters or more follow, as matched).
 */
export function libraryWords(text: string): Array<readonly [number, number]> {
    const words: Array<readonly [number, number]> = [];
    let local: Int32Array | null = null;
    let domain: Int32Array | null = null;
    let letters: Int32Array | null = null;
    const addressEnd = new Map<number, number>();
    /** The end of the address's domain after the @ at `at`, or -1: read once for every local part before it. */
    const domainAfter = (at: number): number => {
        const known = addressEnd.get(at);
        if (known !== undefined) return known;
        domain ??= runEnds(text, DOMAIN);
        letters ??= runEnds(text, LETTER);
        const q = at + 1;
        const r = domain[q]!;
        let end = -1;
        for (let k = r - 1; k > q; k--) {
            if (text[k] === '.' && letters[k + 1]! - (k + 1) >= 2) {
                end = letters[k + 1]!;
                break;
            }
        }
        addressEnd.set(at, end);
        return end;
    };
    let p = 0;
    while (p < text.length) {
        const { point, units } = pointAt(text, p);
        if (SPACE_CHAR.test(point)) {
            p += units;
            continue;
        }
        let end = -1;
        const first = text[p]!;
        if (first === 'h' || first === 'H' || first === 'w' || first === 'W') {
            URL_AT.lastIndex = p;
            const m = URL_AT.exec(text);
            if (m !== null) end = p + m[0].length;
        }
        if (end < 0 && LOCAL.test(first)) {
            local ??= runEnds(text, LOCAL);
            const at = local[p]!;
            if (text[at] === '@') end = domainAfter(at);
        }
        if (end < 0 && first === '@' && p + 1 < text.length && HANDLE.test(text[p + 1]!)) {
            let e = p + 1;
            while (e < text.length && HANDLE.test(text[e]!)) e++;
            end = e;
        }
        if (end < 0 && isWordChar(point)) {
            let e = p;
            for (;;) {
                while (e < text.length) {
                    const next = pointAt(text, e);
                    if (!isWordChar(next.point)) break;
                    e += next.units;
                }
                if ((text[e] === '-' || text[e] === '_') && e + 1 < text.length && isWordChar(pointAt(text, e + 1).point)) {
                    e += 1;
                    continue;
                }
                break;
            }
            end = e;
        }
        if (end < 0) end = p + units;
        words.push([p, end]);
        p = end;
    }
    return words;
}

/**
 * The tokens of a stretch of a text read alone, as the library reads a window that starts or ends inside a word it splits -- a URL, an
 * address, a handle --: the stretch's own words, each counted as wordTokens counts it, exact where it is ASCII once lowercased, never
 * fewer where it is not.
 */
export function pieceTokens(text: string, from: number, to: number): number {
    const piece = text.slice(from, to);
    let tokens = 0;
    for (const [start, end] of libraryWords(piece)) tokens += wordTokens(piece.slice(start, end));
    return tokens;
}

/** Whether the library ends a text with a period of its own: one that ends with none, nor with "!" or "?". */
const ENDS_A_SENTENCE = /[.!?]$/;

/** Whether the runtime reads a text at all: one that is all Python spaces it answers with no span, the model not asked. */
const ALL_SPACES = new RegExp(`^[${PY_SPACE}]*$`, 'v');
export function isRead(text: string): boolean {
    return !ALL_SPACES.test(text);
}

/**
 * The model's tokens of a text as the runtime receives it -- a window, in the model's digits' view (ner/windows.ts, modelView) --: none
 * for a text of spaces alone, else the tokens of its words, its period with them where the library writes one. Exact where every word
 * is ASCII once lowercased, never fewer otherwise.
 */
export function modelTokens(text: string): number {
    if (!isRead(text)) return 0;
    const read = ENDS_A_SENTENCE.test(text) ? text : `${text}.`;
    let tokens = 0;
    for (const [start, end] of libraryWords(read)) tokens += wordTokens(read.slice(start, end));
    return tokens;
}

/** The most tokens the period the library may end a window with adds: a word of its own, the word start and the mark. */
export const PERIOD_TOKENS = 2;

/**
 * The model's tokens of a payload's content as mask() hands it to the model: escaped (a literal U+27E6 is two, a bracket of a tag form
 * its escape, so the escaped text may hold more tokens than the clear one), in the digits' view the windows read (ner/windows.ts,
 * modelView). The admission's measure: what the model's work on the whole text grows with.
 */
export function contentTokens(clear: string): number {
    return modelTokens(readDigits(escapeLiterals(clear)));
}
