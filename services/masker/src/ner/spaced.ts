// A text as the model reads its words: the model's word splitter reads a run of letters as one word, so a clause of a script written with
// no space between its words -- Han, kana, Thai -- is one word a clause long, and a name inside it none of the model's spans; measured with
// the pinned weights, "東京沿岸技術研究機構" and "李明" inside a clause read as nothing, read whole with the words spaced. The words are
// Unicode's (UAX #29, the runtime's ICU), and a name glued to such a script is a word of its own. spaced.test.ts holds each rule.

import type { WindowPlan } from './model.ts';
import type { NerPort, NerSpan } from './port.ts';
import { detectWindowed, pastTheTokens } from './windows.ts';

const WORDS = new Intl.Segmenter('und', { granularity: 'word' });

/**
 * A text with a space between two words Unicode reads where it writes none and both hold a letter, and inside a word where a letter of a
 * script with case meets one of a script with none, the marks between them the first's; null where no word needs one. `at` maps each of
 * the view's positions to the text's, a space put in to the position after it.
 */
export function wordsSpaced(text: string): { readonly text: string; readonly at: Int32Array } | null {
    let view = '';
    const at: number[] = [];
    let letterBefore = false;
    let spaced = false;
    const space = (index: number) => {
        view += ' ';
        at.push(index);
        spaced = true;
    };
    for (const { segment, index, isWordLike } of WORDS.segment(text)) {
        const letter = isWordLike === true && /\p{L}/u.test(segment);
        if (letter && letterBefore) space(index);
        let cased: boolean | null = null;
        for (let i = 0; i < segment.length;) {
            const point = String.fromCodePoint(segment.codePointAt(i)!);
            if (/\p{L}/u.test(point)) {
                const hasCase = /[\p{Lu}\p{Ll}\p{Lt}]/u.test(point);
                if (cased !== null && hasCase !== cased) space(index + i);
                cased = hasCase;
            } else if (!/\p{M}/u.test(point)) cased = null;
            view += point;
            for (let k = 0; k < point.length; k++) at.push(index + i + k);
            i += point.length;
        }
        letterBefore = letter;
    }
    if (!spaced) return null;
    at.push(text.length);
    return { text: view, at: Int32Array.from(at) };
}

/**
 * The model's readings of a text in its windows (windows.ts), its words spaced where it needs them, each reading on the text's own offsets;
 * whether it is past the model's tokens read on the text as admitted, never on its spaced view, which holds others.
 */
export async function detectSpaced(port: NerPort, text: string, plan: WindowPlan, signal: AbortSignal): Promise<NerSpan[]> {
    const spaced = wordsSpaced(text);
    if (spaced === null) return detectWindowed(port, text, plan, signal);
    // A reading starts and ends on a word, never on a space put between two.
    return (await detectWindowed(port, spaced.text, plan, signal, pastTheTokens(text))).map((s) => ({ ...s, start: spaced.at[s.start]!, end: spaced.at[s.end - 1]! + 1 }));
}
