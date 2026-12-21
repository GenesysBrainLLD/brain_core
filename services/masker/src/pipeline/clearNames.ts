// The names a masking leaves in clear, and the keys each takes: what a write hands back
// beside its masked text, so that the core stores, on every row that holds such a name, the keys an erasure finds it by (tags/erasure.ts); a
// family's write (pipeline/mask.ts) and a derived one (pipeline/derived.ts) ask it the same. Such a name is a reading -- a person, an
// organization, a place -- the profile released, or one a derived write keeps as its source shows it; a name the model never read has no key.
// Every letter and digit of it in clear, it takes its erasure key, the identity's the masker would mint for it, and a piece's key for each word;
// some of it under a tag, the keys of its words wholly in clear alone: the name's key beside that tag would join the two, and the same key on a
// row where the name stands whole would show the core what the tag hides. And, at a person's erasure, her names in clear written [REDACTED],
// each text read in its place in its document, so that a name the core cut in two goes from both sides, a stretch's edges at each unit of a
// word (unitsOf), so that a name inside a word of a script that writes no space between words goes too. A piece's key is a word's, as an
// erasure's handles split her canonical (tags/erasure.ts).

import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { Units, type Work } from '../../../../packages/identity-classes/src/paced.ts';
import { CELL_SEPARATOR, MOST_STRETCH_UNITS, MOST_STRETCH_WORDS, joinedUnspaced, unitsOf, wordsOf, type TextInPlace } from '../../../../packages/masker-wire/src/erasureText.ts';
import { isNameReading, nameTypeOf, type Reading } from '../categories.ts';
import { NAME_HOMOGRAPHS } from '../detectors/words.ts';
import { NAME_TYPES, REDACTED, type NameType, type Span } from '../entities.ts';
import { erasureKey, pieceKey, piecesOfWord } from '../tags/erasure.ts';
import type { TagKeys } from '../tags/keys.ts';
import { canonicalName, softHyphensApart } from '../tags/normalize.ts';

/** A name reading left in clear: where it stands in the text, the type it was read as, and whether it is a name's part, its pieces' keys alone. */
export type ClearReading = { readonly start: number; readonly end: number; readonly type: NameType; readonly piecesOnly?: true };

/** The keys of a text's names in clear, each once, in the order the names first stand; and how many of the names hold a letter or digit in clear. */
export type ClearKeys = { readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[]; readonly names: number };

export const NO_CLEAR_KEYS: ClearKeys = Object.freeze({ erasureKeys: Object.freeze([]), pieceKeys: Object.freeze([]), names: 0 });

/** A caller's count of its loops' steps (pipeline/derived.ts, DerivedWork): where one is given, each element these loops visit adds a step. */
export type ClearWork = { steps: number };

/** A letter or a digit among the characters NFKC writes a code point as: what of a name stands in clear, or under a tag. */
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** The name readings of a decided masking that the profile released: what clearNameKeys reads of a family's write. */
export function releasedNames(readings: ReadonlyArray<{ readonly start: number; readonly end: number; readonly category: Reading; readonly on: boolean }>): ClearReading[] {
    const out: ClearReading[] = [];
    for (const r of readings) if (!r.on && isNameReading(r.category)) out.push({ start: r.start, end: r.end, type: nameTypeOf(r.category) });
    return out;
}

/**
 * The keys of the names left in clear over `text` (a family's escaped write, a derived text's read one): `covered` where tags stand, `valueOf` a
 * stretch's surface; `tagged`, whether a tag of the identity a surface would mint stands there -- then only its words take keys, as an erasure key
 * beside that tag joins the two (mask.ts, besideItsTag: the URLs' own text releases what the windows mask; derived.ts, clearKeysOf: rule 2).
 */
