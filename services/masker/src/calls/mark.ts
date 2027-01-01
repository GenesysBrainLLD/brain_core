// A search's mark (`clear`), as the masker reads it: the names its asker marks to be shown in clear to the answer's model alone, at its
// last step, and never to the core. Read on the sealed door inside the envelope's payload, with the pad that keeps what the client sealed
// one width whatever the names, and at the edge in the body on TLS; held to its form, then each name to its kind: a person's, an
// organization's or a place's alone, as the structural detectors read none of the kinds never shown -- an identifier, a card, an
// amount -- and as it holds a letter. A refusal names why, never a name.

import { CLEAR_NAMES_MOST, CLEAR_NAME_BYTES, CLEAR_WIDTH } from '../../../../packages/seal/src/index.ts';
import type { MarkRefusal } from '../../../../packages/masker-wire/src/index.ts';
import { detectAll } from '../detectors/index.ts';
import { MaskerRefused, refused } from './refusal.ts';

/** What no name writes: a control character, which a client's JSON would escape past its width, or half a surrogate pair. */
const UNWRITTEN = /[\p{Cc}\p{Cs}]/u;
const LETTER = /\p{L}/u;

/** A mark refused for its pad, at the pad's place: its names are of their form, and no form of theirs says what is wrong. */
const offPad = (): never => { throw new MaskerRefused('clear_invalid', null, [{ path: '/pad', code: 'payload_invalid' }]); };

/**
 * The mark's names as written, each once, or `clear_invalid`: 1 to CLEAR_NAMES_MOST texts, each well formed, of no control character, of
 * a character past its spaces, within CLEAR_NAME_BYTES of UTF-8. On the sealed door its pad is zeros alone, as many as bring the list's
 * JSON to CLEAR_WIDTH, and is there exactly with the list; at the edge there is none.
 */
export function readMark(clear: unknown, pad: unknown, padded: boolean): readonly string[] | undefined {
    if (clear === undefined) {
        if (pad !== undefined) offPad();
        return undefined;
    }
    if (!Array.isArray(clear) || clear.length < 1 || clear.length > CLEAR_NAMES_MOST || new Set(clear).size !== clear.length) refused('clear_invalid');
    for (const name of clear) {
        if (typeof name !== 'string' || UNWRITTEN.test(name) || name.trim() === '' || Buffer.byteLength(name, 'utf8') > CLEAR_NAME_BYTES) refused('clear_invalid');
    }
    if (padded !== (pad !== undefined)) offPad();
    if (padded && (typeof pad !== 'string' || !/^0*$/u.test(pad) || Buffer.byteLength(JSON.stringify(clear), 'utf8') + pad.length !== CLEAR_WIDTH)) offPad();
    return Object.freeze([...clear as string[]]);
}

/**
 * Why a mark's names are never shown, the first that is, or null: a name in which the detectors read a card, an amount or another value of
 * fixed form -- an e-mail, a domain, an account, any identifier --, or one that holds no letter, a number or a phone. The NER is not asked:
 * a name it reads otherwise ties to no tag of a name, and is not used.
 */
export function markRefusal(names: readonly string[]): MarkRefusal | null {
    for (const name of names) {
        const kinds = new Set(detectAll(name).map((span) => span.detector));
        if (kinds.has('card')) return 'clear_card';
        if (kinds.has('amount')) return 'clear_amount';
        if (kinds.size > 0) return 'clear_identifier';
        if (!LETTER.test(name)) return 'clear_unnamed';
    }
    return null;
}
