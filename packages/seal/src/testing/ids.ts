// TEST MATERIAL ONLY. A project's id and a Space's in the forms the server mints, from a suite's own label, for a suite that writes
// its rows itself and names them to a reader as a client would: the label's bytes in hex, zeros after them, so that two labels keep
// their order and an id in a failure reads back as its label. A label holds 12 bytes at most. And the other forms every reader refuses.

import { MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../formats.ts';

function minted(prefix: string, label: string, form: RegExp): string {
    const id = `${prefix}${Buffer.from(label, 'utf8').toString('hex').padEnd(24, '0')}`;
    if (!form.test(id)) throw new RangeError(`a label of 1 to 12 bytes names an id: ${JSON.stringify(label)}`);
    return id;
}

/** A project's id of the minted form, for a suite's label. */
export const projectIdOf = (label: string): string => minted('prj_', label, MINTED_PROJECT_ID);

/** A Space's id of the minted form, for a suite's label. */
export const spaceIdOf = (label: string): string => minted('space_', label, MINTED_SPACE_ID);

const HEX = '0123456789abcdef01234567';

/** What a client may write where an id goes, and no reader takes: each by what it is, a project's and a Space's. */
export const OTHER_PROJECT_IDS: ReadonlyArray<readonly [string, string]> = Object.freeze([
    ['a name', 'mara-quellen'], ['a name in snake case', 'acme_client_billing'], ['an amount', '1250000'],
    ['the minted form in upper case', `prj_${HEX.toUpperCase()}`], ['23 hex digits', `prj_${HEX.slice(1)}`], ['25 hex digits', `prj_${HEX}8`],
    ['another prefix', `app_${HEX}`], ['a Space\'s prefix', `space_${HEX}`],
] as const);

export const OTHER_SPACE_IDS: ReadonlyArray<readonly [string, string]> = Object.freeze([
    ['a name', 'mara-quellen'], ['a name in snake case', 'acme_client_billing'], ['an amount', '1250000'],
    ['the minted form in upper case', `space_${HEX.toUpperCase()}`], ['23 hex digits', `space_${HEX.slice(1)}`], ['25 hex digits', `space_${HEX}8`],
    ['another prefix', `app_${HEX}`], ['a project\'s prefix', `prj_${HEX}`],
] as const);
