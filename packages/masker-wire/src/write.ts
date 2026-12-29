// A write's parts on the wire, as the masker answers them for an ingest's masking and a chat turn's facts alike: the identities it proposes,
// its partial names' lookup keys, its URL writings, its Tier 3 marks and its text's vocabulary. Types alone, one copy.

/**
 * An identity the write proposes, its canonical sealed in `values`, never sent; a person's name with the keys of its words (`mw1_`,
 * docs/architecture/formats/tags.md), which the core keeps with it and hands back with the names a question or a chat's turn is handed; a
 * name whose type no context gave, a card's words alone read, `partsOnly`: the registry takes its type from the first write that gives one.
 */
export type WireIdentity = {
    readonly id: string;
    readonly class: 'name' | 'email' | 'phone' | 'identifier' | 'domain';
    readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' | 'EMAIL' | 'PHONE' | 'IDENTIFIER' | 'DOMAIN';
    readonly commitment: string;
    readonly words?: readonly string[];
    readonly partsOnly?: true;
};

/** A partial name's lookup key, naming the identity's id: the core keeps it only when the winning type is PERSON. */
export type WirePair = { readonly key: string; readonly id: string; readonly component: 'first' | 'surname'; readonly version: 1 };

/** The identity a writing inside a page's URL took and the one in whose place it stands, by their ids: two identities the write mints. */
export type WireUrlWriting = { readonly writing: string; readonly inPlaceOf: string };

/**
 * A Tier 3 tag of a write, and whether its value is a person's by its category; of a fact's value copied from another write, that write's
 * tag of it (services/masker/src/calls/facts.ts, moved), so that an erasure that takes the value there takes it here.
 */
export type Tier3Mark = { readonly tag: string; readonly personal: boolean; readonly copies?: string };

/**
 * The vocabulary of one text a write stores, as the masker answers it (packages/gbtag, vocabulary.ts): an entry for each phrase the text
 * shows in clear -- a derived text's but what rule 2 keeps on its source's word; of a list, the identifiers that hold neither masked
 * material nor anything rule 2 keeps --, made under a key of the project's root, and its Tier 1 and 2 tags' ids; the core counts them.
 */
export type VocabularyEntries = { readonly entries: readonly string[]; readonly ids: readonly string[] };
