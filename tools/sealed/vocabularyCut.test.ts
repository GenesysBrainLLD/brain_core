// The page as the unit of a passage's vocabulary: the masker answers a page's entries, the core cuts its
// passages from the page and stores the page's entries for them, and derived.mask authenticates a passage by them. So every phrase of a
// passage must be a phrase of its page: cutting, trimming lines, normalising line ends and retyping add none, and nor does the cut of a
// source text at a character bound. Pure: the core's cut and the masker's phrases, on invented pages of every shape the cut reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tier12Tag, tier3Tag } from '../../packages/gbtag/src/index.ts';
import { retyped } from '../../services/core/src/ingest/contract.ts';
import { PASSAGE_UNITS, cutPages } from '../../services/core/src/ingest/document/cut.ts';
import { cutAtWord } from '../../services/core/src/ingest/document/derived.ts';
import { phrasesOfMasked } from '../../services/masker/src/tags/vocabulary.ts';

/** A random generator of its own, so that a page that fails is the same page again. */
function random(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

const PERSON = tier12Tag('PERSON', '0a1b2c3d4e5f6071');
const FIRM = tier12Tag('ORGANIZATION', '1b2c3d4e5f607182');
const VALUE = tier3Tag('AMOUNT', '2c3d4e5f60718293', 1);

/** A page of the shapes the cut reads: prose of short and long words, a line of no space past the bound, a run of one script, tags, a table, blank lines, CRLF. */
function pageOf(next: () => number): string {
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    const word = () => pick(['lease', 'Rent', 'paid', 'ÉCOLE', 'naïve', '2024', 'x', 'façade', 'ﬁle', 'İstanbul', 'καλό']);
    const line = () => {
        const kind = next();
        if (kind < 0.1) return `${'w'.repeat(Math.floor(next() * PASSAGE_UNITS * 1.5))}.${'v'.repeat(Math.floor(next() * 50))}`;
        if (kind < 0.15) return '語'.repeat(Math.floor(next() * PASSAGE_UNITS * 1.3));
        if (kind < 0.25) return `${word()} | ${pick([PERSON, VALUE, word()])} | ${word()}`;
        const length = Math.floor(next() * 400);
        return Array.from({ length }, () => (next() < 0.1 ? pick([PERSON, FIRM, VALUE, '[REDACTED]']) : word())).join(pick([' ', '  ', ', ', ' - ']));
    };
    return Array.from({ length: 1 + Math.floor(next() * 12) }, () => (next() < 0.15 ? '' : `  ${line()} `)).join(next() < 0.3 ? '\r\n' : '\n');
}

test('@lesson every phrase of a passage is a phrase of its page: the cut, its trimmed lines, its normalised line ends and the page retyped add none; nor does a source text cut at a character bound where a word ends', () => {
    const next = random(20_261_118);
    let passages = 0;
    for (let n = 0; n < 200; n++) {
        const page = pageOf(next);
        const phrases = phrasesOfMasked(page).phrases;
        // As the first stage reads a page: retyped by the registry's types, then cut.
        const typed = retyped(page, new Map([['0a1b2c3d4e5f6071', 'ORGANIZATION']]));
        for (const passage of cutPages([{ page: 1, text: typed, tier3Ns: '2c3d4e5f60718293' }]).passages) {
            passages += 1;
            for (const phrase of phrasesOfMasked(passage.text).phrases) assert.ok(phrases.has(phrase), `page ${n}: "${phrase}" no phrase of its page`);
            // As the brief's call reads its last passage: cut at a bound where a word ends.
            const bound = Math.floor(next() * passage.text.length);
            for (const phrase of phrasesOfMasked(cutAtWord(passage.text, bound)).phrases) assert.ok(phrases.has(phrase), `page ${n}, cut at ${bound}: "${phrase}"`);
        }
    }
    assert.ok(passages > 400, `the control: ${passages} passages read`);
});
