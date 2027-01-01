// The words a declared type is refused for, as its issue tells them and as who holds the text cuts them (heldWords.ts): in code points, so
// that a letter past the first plane counts one in JavaScript as in Python; a whole name or number where no place is told. What reaches the
// wire is the route's lesson (services/core/src/http/typeRoutes.test.ts), what `gb` prints the CLI's (tools/clients/typedWrites.test.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { READ_AS } from '../../masker-wire/src/typeReadings.ts';
import { heldWords, wordsHeld } from './heldWords.ts';

// @lesson -- red with the words cut in UTF-16 units: after a letter past the first plane the CLI shows its person other words than were read.
test('@lesson an issue tells its words by their code points, and the words are cut from the text by what it says; of a name or a number whole, the value; of another issue, or a text it does not fit, nothing', () => {
    const text = '\u{1F9FE}\u{1D400} e\u0301: the help\u{20BB7} desk';
    const [from, to] = [11, 21];
    assert.equal(Array.from(text).slice(from, to).join(''), 'help\u{20BB7} desk');
    for (const as of [...READ_AS, 'KEY'] as const) {
        const message = heldWords(as, { from, to });
        assert.match(message, /^from code point 11 up to 21, counted from 0: read as (?:a|an) [a-z' ]+$/u, as);
        assert.equal(wordsHeld(message, text), 'help\u{20BB7} desk', as);
        assert.deepEqual([wordsHeld(heldWords(as), 'odalys_venn'), wordsHeld(heldWords(as), 4111111111111111)], ['odalys_venn', '4111111111111111'], as);
    }
    for (const [message, value] of [[undefined, text], ['A text, not empty', text], [heldWords('PERSON', { from: 40, to: 50 }), text], [heldWords('PERSON', { from, to }), 5], [heldWords('PERSON'), { a: 1 }]] as const) {
        assert.equal(wordsHeld(message, value), null, String(message));
    }
});
