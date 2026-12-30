// The identity of a Tier 1 or 2 entity in the tag schema gbtag/1: a 256-bit commitment to its class and canonical under K_tag, and the id,
// its first 8 bytes, 16 lowercase hex, that the tag carries. THE MESSAGE: the schema, the class and the canonical as the registry keeps it,
// each its length in UTF-8 bytes, a colon, then its bytes, so that no two triples write the same bytes and every commitment ever made
// verifies again when an erasure opens its canonical. The class is in it, the fine type is not: every name is `name`, so that the NER
// calling a name a person in one text and a company in another cannot split it where the two write one canonical (normalize.ts); the type
// rides in the tag's prefix, decided once per project by the identity's first reading in a context: a row that a card's words alone gave a
// type before may carry another, which what reads a name by its tag looks under too. The price, declared: homonyms across types are one
// identity ("Jordan" the person and the country). The registry keeps the whole commitment, so that two canonicals whose ids collide are
// refused at the route, never fused in silence. It logs nothing.

import { Buffer } from 'node:buffer';
import { createHmac, type Hmac } from 'node:crypto';
import { TAG_SCHEMA, TIER12_TYPES, classOf, type TagClass, type Tier12Type } from '../entities.ts';
import type { TagKeys } from './keys.ts';

export type Identity = {
    readonly type: Tier12Type;
    readonly class: TagClass;
    readonly canonical: string;
    /** 64 lowercase hex: HMAC-SHA256(K_tag, the schema, the class and the canonical, each length-prefixed). */
    readonly commitment: string;
    /** 16 lowercase hex: the commitment's first 8 bytes. */
    readonly id: string;
};

/** One part of the message: its length in bytes, a colon, its bytes. */
function part(mac: Hmac, text: string): void {
    const bytes = Buffer.from(text, 'utf8');
    mac.update(`${bytes.byteLength}:`);
    mac.update(bytes);
}

/**
 * The identity of a canonical under a type. Refused: a type outside the closed set of Tier 1 and 2; an empty canonical,
 * which names nothing; a canonical holding a lone surrogate, which UTF-8 cannot write and would share its bytes with the
 * replacement character.
 */
export function identify(keys: TagKeys, type: Tier12Type, canonical: string): Identity {
    if (!TIER12_TYPES.includes(type)) throw new TypeError(`not a type with an identity: ${String(type)}`);
    if (typeof canonical !== 'string' || canonical === '') throw new RangeError('an empty canonical names nothing');
    if (/\p{Cs}/u.test(canonical)) throw new RangeError('a canonical holds a lone surrogate');
    const cls = classOf(type);
    const mac = createHmac('sha256', keys.tag);
    part(mac, TAG_SCHEMA);
    part(mac, cls);
    part(mac, canonical);
    const commitment = mac.digest('hex');
    return Object.freeze({ type, class: cls, canonical, commitment, id: commitment.slice(0, 16) });
}
