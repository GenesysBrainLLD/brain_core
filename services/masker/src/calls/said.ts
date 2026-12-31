// Whether a fact a chat's turn remembers is its speaker's: the model names, beside each fact, the words of
// hers it rests on, and the masker, which reads them in clear, keeps the fact only where each of those runs stands, word by word, in a turn
// of hers -- or, adopted by words of the turn she says now, in a fact the reply she answers offered her -- and every word of the fact is one
// of theirs. A word is what the runtime's Unicode segmentation reads as one, in NFC and lower case; a value is one word whole, its digits
// with every sign written against them or set apart by spaces alone and its groups of three digits; a tag the request holds in clear is read
// as its form or its value, any other as itself. No word is listed: a fact that adds one or changes a value is not hers.

import { oneWriting, parseTags } from '../../../../packages/gbtag/src/index.ts';
import type { HeldClear } from './facts.ts';

/** What the turn's speaker said, as its model was shown it: the turn she says now, her earlier turns it read, the facts the reply she answers offered her. */
export type Spoken = { readonly current: string; readonly turns: readonly string[]; readonly offers: readonly string[] };

const WORDS = new Intl.Segmenter('und', { granularity: 'word' });
/** What parts the words written against each other: a space, a quotation mark or a bracket; a sentence's punctuation but between digits. */
const APART = /^[\s\p{Quotation_Mark}\p{Ps}\p{Pe}]+$/u;
const ENDS = /^\p{Terminal_Punctuation}+$/u;
const DIGIT = /\p{N}/u;
/** A group of three digits, a decimal part after it or none: what a value written in groups puts after a space. */
const GROUP = /^\p{Nd}{3}(?:[.,]\p{Nd}+)?$/u;

/** A request's names and values as words read them: each identity's longest form, each Tier 3 tag's value. */
export type HeldWords = { readonly forms: ReadonlyMap<string, string>; readonly values: ReadonlyMap<string, string> };

export function heldWords(held: HeldClear): HeldWords {
    const forms = new Map<string, string>();
    for (const f of held.forms) if (f.form.length > (forms.get(f.id)?.length ?? -1)) forms.set(f.id, f.form);
    return { forms, values: new Map(held.values.map((v) => [v.tag, v.value])) };
}

/** A text's words: each held tag's form or value segmented as the text around it, any other tag one word as written. */
export function wordsOf(text: string, held: HeldWords): string[] {
    const words: string[] = [];
    // Each run of segments written against each other, a value where it holds a digit: a sign alone or a group of three digits beside a
    // value, parted from it by spaces alone, is one word with it; else the words the runtime reads in a run.
    const segmented = (part: string) => {
        const pieces: Array<{ kind: 'value' | 'sign' | 'words'; text: string; readonly words: readonly string[] }> = [];
        let run: Intl.SegmentData[] = [];
        let gap: 'none' | 'space' | 'hard' = 'hard';
        const close = () => {
            if (run.length === 0) return;
            const kind = run.some((s) => DIGIT.test(s.segment)) ? 'value' : run.some((s) => s.isWordLike === true) ? 'words' : 'sign';
            const piece = { kind, text: run.map((s) => s.segment).join(''), words: run.filter((s) => s.isWordLike === true).map((s) => s.segment) } as const;
            const prev = pieces.at(-1);
            const joins = prev !== undefined && gap === 'space' && (prev.kind === 'value' && piece.kind === 'sign' || prev.kind === 'sign' && piece.kind === 'value'
                || prev.kind === 'value' && piece.kind === 'value' && GROUP.test(piece.text));
            if (joins) Object.assign(prev, { kind: 'value', text: prev.text + piece.text });
            else pieces.push({ ...piece });
            run = [];
            gap = 'none';
        };
        const parted = (by: 'space' | 'hard') => {
            close();
            gap = gap === 'none' || gap === by ? by : 'hard';
        };
        const segments = [...WORDS.segment(part.normalize('NFC'))];
        const digits = (i: number) => DIGIT.test(segments[i]?.segment ?? '');
        segments.forEach((s, i) => {
            if (/^\s+$/u.test(s.segment)) parted('space');
            else if (APART.test(s.segment) || ENDS.test(s.segment) && !(digits(i - 1) && digits(i + 1))) parted('hard');
            else run.push(s);
        });
        close();
        for (const piece of pieces) {
            if (piece.kind === 'value') words.push(piece.text.toLowerCase());
            else if (piece.kind === 'words') words.push(...piece.words.map((w) => w.toLowerCase()));
        }
    };
    let at = 0;
    for (const tag of parseTags(text)) {
        segmented(text.slice(at, tag.start));
        const written = text.slice(tag.start, tag.end);
        const shown = tag.kind === 'tier12' ? held.forms.get(tag.id) : tag.kind === 'tier3' ? held.values.get(written) : undefined;
        if (shown === undefined) words.push(oneWriting(written));
        else segmented(shown);
        at = tag.end;
    }
    segmented(text.slice(at));
    return words;
}

/** Whether `run` stands in `words`, its words one after another. */
function standsIn(run: readonly string[], words: readonly string[]): boolean {
    for (let start = 0; start + run.length <= words.length; start += 1) {
        let i = 0;
        while (i < run.length && words[start + i] === run[i]) i += 1;
        if (i === run.length) return true;
    }
    return false;
}

/** The speaker's words as a request's facts are held to them, segmented once. */
export type SpokenWords = { readonly current: readonly string[]; readonly turns: ReadonlyArray<readonly string[]>; readonly offers: ReadonlyArray<readonly string[]> };

export function spokenWords(spoken: Spoken, held: HeldWords): SpokenWords {
    return { current: wordsOf(spoken.current, held), turns: spoken.turns.map((t) => wordsOf(t, held)), offers: spoken.offers.map((o) => wordsOf(o, held)) };
}

/**
 * Whether a fact rests on its speaker's words alone: each run it names of a word at least stands in her turn now or an earlier one, or in an
 * offer her turn now adopts -- a run of it named beside --; and each word of the fact, one word at least, is one of those runs'.
 */
export function restsOnSaid(fact: string, said: readonly string[], spoken: SpokenWords, held: HeldWords): boolean {
    const named = new Set<string>();
    let now = false;
    let offered = false;
    for (const item of said) {
        const run = wordsOf(item, held);
        if (run.length === 0) return false;
        if (standsIn(run, spoken.current)) now = true;
        else if (!spoken.turns.some((turn) => standsIn(run, turn))) {
            if (!spoken.offers.some((offer) => standsIn(run, offer))) return false;
            offered = true;
        }
        for (const word of run) named.add(word);
    }
    if (offered && !now) return false;
    const words = wordsOf(fact, held);
    return words.length > 0 && words.every((word) => named.has(word));
}
