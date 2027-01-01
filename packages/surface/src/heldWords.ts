// THE WORDS A DECLARED TYPE IS REFUSED FOR (type_holds_data), as its issues tell them: where in the text they stand and what they were read as.
// A model reads a common word as a name -- a helpdesk as an organization --, and whoever wrote the sentence finds no name in it. The issue
// never holds the words: it counts code points, as a program of any language cuts a text by them (Array.from(text).slice(from, to) in
// JavaScript, text[from:to] in Python), and `gb`, which holds the text it sent, prints the words beside it for a person. Written by the core
// and read back by the CLI, from here alone. Pure functions.

import type { ReadAs } from '../../masker-wire/src/typeReadings.ts';

/** What words were read as, a key of the masker's among them, which no writer of a type holds by chance. */
const READ: Readonly<Record<ReadAs | 'KEY', string>> = {
    PERSON: "a person's name", ORGANIZATION: "an organization's name", LOCATION: "a place's name", EMAIL: 'an email address', PHONE: 'a telephone number',
    IDENTIFIER: 'an identifier', DOMAIN: 'a web address', AMOUNT: 'an amount', ADDRESS: 'a postal address', DOB: 'a date of a person', CARD: "a card's number", TAG: 'a tag', KEY: 'a key',
};

/** What an issue says of words read as `as`: where they stand in a text that whoever wrote it cuts by code points, or of a whole name or number, nothing more. */
export function heldWords(as: ReadAs | 'KEY', place?: { readonly from: number; readonly to: number }): string {
    const said = `read as ${READ[as]}`;
    return place === undefined ? said : `from code point ${place.from} up to ${place.to}, counted from 0: ${said}`;
}

const PLACE = /^(?:from code point ([0-9]+) up to ([0-9]+), counted from 0: )?read as /;

/**
 * The words an issue is about, off the value at its path, which whoever sent it holds: cut from a text where the issue tells a place, a whole
 * name or number where it tells none; null for an issue that says no such thing, or a value it does not fit.
 */
export function wordsHeld(message: unknown, value: unknown): string | null {
    const said = typeof message === 'string' ? PLACE.exec(message) : null;
    if (said === null || (typeof value !== 'string' && typeof value !== 'number')) return null;
    if (said[1] === undefined) return String(value);
    const words = typeof value === 'string' ? Array.from(value).slice(Number(said[1]), Number(said[2])) : [];
    return words.length === 0 ? null : words.join('');
}
