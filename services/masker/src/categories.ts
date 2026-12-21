// The privacy categories: the kinds of personal data a value is read as, each narrow enough to be chosen alone -- a city, not a place --;
// the tag's type says how a value is written and what its identity is, the category what it is (a username and an IP address are
// identifiers, an age an amount, a personal date a date of birth).
// THE PROFILE: a project masks every category but those its administrators switch off, never the floor -- cards and the bank and state
// identifiers --, each masking under the version it read and stamping it (maskedBy.ts); a value is masked when any of its readings is of a
// category the profile masks (pipeline/decision.ts). THE CONTAINERS: an address is its parts, masked whole while every part is; an
// organization, an e-mail and a domain switched off decide for what they hold by nature -- the places in an organization's name, an
// e-mail's domain --, never for the floor, a person, a username or a name masked elsewhere or known to the registry (pipeline/address.ts).
// The floor, the address's parts, what a container decides for and a profile once made are sealed (services/masker/src/sealed.ts).

import { MASKED_ALWAYS, MASKING_CATEGORIES } from '../../../packages/masker-wire/src/profile.ts';
import type { EntityType, NameType } from './entities.ts';
import { SealedSet } from './sealed.ts';

/** The privacy categories, as the wire lists them for both sides (packages/masker-wire/src/profile.ts). */
export const CATEGORIES = MASKING_CATEGORIES;
export type Category = (typeof CATEGORIES)[number];

/** What the model can read besides a category: a postal address whole, the container of its parts (a street, a postcode, a town). */
export type Reading = Category | 'address';

/** The tag type a value of each reading is written under (gbtag/1, packages/gbtag/src/grammar.ts). */
export const TAG_TYPE: Readonly<Record<Reading, EntityType>> = Object.freeze({
    person: 'PERSON', username: 'IDENTIFIER', organization: 'ORGANIZATION', country: 'LOCATION', region: 'LOCATION', city: 'LOCATION',
    site: 'LOCATION', street: 'ADDRESS', postcode: 'ADDRESS', address: 'ADDRESS', email: 'EMAIL', phone: 'PHONE', domain: 'DOMAIN',
    ip_address: 'IDENTIFIER', dob: 'DOB', personal_date: 'DOB', age: 'AMOUNT', amount: 'AMOUNT', card: 'CARD', bank_account: 'IDENTIFIER',
    iban: 'IDENTIFIER', bank_code: 'IDENTIFIER', national_id: 'IDENTIFIER', tax_id: 'IDENTIFIER', passport: 'IDENTIFIER',
    driving_licence: 'IDENTIFIER', case_number: 'IDENTIFIER', invoice_number: 'IDENTIFIER', customer_number: 'IDENTIFIER',
    cheque_number: 'IDENTIFIER', other_reference: 'IDENTIFIER',
});

export const isCategory = (x: unknown): x is Category => typeof x === 'string' && (CATEGORIES as readonly string[]).includes(x);
export const isReading = (x: unknown): x is Reading => x === 'address' || isCategory(x);

/** Whether a reading is a name's: a person, an organization or a place, one identity class. */
export const isNameReading = (reading: Reading): boolean => (['PERSON', 'ORGANIZATION', 'LOCATION'] as readonly string[]).includes(TAG_TYPE[reading]);

/** The tag type of a name reading. */
export const nameTypeOf = (reading: Reading): NameType => {
    const type = TAG_TYPE[reading];
    if (type !== 'PERSON' && type !== 'ORGANIZATION' && type !== 'LOCATION') throw new RangeError(`not a name's reading: ${reading}`);
    return type;
};

/**
 * Masked under every profile: every reading of these that holds its kind, a rule's or the model's (a card reading of fewer than
 * four digits is none: pipeline/modelValues.ts, holdsItsKind); a value of the floor nothing reads as one follows the reading it has. The rules
 * read the floor's closed forms -- a card, an IBAN, an SSN, a National Insurance or VAT number, a labelled account --, the model the rest.
 */
export const FLOOR: SealedSet<Category> = new SealedSet<Category>(MASKED_ALWAYS);

/**
 * The readings whose Tier 3 values are a person's by what they are -- a date of birth, a personal date, an age: no one but a person has one.
 * Not an amount, an address, a street or a postcode: a salary or a home is a person's, a turnover or an office is not, and the masker reads
 * no record's type; the core's writer attributes those from what it knows.
 */
export const PERSONAL: SealedSet<Reading> = new SealedSet<Reading>(['dob', 'personal_date', 'age']);

/** The parts of a postal address: an address is masked whole while the profile masks every part, else part by part. */
export const ADDRESS_PARTS: SealedSet<Category> = new SealedSet<Category>(['street', 'postcode', 'city', 'region', 'country']);

/** The containers whose rule decides, switched off, for what they hold by nature: an organization's name, an e-mail, a URL's host. */
export type DecidingContainer = 'organization' | 'email' | 'domain';

/**
 * What a switched-off container decides for, by nature: what it holds of these takes its identity's decision, masked where the identity is
 * masked elsewhere in the write or known to the registry, else released with it. Anything else it holds keeps its own category's decision
 * -- a person, a username, the floor --; an e-mail decides for no username, a host for no person.
 */
export const NESTED_BY_NATURE: Readonly<Record<DecidingContainer, SealedSet<Category>>> = Object.freeze({
    organization: new SealedSet<Category>(['city', 'region', 'country', 'site']),
    email: new SealedSet<Category>(['domain', 'organization', 'city', 'region', 'country', 'site']),
    domain: new SealedSet<Category>(['organization']),
});

/** A project's privacy profile: the categories it switches off, never one of the floor, and the version its project counts it by, which the stamp names. */
export type Profile = { readonly version: number; readonly off: Pick<ReadonlySet<Category>, 'has' | 'size' | typeof Symbol.iterator> };

/** The default, a project's whose administrators set none: version 0, nothing switched off, every category masked. */
export const DEFAULT_PROFILE: Profile = Object.freeze({ version: 0, off: new SealedSet<Category>([]) });

/** A profile of `version` that switches `off` off: refused, a RangeError, for a name that is no category or a category of the floor. */
export function profileOf(off: Iterable<string>, version = 0): Profile {
    const categories: Category[] = [];
    for (const name of off) {
        if (!isCategory(name)) throw new RangeError(`not a category: ${name}`);
        if (FLOOR.has(name)) throw new RangeError(`the floor is masked under every profile: ${name}`);
        categories.push(name);
    }
    return Object.freeze({ version, off: new SealedSet<Category>(categories) });
}

/**
 * The profile a masking request's reader read at the network's boundary (server/readers.ts, profileOfCall, of the wire's form): built as it
 * is, since that reader refused every other; profileOf builds one of anything else.
 */
export const profileOfWire = (profile: { readonly version: number; readonly off: readonly Category[] }): Profile =>
    Object.freeze({ version: profile.version, off: new SealedSet<Category>(profile.off) });

/** A profile as a stamp names it: its version, and the categories it switches off in CATEGORIES' order. */
export const profileStamp = (profile: Profile): { readonly version: number; readonly off: readonly Category[] } =>
    Object.freeze({ version: profile.version, off: Object.freeze(CATEGORIES.filter((c) => profile.off.has(c))) });

/** Whether a profile masks a category: the floor always, any other unless the profile switches it off. */
export function masks(profile: Profile, category: Category): boolean {
    return FLOOR.has(category) || !profile.off.has(category);
}
