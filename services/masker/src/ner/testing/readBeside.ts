// A model that reads a word by what stands beside it, as the real one does and the double by its list of names does not (nerDouble.ts): a
// key's word read as a name in one record and as nothing in the next. For the suites of a record's key alone.

import type { Reading } from '../../categories.ts';
import type { NerPort } from '../port.ts';
import { nerDouble } from './nerDouble.ts';

/** A reading the model makes of a surface in the texts for which `where` holds, in every one with none. */
export type ReadBeside = { readonly surface: string; readonly as: Reading; readonly where?: (text: string) => boolean; readonly score?: number };

/** The model of `reads`, and the texts it was sent. */
export function modelBeside(reads: readonly ReadBeside[]): NerPort & { readonly texts: string[] } {
    const texts: string[] = [];
    const whole = nerDouble();
    return {
        ...whole,
        texts,
        async detect(asked, abort) {
            texts.push(...asked);
            return Promise.all(asked.map(async (text) => (await nerDouble({
                names: reads.filter((r) => r.where?.(text) ?? true).map(({ surface, as, score }) => ({ surface, category: as, ...(score === undefined ? {} : { score }) })),
            }).detect([text], abort))[0]!));
        },
    };
}

/** Where a text is one of these whole, as a value is read alone after its field's name. */
export const alone = (...lines: readonly string[]) => (text: string): boolean => lines.includes(text);
/** Where a text holds `word`. */
export const beside = (word: string) => (text: string): boolean => text.includes(word);
