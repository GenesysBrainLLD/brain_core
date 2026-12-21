// A search's mark as the masker reads it (mark.ts): its form, the pad that keeps it one width on the sealed door, and each name's kind.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLEAR_NAMES_MOST, CLEAR_NAME_BYTES, CLEAR_WIDTH } from '../../../../packages/seal/src/index.ts';
import { markRefusal, readMark } from './mark.ts';
import { MaskerRefused } from './refusal.ts';

/** The pad a client mints beside `names`: zeros to CLEAR_WIDTH, as both SDKs write it. */
const padOf = (names: readonly string[]) => '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8'));
const refusedAs = (code: string) => (error: unknown) => error instanceof MaskerRefused && error.code === code;

test('@lesson a mark of names, each once, of no control character, within its bytes, its pad to one width on the sealed door and none at the edge, is read as written', () => {
    for (const names of [['Acme'], ['Halden & Söhne GmbH', 'Ms Okkerby', 'Kelmarsh'], Array.from({ length: CLEAR_NAMES_MOST }, (_, i) => `Name ${i}`), ['"Quoted" \\ name']]) {
        assert.deepEqual(readMark(names, padOf(names), true), names, 'sealed');
        assert.deepEqual(readMark(names, undefined, false), names, 'edge');
    }
    assert.equal(readMark(undefined, undefined, true), undefined, 'no mark, no pad');
    const widest = Array.from({ length: CLEAR_NAMES_MOST }, (_, i) => `${'\\'.repeat(i + 1)}${'"'.repeat(CLEAR_NAME_BYTES - i - 1)}`);
    assert.equal(padOf(widest), '', 'the widest mark, every byte escaped, fills the width with no zero');
    assert.deepEqual(readMark(widest, '', true), widest);
});

// @lesson -- red with any one of the reader's conditions taken out (calls/mark.ts, readMark): each case's pad brings it to its width, so
// that the condition it names alone refuses it.
test('@lesson a mark off its form is clear_invalid: none or past the most names, one twice, blank, a control character, half a surrogate pair, past its bytes, a pad off its width or not a text, a pad where none goes', () => {
    const off: Array<[unknown, unknown, boolean, string]> = [
        [[], '0'.repeat(CLEAR_WIDTH - 2), true, 'no name'],
        [Array.from({ length: CLEAR_NAMES_MOST + 1 }, (_, i) => `N${i}`), padOf(Array.from({ length: CLEAR_NAMES_MOST + 1 }, (_, i) => `N${i}`)), true, 'one name past the most'],
        [['Acme', 'Acme'], padOf(['Acme', 'Acme']), true, 'twice one'],
        [['   '], padOf(['   ']), true, 'blank'],
        [['Ac\u0007me'], padOf(['Ac\u0007me']), true, 'a control character'],
        [['Ac\ud800me'], padOf(['Ac\ud800me']), true, 'half a surrogate pair'],
        [['é'.repeat(CLEAR_NAME_BYTES / 2 + 1)], padOf(['é'.repeat(CLEAR_NAME_BYTES / 2 + 1)]), true, 'past its bytes, though not its characters'],
        [['Acme'], padOf(['Acme']).slice(1), true, 'a pad a zero short'],
        [['Acme'], `1${padOf(['Acme']).slice(1)}`, true, 'a pad of another character'],
        [['Acme'], undefined, true, 'a mark sealed with no pad'],
        [['Acme'], padOf(['Acme']), false, 'a pad at the edge'],
        [undefined, '000', true, 'a pad with no mark'],
        ['Acme', padOf(['Acme']), true, 'a name alone, not a list'],
        [[42], '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify([42]), 'utf8')), true, 'a number'],
        [Array.from({ length: CLEAR_NAMES_MOST }, (_, i) => `${'\\'.repeat(i + 1)}${'"'.repeat(CLEAR_NAME_BYTES - i - 1)}`), [], true, 'a pad not a text'],
    ];
    for (const [clear, pad, padded, why] of off) assert.throws(() => readMark(clear, pad, padded), refusedAs('clear_invalid'), why);
});

test('@lesson a name is shown only as a person\'s, an organization\'s or a place\'s: one the detectors read as a card, an amount or another value of fixed form, or one with no letter, is refused by its kind, never by its name', () => {
    for (const name of ['Acme Ltd', 'Halden & Söhne GmbH', 'Dr. Elspeth Varrow', 'Kelmarsh', 'Banque de France', 'O’Varra', '東京']) assert.equal(markRefusal([name]), null, name);
    const kinds: Array<[string, string]> = [
        ['4111 1111 1111 1111', 'clear_card'],
        ['EUR 1,200.00', 'clear_amount'],
        ['$48,250', 'clear_amount'],
        ['elspeth.varrow@example.org', 'clear_identifier'],
        ['halden-trust.com', 'clear_identifier'],
        ['GB82 WEST 1234 5698 7654 32', 'clear_identifier'],
        ['+44 20 7946 0958', 'clear_unnamed'],
        ['1941-07-23', 'clear_unnamed'],
        ['...', 'clear_unnamed'],
    ];
    for (const [name, code] of kinds) assert.equal(markRefusal(['Acme', name]), code, name);
    assert.equal(markRefusal(['4111 1111 1111 1111', 'EUR 1,200.00']), 'clear_card', 'the first name refused names the refusal');
});