export function clearNameKeys(text: string, names: readonly ClearReading[], covered: ReadonlyArray<{ readonly start: number; readonly end: number }>,
    keys: TagKeys, valueOf: (start: number, end: number) => string, tagged?: (surface: string) => boolean, work?: ClearWork): ClearKeys {
    if (names.length === 0) return NO_CLEAR_KEYS;
    // The text's map of tags, the tags put on it and the names put in order; then each name's code points, its surface once read, its words.
    if (work !== undefined) work.steps += text.length + covered.length + names.length;
    const under = new Uint8Array(text.length + 1);
    for (const s of covered) under.fill(1, Math.max(0, s.start), Math.min(text.length, s.end));
    const erasureKeys: string[] = [];
    const pieceKeys: string[] = [];
    let inClear = 0;
    const seen = new Set<string>();
    const add = (list: string[], key: string) => {
        if (seen.has(key)) return;
        seen.add(key);
        list.push(key);
    };
    for (const name of [...names].sort((a, b) => a.start - b.start || a.end - b.end)) {
        let open = 0;
        let shut = 0;
        if (work !== undefined) work.steps += name.end - name.start;
        for (let i = name.start; i < name.end;) {
            const ch = String.fromCodePoint(text.codePointAt(i) as number);
            // Under a tag where any of its units is, as a word is (below): a stretch that starts or ends inside a pair covers its code point.
            if (LETTER_OR_DIGIT.test(ch.normalize('NFKC'))) {
                if (under[i] === 1 || under[i + ch.length - 1] === 1) shut += 1;
                else open += 1;
            }
            i += ch.length;
        }
        if (open === 0) continue;
        inClear += 1;
        if (shut === 0 && name.piecesOnly !== true) {
            const surface = valueOf(name.start, name.end);
            if (work !== undefined) work.steps += surface.length;
            const canonical = canonicalName(surface, name.type);
            if (canonical !== '' && tagged?.(surface) !== true) add(erasureKeys, erasureKey(keys, canonical));
        }
        for (const w of wordsOf(text.slice(name.start, name.end), work)) {
            const start = name.start + w.start;
            const end = name.start + w.end;
            if (work !== undefined) work.steps += end - start;
            if (under.subarray(start, end).includes(1)) continue;
            const pieces = piecesOfWord(w.word);
            if (work !== undefined) work.steps += w.word.length + pieces.length;
            for (const piece of pieces) add(pieceKeys, pieceKey(keys, piece));
        }
    }
    return { erasureKeys, pieceKeys, names: inClear };
}

/** The stretches of a text outside every strict tag and every [REDACTED]: no name runs across one. */
function partsInClear(text: string): Span[] {
    const covered: Span[] = parseTags(text);
    for (let at = text.indexOf(REDACTED); at >= 0; at = text.indexOf(REDACTED, at + REDACTED.length)) covered.push({ start: at, end: at + REDACTED.length });
    const parts: Span[] = [];
    let from = 0;
    for (const { start, end } of covered.sort((a, b) => a.start - b.start)) {
        if (start > from) parts.push({ start: from, end: start });
        from = Math.max(from, end);
    }
    if (from < text.length) parts.push({ start: from, end: text.length });
    return parts;
}

/** Between two words of another's name that keeps her forms inside it: spaces, a hyphen or an identifier's underscore, or after an initial its point. */
const PLAIN_GAP = /^[\p{Zs}\t_\u002D\u2010\u2011]+$/u;
const INITIAL_GAP = /^\.[\p{Zs}\t\u002D\u2010\u2011]*$/u;
const joinedPlainly = (gap: string, word: string): boolean => PLAIN_GAP.test(gap) || ([...word].length === 1 && /\p{L}/u.test(word) && INITIAL_GAP.test(gap));

/**
 * Whether a stretch read as a form of hers is she in an `unkeyed` text, which no key of hers says holds her: a capital in it, or no letter of two
 * cases, and no single word that is also a word, "May" or "Will", which its case cannot tell apart (detectors/words.ts, NAME_HOMOGRAPHS).
 */
const asAName = (stretch: string): boolean => (stretch !== stretch.toLowerCase() || stretch === stretch.toUpperCase()) && !NAME_HOMOGRAPHS.has(stretch.toLowerCase());

/** Whether what stands between two words is a line's end or a cell's separator, which a rewriting leaves where it stands. */
const parts = (gap: string): boolean => gap.includes('\n') || gap.includes(CELL_SEPARATOR);

/** Where `words` of hers are written in the text between `start` and `end`: those that stand in it, from the first to the last of each line and of each cell. */
function placesIn(whole: string, words: readonly Span[], start: number, end: number): Span[] {
    const places: Span[] = [];
    for (const word of words) {
        const own = { start: Math.max(word.start, start), end: Math.min(word.end, end) };
        if (own.start >= own.end) continue;
        const last = places.at(-1);
        if (last === undefined || parts(whole.slice(last.end, own.start))) places.push(own);
        else places.splice(-1, 1, { start: last.start, end: own.end });
    }
    return places;
}

