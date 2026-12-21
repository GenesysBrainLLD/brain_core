// The pages the final proof sends of a document: each page of its corpus as the client takes it, one past the client's bound cut at its
// last line's end before the bound, so that no page is refused whole and none is cut inside a line; a line past the bound cut at the bound,
// never between the two halves of a surrogate pair.

import { MAX_CONTENT_UNITS } from '../../packages/masker-wire/src/index.ts';

/** The longest page a client sends (packages/masker-wire, MAX_CONTENT_UNITS): a longer one is cut at a line's end. */
const PAGE_UNITS = MAX_CONTENT_UNITS;

/** A page cut at its last line's end before the client's bound, and the rest likewise: none cut where none is longer. */
export function pagesOf(texts: readonly string[]): string[] {
    const out: string[] = [];
    for (let text of texts) {
        while (text.length > PAGE_UNITS) {
            const cut = text.lastIndexOf('\n', PAGE_UNITS);
            const pair = (text.charCodeAt(PAGE_UNITS - 1) & 0xfc00) === 0xd800 && (text.charCodeAt(PAGE_UNITS) & 0xfc00) === 0xdc00;
            const at = cut > 0 ? cut : pair ? PAGE_UNITS - 1 : PAGE_UNITS;
            out.push(text.slice(0, at));
            text = text.slice(at).replace(/^\n/u, '');
        }
        out.push(text);
    }
    return out;
}
