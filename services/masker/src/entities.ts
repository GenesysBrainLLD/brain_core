// The masker's vocabulary: the closed sets of the tag schema gbtag/1, the class an identity is minted under, the span
// every stage speaks, and what a family's dictionary holds before the codec writes it. One entry, imported by every
// module of the masker that names a type; the sets of the tags' grammar, the placeholder of a value redacted for its
// length and the span are the package's, re-exported here, one copy that the core reads too (packages/gbtag/src/grammar.ts). A type
// added to the sets or removed from them is a new version of the schema, stamped in masked_by, never an edit of a list.

import type { Tier12Type, Tier3Type } from '../../../packages/gbtag/src/index.ts';

export { REDACTED, TIER12_TYPES, TIER3_TYPES, type Span, type Tier12Type, type Tier3Type } from '../../../packages/gbtag/src/index.ts';

/** The tag schema this masker mints: the first field of every HMAC message and of masked_by. */
export const TAG_SCHEMA = 'gbtag/1';

/** The names, Tier 1: the types the NER finds. */
export const NAME_TYPES = Object.freeze(['PERSON', 'ORGANIZATION', 'LOCATION'] as const);
export type NameType = (typeof NAME_TYPES)[number];

/** Every type a span of the masker carries. A card is redacted to its last four digits: never an identity, never a counter. */
export type EntityType = Tier12Type | Tier3Type | 'CARD';

/**
 * The class in the HMAC's message. Coarse on purpose: every name is `name`, so that the NER calling a
 * name a person in one text and a company in another cannot split its identity; the fine type rides in the tag's prefix.
 */
export const TAG_CLASSES = Object.freeze(['name', 'email', 'phone', 'identifier', 'domain'] as const);
export type TagClass = (typeof TAG_CLASSES)[number];

export function classOf(type: Tier12Type): TagClass {
    switch (type) {
        case 'PERSON':
        case 'ORGANIZATION':
        case 'LOCATION':
            return 'name';
        case 'EMAIL':
            return 'email';
        case 'PHONE':
            return 'phone';
        case 'IDENTIFIER':
            return 'identifier';
        case 'DOMAIN':
            return 'domain';
    }
}

/** One Tier 3 value of a write: its type and counter name it in the tag `[TYPE_<ns>_<counter>]`. */
export type Tier3Value = { readonly type: Tier3Type; readonly counter: number; readonly value: string };

/** A form of a Tier 1 or 2 entity: a surface a write gave it, keyed by the entity's id. */
export type DisplayForm = { readonly id: string; readonly form: string };

/** A Tier 3 value as a dictionary holds it: null where it is past its family's cap, a slot's too_long (docs/architecture/formats/codec.md). */
export type HeldValue = { readonly type: Tier3Type; readonly counter: number; readonly value: string | null };

/**
 * A form as a dictionary holds it: null where it is past its family's cap, a slot's too_long; a page's name past it, the places of its
 * canonical's words it writes short, which its slot keeps for the persons' veto (docs/architecture/formats/codec.md, "The marks"), none where it writes none.
 */
export type HeldForm = { readonly id: string; readonly form: string | null; readonly short?: readonly number[] };

/**
 * An occurrence of a Tier 1 or 2 tag in a page's masked text: its identity, the place among the identity's surfaces of the surface that stood
 * there, its first 0; whether the coreference linked it, its canonical not the one its own span gave; and the type its reading detected there,
 * a name's own, not the type the identity is saved under and its tag carries: none for a name that a card's words alone gave a type, and for an
 * identity of another class, whose type is its tag's.
 */
export type Occurrence = { readonly id: string; readonly place: number; readonly linked: boolean; readonly detected: NameType | null };

/** An identity the masking of a page gave a writing inside a URL, and the identity in whose place it stands, a name's or a value's: no key of that one reaches the first. */
export type UrlWriting = { readonly writing: string; readonly inPlaceOf: string };

/**
 * What one write of a family keeps in its dictionary, clear text sealed by the codec (docs/architecture/formats/codec.md), the values apart: its Tier 3
 * values by counter; every surface it gave each Tier 1 and 2 entity, in the order they first stand, the first what a tag is given back as;
 * a page's write, each tag's occurrences in the order they stand and the identities it gave writings inside its URLs in place of others.
 */
export type FamilyDictionary = {
    readonly tier3: readonly HeldValue[];
    readonly forms: readonly HeldForm[];
    readonly occurrences?: readonly Occurrence[];
    readonly urlWritings?: readonly UrlWriting[];
};
