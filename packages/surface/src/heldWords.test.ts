// The words a declared type is refused for, as its issue tells them and as who holds the text cuts them (heldWords.ts): in code points, so
// that a letter past the first plane counts one in JavaScript as in Python; a whole name or number where no place is told. What reaches the
// wire is the route's lesson (services/core/src/http/typeRoutes.test.ts), what `gb` prints the CLI's (tools/clients/typedWrites.test.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { READ_AS, type ReadAs } from '../../masker-wire/src/typeReadings.ts';
import { heldWords, wordsHeld } from './heldWords.ts';

/** What a person is told that words were read as, by what they were read as: written here by hand, so that one told as another is red. */
const TOLD: Readonly<Record<ReadAs | 'KEY', string>> = {
    PERSON: "read as a person's name", ORGANIZATION: "read as an organization's name", LOCATION: "read as a place's name", EMAIL: 'read as an email address',
    PHONE: 'read as a telephone number', IDENTIFIER: 'read as an identifier', DOMAIN: 'read as a web address', AMOUNT: 'read as an amount',
    ADDRESS: 'read as a postal address', DOB: 'read as a date of a person', CARD: "read as a card's number", TAG: 'read as a tag', KEY: 'read as a key',
};

// @lesson -- red with the words cut in UTF-16 units: after a letter past the first plane the CLI shows its person other words than were read; and
// with one thing told as another, a place as a person: whoever reads it looks in their sentence for a person it does not name.
test('@lesson an issue tells its words by their code points, and the words are cut from the text by what it says; of a name or a number whole, the value; of another issue, or a text it does not fit, nothing', () => {
    const text = '\u{1F9FE}\u{1D400} e\u0301: the help\u{20BB7} desk';
    const [from, to] = [11, 21];
    assert.equal(Array.from(text).slice(from, to).join(''), 'help\u{20BB7} desk');
    for (const as of [...READ_AS, 'KEY'] as const) {
        const message = heldWords(as, { from, to });
        assert.deepEqual([message, heldWords(as)], [`from code point 11 up to 21, counted from 0: ${TOLD[as]}`, TOLD[as]], as);
        assert.equal(wordsHeld(message, text), 'help\u{20BB7} desk', as);
        assert.deepEqual([wordsHeld(heldWords(as), 'odalys_venn'), wordsHeld(heldWords(as), 4111111111111111)], ['odalys_venn', '4111111111111111'], as);
    }
    for (const [message, value] of [[undefined, text], ['A text, not empty', text], [heldWords('PERSON', { from: 40, to: 50 }), text], [heldWords('PERSON', { from, to }), 5], [heldWords('PERSON'), { a: 1 }]] as const) {
        assert.equal(wordsHeld(message, value), null, String(message));
    }
});