/**
 * A stretch in clear as a rewrite reads one: its units, whether they are joined plainly, its text, the erasure keys of its canonicals as written
 * and joined (joinedUnspaced), and those of its other reading, a soft hyphen read as a space, which the masking gives such a writing where the
 * registry or the write knows it (pipeline/mask.ts): a stretch that has one is joined plainly nowhere.
 */
type Stretch = { readonly words: readonly Span[]; readonly plain: boolean; readonly text: string; readonly read: readonly string[]; readonly guessed: readonly string[] };

/**
 * Each stretch in clear of `whole` that touches it between `start` and `end`, handed to `each`: read by its units (unitsOf), MOST_STRETCH_WORDS words and
 * MOST_STRETCH_UNITS code points at the most, its work on `units` the code points each canonical of it reads.
 */
function* stretchesOf(whole: string, start: number, end: number, keys: TagKeys, units: Units, each: (stretch: Stretch) => void): Work<void> {
    // The code points before each code unit: a stretch holds MOST_STRETCH_WORDS words and MOST_STRETCH_UNITS code points at the most, its work those each canonical of it reads.
    const points = new Uint32Array(whole.length + 1);
    for (let i = 0; i < whole.length; i++) points[i + 1] = points[i]! + (i > 0 && (whole.codePointAt(i - 1) as number) > 0xffff ? 0 : 1);
    for (const part of partsInClear(whole)) {
        const inClear = unitsOf(whole.slice(part.start, part.end)).map((u) => ({ ...u, start: part.start + u.start, end: part.start + u.end }));
        for (let i = 0; i < inClear.length && inClear[i]!.start < end; i++) {
            let plain = true;
            let words = 0;
            for (let j = i; j < inClear.length && points[inClear[j]!.end]! - points[inClear[i]!.start]! <= MOST_STRETCH_UNITS; j++) {
                if (j === i || !inClear[j]!.joined) words += 1;
                if (j > i) plain = plain && (inClear[j]!.joined || joinedPlainly(whole.slice(inClear[j - 1]!.end, inClear[j]!.start), inClear[j - 1]!.word));
                // Past MOST_STRETCH_WORDS units, whole words alone, as many at the most: a stretch that starts inside a word ends there, and one
                // that would end inside a word goes on to its end.
                if (j - i >= MOST_STRETCH_WORDS) {
                    if (inClear[i]!.joined || words > MOST_STRETCH_WORDS) break;
                    if (inClear[j + 1]?.joined === true) continue;
                }
                if (inClear[j]!.end <= start) continue;
                if (units.spent(NAME_TYPES.length * (points[inClear[j]!.end]! - points[inClear[i]!.start]!))) yield;
                const text = whole.slice(inClear[i]!.start, inClear[j]!.end);
                // Each canonical as written and joined (joinedUnspaced), as her names' keys hold both (tags/erasure.ts, erasureKeysOf); apart, that of
                // a soft hyphen read as a space, an identity's canonical where a masking read one so. A hyphen a line's break follows is read as written,
                // a compound's: only the registry tells it from hyphenation (pipeline/mask.ts), and another may hold that compound as a tag alone.
                const keysOf = (texts: readonly string[]) => [...new Set(texts.flatMap((t) => NAME_TYPES.map((type) => canonicalName(t, type)))
                    .flatMap((canonical) => [canonical, joinedUnspaced(canonical)]))].filter((canonical) => canonical !== '').map((canonical) => erasureKey(keys, canonical));
                const read = keysOf([text]);
                const guessed = keysOf(text.includes('\u00AD') ? [softHyphensApart(text)] : []);
                each({ words: inClear.slice(i, j + 1), plain, text, read, guessed });
            }
        }
    }
}

/**
 * A text with every stretch of her names in clear that touches it, read in its place by its units (unitsOf), written [REDACTED] (placesIn), nothing else changed: each
 * read as one of `hers` under a type, whatever others it overlaps -- a soft hyphen's writing read with a space there, or as written where so it is none of `others` --;
 * but a stretch read as one of `others` and as none of hers, its units joined plainly (joinedPlainly), stays whole, hers over it, her units so joined written outside it alone.
 */
