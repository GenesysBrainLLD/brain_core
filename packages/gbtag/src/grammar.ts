// The strict grammar of the tags of gbtag/1, what a real tag is and nothing else: one form per kind, its types the closed sets below (a
// type added is a new schema, stamped in masked_by). Anything else that looks like a tag -- a suffix `[ADDRESS_1:comment]`, a bare counter
// `[AMOUNT_1]`, a lowercase type, an id of another length -- is text, which escape.ts neutralises: no literal a user wrote is a tag.
//   TAG     = TIER12 | TIER3 | CARD | PENDING
//   TIER12  = "[" ("PERSON" | "ORGANIZATION" | "LOCATION" | "EMAIL" | "PHONE" | "IDENTIFIER" | "DOMAIN") "_" HEX16 "]"
//   TIER3   = "[" ("AMOUNT" | "ADDRESS" | "DOB") "_" HEX16 "_" COUNTER "]"
//   CARD    = "[CARD_*" DIGIT DIGIT DIGIT DIGIT "]"
//   PENDING = "[PERSON_PENDING_" COUNTER "]"      ; only in a chat's query, never stored
//   HEX16   = 16 ( "0".."9" | "a".."f" )
//   COUNTER = ( "1".."9" ) *5( "0".."9" )

/** The types a tag with an id carries, Tier 1 and 2, in the order of the strict grammar. */
export const TIER12_TYPES = Object.freeze(['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN'] as const);
export type Tier12Type = (typeof TIER12_TYPES)[number];

/** The counted types, Tier 3: a value per write of a family and per counter, kept in that write's dictionary. */
export const TIER3_TYPES = Object.freeze(['AMOUNT', 'ADDRESS', 'DOB'] as const);
export type Tier3Type = (typeof TIER3_TYPES)[number];

/**
 * What the masker writes in place of a value over 1,024 bytes, the surface's or the canonical's: outside the grammar, never a
 * tag form, never an anchor; no identity, no counter (docs/architecture/formats/tags.md).
 */
export const REDACTED = '[REDACTED]';

/** A stretch of the text a stage was given: UTF-16 code units, end exclusive, start < end. */
export type Span = { readonly start: number; readonly end: number };

export type ParsedTag =
    | { readonly kind: 'tier12'; readonly type: Tier12Type; readonly id: string }
    | { readonly kind: 'tier3'; readonly type: Tier3Type; readonly namespace: string; readonly counter: number }
    | { readonly kind: 'card'; readonly last4: string }
    | { readonly kind: 'pending'; readonly counter: number };

const HEX16 = /^[0-9a-f]{16}$/u;
const MAX_COUNTER = 999_999;
const TAG = `\\[(?:(${TIER12_TYPES.join('|')})_([0-9a-f]{16})|(${TIER3_TYPES.join('|')})_([0-9a-f]{16})_([1-9][0-9]{0,5})`
    + '|CARD_\\*([0-9]{4})|PERSON_PENDING_([1-9][0-9]{0,5}))\\]';
const TAG_AT = new RegExp(TAG, 'uy');
const TAG_ANYWHERE = new RegExp(TAG, 'gu');

function parsed(m: RegExpExecArray): ParsedTag & Span {
    const start = m.index;
    const end = start + m[0].length;
    if (m[1] !== undefined) return { kind: 'tier12', type: m[1] as Tier12Type, id: m[2], start, end };
    if (m[3] !== undefined) return { kind: 'tier3', type: m[3] as Tier3Type, namespace: m[4], counter: Number(m[5]), start, end };
    if (m[6] !== undefined) return { kind: 'card', last4: m[6], start, end };
    return { kind: 'pending', counter: Number(m[7]), start, end };
}

/** The strict tag that begins at `at`, or null. */
export function tagAt(text: string, at: number): (ParsedTag & Span) | null {
    TAG_AT.lastIndex = at;
    const m = TAG_AT.exec(text);
    return m === null ? null : parsed(m);
}

/** Every strict tag of a text, in order, with where it is. */
export function parseTags(text: string): Array<ParsedTag & Span> {
    return [...text.matchAll(TAG_ANYWHERE)].map(parsed);
}

/**
 * A name's tag under any of its types, as the text of a pattern whose one group is the name's id, and how its one writing begins, of a form that no
 * tag has: a name has one id whatever its type (docs/architecture/formats/tags.md), and two rows may write it under two.
 */
export const NAME_TAG_ANYWHERE = '\\[(?:PERSON|ORGANIZATION|LOCATION)_([0-9a-f]{16})\\]';
export const ONE_NAME = '[NAME_';
const NAMES_ANYWHERE = new RegExp(NAME_TAG_ANYWHERE, 'gu');

/** A masked text with each name's tag in one writing whatever its type: what two texts are compared by where a name's type tells nothing apart. */
export function oneWriting(text: string): string {
    return text.replace(NAMES_ANYWHERE, `${ONE_NAME}$1]`);
}

/**
 * What stands in a masked text in the place of a value, wherever it is, as the text of a pattern whose one group is what it shows of the value: the last
 * digits of a card, and nothing of any other.
 */
export const VALUE_HIDDEN_ANYWHERE = `\\[(?:(?:${TIER12_TYPES.join('|')})_[0-9a-f]{16}|(?:${TIER3_TYPES.join('|')})_[0-9a-f]{16}_[1-9][0-9]{0,5}`
    + `|CARD_(\\*[0-9]{4})|${REDACTED.slice(1, -1)})\\]`;

const isCounter = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= MAX_COUNTER;

/** `[PERSON_<16hex>]` and the other types with an id. */
export function tier12Tag(type: Tier12Type, id: string): string {
    if (!TIER12_TYPES.includes(type)) throw new TypeError(`not a type with an id: ${String(type)}`);
    if (!HEX16.test(id)) throw new RangeError('an id is 16 lowercase hex');
    return `[${type}_${id}]`;
}

/** `[AMOUNT_<16hex>_<n>]`: the namespace of a family's write and a counter from 1 to 999,999. */
export function tier3Tag(type: Tier3Type, namespace: string, counter: number): string {
    if (!TIER3_TYPES.includes(type)) throw new TypeError(`not a counted type: ${String(type)}`);
    if (!HEX16.test(namespace)) throw new RangeError('a namespace is 16 lowercase hex');
    if (!isCounter(counter)) throw new RangeError(`a counter is an integer from 1 to ${MAX_COUNTER}`);
    return `[${type}_${namespace}_${counter}]`;
}

/** `[CARD_*1234]`: a card redacted to its last four digits, never an identity. */
export function cardTag(last4: string): string {
    if (!/^[0-9]{4}$/u.test(last4)) throw new RangeError('a card keeps four ASCII digits');
    return `[CARD_*${last4}]`;
}
