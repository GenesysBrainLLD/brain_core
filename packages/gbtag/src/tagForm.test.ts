// Where a tag form a model wrote ends (escape.ts, tagFormEnd): a tag copied with a digit too few or too many, in capitals, as a bare counter,
// with a suffix or another bracket is one stretch, its closing bracket with it, so that a derived text's masking writes it REDACTED whole; a
// run that anything but what a tag holds breaks -- a word of letters, a value's groups, a space, a hyphen -- begins no form and stays text,
// unless twelve hexadecimal digits or more, one of 0 to 9 among them, stand before the break; what is no tag form begins none; and a form
// begins only where the escape escapes a bracket.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRACKET_ESCAPE_PAIRS, escapeLiterals, tagFormEnd } from './index.ts';

test('@lesson every tag a model copies wrong is one stretch, its closing bracket with it', () => {
    const whole = [
        '[AMOUNT_1]', '[PERSON_3f1a9c2e7b4d6a0]', '[PERSON_3f1a9c2e7b4d6a05e]', '[PERSON_3F1A9C2E7B4D6A05]', '[ADDRESS_1:comment]', '[AMOUNT_0123456789abcdef_0]',
        '[CARD_*12]', '[person_0123456789abcdef]', '[PERSON_0123456789abcdef]', '［PERSON_0123456789abcdef］', '〔DOB_1〕', '﹇AMOUNT_2﹈',
        '[PER­SON_0123]', '[PERSON__01]', '[PERSON_]',
    ];
    for (const form of whole) {
        assert.equal(tagFormEnd(`${form} and more`, 0), form.length, JSON.stringify(form));
        assert.equal(tagFormEnd(`Paid ${form}.`, 5), 5 + form.length, JSON.stringify(form));
    }
});

test('@lesson a run that anything but what a tag holds breaks begins no form -- a word of letters past F, a value\'s groups, a space, a hyphen, a parenthesis, an unassigned code point --; a form at the text\'s end ends there', () => {
    const broken = [
        '[NOTE_this is long]', '[PERSON_3f1a-9c2e]', '[PERSON_3f1a 9c2e]', '[DOB_1)', '[NOTE_Odalys Quenfeld]', '[PERSON_Mara Odalys Quenfeld]',
        '[CARD_*4111 1111 1111 1111]', '[IDENTIFIER_GB82 WEST 1234 5698 7654 32]', '[IDENTIFIER_GB82]', '[PERSON_Q4]', '[DOB_4 March 1970]', '[PERSON_Abe]', '[AMOUNT_1:]',
        `[AMOUNT_1${String.fromCodePoint(0x378)}5]`,
    ];
    for (const text of broken) assert.equal(tagFormEnd(text, 0), -1, text);
    for (const [text, end] of [['[AMOUNT_1', 9], ['Paid [AMOUNT_12', 15]] as const) assert.equal(tagFormEnd(text, text.indexOf('[')), end, text);
});

test('what is no tag form begins none: no bracket, a bracket of no form, a form after an escape', () => {
    for (const text of ['[1st]', '[ see ]', '[Note]', '[A]', '[_X]', '[a b]', 'PERSON_1]', '(PERSON_1)', '[été_1]', '']) assert.equal(tagFormEnd(text, 0), -1, text);
    assert.equal(tagFormEnd('x[PERSON_1]', 0), -1, 'not at a bracket');
});

test('a form begins only where the escape escapes a bracket; a run broken after its type is escaped, and read as text', () => {
    const texts = ['[AMOUNT_1]', '[Note]', '[person_1]', '［PERSON_1］', '[ADDRESS_1:x]', '[1st]', '[A_]', '[a_]', '[é_]', '〔DOB_1〕', '[NOTE_Odalys Quenfeld]', '[CARD_*4111 1111]'];
    const escapes = (text: string) => BRACKET_ESCAPE_PAIRS.some(([bracket, escape]) => text.startsWith(bracket) && escapeLiterals(text).startsWith(escape));
    for (const text of texts) if (tagFormEnd(text, 0) >= 0) assert.ok(escapes(text), text);
    for (const text of ['[AMOUNT_1]', '[person_1]', '［PERSON_1］', '[ADDRESS_1:x]', '[A_]', '[a_]', '〔DOB_1〕']) assert.ok(tagFormEnd(text, 0) >= 0, text);
    for (const text of ['[NOTE_Odalys Quenfeld]', '[CARD_*4111 1111]']) assert.ok(escapes(text) && tagFormEnd(text, 0) === -1, text);
});

test('@lesson a run broken after an id\'s length of hexadecimal digits, a digit among them, is a form up to the break: a tag whose closing bracket was dropped or miscopied', () => {
    const id = '3f1a9c2e7b6d5a4c';
    for (const [text, at, end] of [[`[PERSON_${id} signed`, 0, 24], [`([PERSON_${id}) signed`, 1, 25], [`[PERSON_${id}'s lease`, 0, 24], [`[PERSON_${id}_share`, 0, 25],
        [`[ORGANIZATION_${id}`, 0, 30], ['[PERSON_3F1A9C2E7B6D signed', 0, 20]] as const) {
        assert.equal(tagFormEnd(text, at), end, text);
    }
    // Under an id's length, or no digit: no form -- a name's word, a value's group, half an id.
    for (const text of ['[PERSON_3f1a9c2e 7b6d5a4c]', '[CARD_*4111 1111 1111 1111]', '[PERSON_abcdefabcdefab signed', '[PERSON_3f1a9c2e7b6 signed']) assert.equal(tagFormEnd(text, 0), -1, text);
});