export function* rewriteClearNames(place: TextInPlace, keys: TagKeys, hers: ReadonlySet<string>, others: ReadonlySet<string>, unkeyed: boolean, units: Units = new Units()): Work<{
    readonly text: string; readonly pieceKeys: readonly string[]; readonly redacted: number;
}> {
    const whole = `${place.before}${place.text}${place.after}`;
    const start = place.before.length;
    const end = start + place.text.length;
    const theirs: Span[] = [];
    const found: Array<{ readonly words: readonly Span[]; readonly plain: boolean }> = [];
    yield* stretchesOf(whole, start, end, keys, units, ({ words, plain, text, read, guessed }) => {
        // Read as hers under one type and as another's under another -- "Dr Ama Quill", the person and the practice --, it is hers; a soft
        // hyphen's writing is hers read as a space, as the masking gives it that identity where it is known, or as written where read so it is none
        // of `others`, its identity else.
        const isHers = guessed.some((key) => hers.has(key)) || (read.some((key) => hers.has(key)) && !guessed.some((key) => others.has(key)));
        if (isHers && (!unkeyed || asAName(text))) found.push({ words, plain });
        else if (!isHers && plain && read.some((key) => others.has(key))) theirs.push({ start: words[0]!.start, end: words[words.length - 1]!.end });
    });
    const places: Span[] = [];
    for (const { words, plain } of found) {
        const [from, to] = [words[0]!.start, words[words.length - 1]!.end];
        const over = theirs.filter((o) => o.start < to && from < o.end);
        if (over.every((o) => from <= o.start && o.end <= to)) {
            places.push(...placesIn(whole, words, start, end));
        } else if (plain) {
            let own: Span[] = [];
            for (const word of words) {
                if (over.some((o) => o.start <= word.start && word.end <= o.end)) places.push(...placesIn(whole, own.splice(0), start, end));
                else own.push(word);
            }
            places.push(...placesIn(whole, own, start, end));
        }
    }
    const written: Span[] = [];
    for (const { start: from, end: to } of places.sort((a, b) => a.start - b.start)) {
        const last = written.at(-1);
        if (last === undefined || from >= last.end) written.push({ start: from, end: to });
        else written.splice(-1, 1, { start: last.start, end: Math.max(last.end, to) });
    }
    let out = '';
    let from = start;
    for (const span of written) {
        out += `${whole.slice(from, span.start)}${REDACTED}`;
        from = span.end;
    }
    out += whole.slice(from, end);
    const pieces = new Set(partsInClear(out).flatMap((part) => wordsOf(out.slice(part.start, part.end))).flatMap(({ word }) => piecesOfWord(word)));
    return { text: out, pieceKeys: [...pieces].map((piece) => pieceKey(keys, piece)), redacted: written.length };
}

/**
 * The keys of `among` a stretch in clear that touches the text reads, its units joined plainly, or a soft hyphen's writing in its other reading, each once
 * in the order first read: those of a part of a project's names that her erasure's rewrite of it leaves whole, or leaves such a writing for, where `others`
 * holds them (rewriteClearNames).
 */
export function* othersRead(place: TextInPlace, keys: TagKeys, among: ReadonlySet<string>, units: Units = new Units()): Work<string[]> {
    const read = new Set<string>();
    yield* stretchesOf(`${place.before}${place.text}${place.after}`, place.before.length, place.before.length + place.text.length, keys, units, ({ plain, read: of, guessed }) => {
        if (plain) for (const key of of) if (among.has(key)) read.add(key);
        for (const key of guessed) if (among.has(key)) read.add(key);
    });
    return [...read];
}

/**
 * The erasure keys of the names `text` holds in clear, added to `into`: each stretch read as her erasure's rewrite reads a text no key says holds her,
 * alone (rewriteClearNames, unkeyed), in each of its readings, so that a name whose key is among them is one that rewrite writes [REDACTED] in it.
 */
export function* namesInClear(text: string, keys: TagKeys, units: Units, into: Set<string>): Work<void> {
    yield* stretchesOf(text, 0, text.length, keys, units, ({ text: stretch, read, guessed }) => {
        if (asAName(stretch)) for (const key of [...read, ...guessed]) into.add(key);
    });
}
