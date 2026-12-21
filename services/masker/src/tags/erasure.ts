// The keys of a name a profile leaves in clear, in the tag schema gbtag/1, each the HMAC-SHA256 under K_erase of a message docs/architecture/formats/tags.md writes
// (ek1_, ec1_; the core's columns ERASURE_KEY and PIECE_KEY, services/core/src/schema/columns.ts): what lets the core find, at a person's
// erasure, the rows that hold her name in clear, which has no tag -- the core never holds a name in clear beside an identity's id. A name's
// erasure key is an imprint of its identity's triple, the key's kind before it: one key whatever its surface, holding no id and computed from
// none. A piece's key, of a word of it, finds a surname written alone in clear as a candidate, never a lookup key, so that no word in clear is
// joined to the id an ml1_ pair names. An erasure answers as many pieces' keys for each of her names as a canonical makes at the most, and two
// erasure keys, its other writing's or a padding key the second, so that neither their number nor a key's place says how many words hers holds or
// how she is written, nor a padding key's message how long. It logs nothing: no key is ever written to a line.

import { Buffer } from 'node:buffer';
import { createHmac, type Hmac } from 'node:crypto';
import { CANONICAL_BYTES } from '../../../../packages/masker-wire/src/blobWidths.ts';
import { joinedUnspaced } from '../../../../packages/masker-wire/src/erasureText.ts';
import { TAG_SCHEMA } from '../entities.ts';
import type { Identity } from './identity.ts';
import type { TagKeys } from './keys.ts';
import { GENERATIONAL_SUFFIXES, TITLES } from './lexicon.ts';
import { canonicalName } from './normalize.ts';

/** The shortest piece that takes a key, in code points: an ml1_ component's floor. */
export const MIN_PIECE_CODE_POINTS = 3;

/** The most pieces a canonical makes: its CANONICAL_BYTES hold that many of MIN_PIECE_CODE_POINTS, a byte each at the least, a space between two. */
export const MOST_PIECES = Math.floor((CANONICAL_BYTES + 1) / (MIN_PIECE_CODE_POINTS + 1));

/** One part of the message: its length in bytes, a colon, its bytes. */
function part(mac: Hmac, text: string): void {
    const bytes = Buffer.from(text, 'utf8');
    mac.update(`${bytes.byteLength}:`);
    mac.update(bytes);
}

function refuseBlank(text: string, what: string): void {
    if (typeof text !== 'string' || text === '') throw new RangeError(`an empty ${what} names nothing`);
    if (/\p{Cs}/u.test(text)) throw new RangeError(`a ${what} holds a lone surrogate`);
}

/** The erasure key of a name's canonical: refused for an empty one, which names nothing, and for one holding a lone surrogate. */
export function erasureKey(keys: TagKeys, canonical: string): string {
    refuseBlank(canonical, 'canonical');
    const mac = createHmac('sha256', keys.erase);
    part(mac, 'ek1');
    part(mac, TAG_SCHEMA);
    part(mac, 'name');
    part(mac, canonical);
    return `ek1_${mac.digest('hex')}`;
}

/**
 * A key of an erasure key's form that no canonical gives, an identity's: a name's message with the empty canonical, then the identity's id, five parts
 * that read back as no name's four, its message as long for every name.
 */
export function erasurePaddingKey(keys: TagKeys, id: string): string {
    const mac = createHmac('sha256', keys.erase);
    part(mac, 'ek1');
    part(mac, TAG_SCHEMA);
    part(mac, 'name');
    part(mac, '');
    part(mac, id);
    return `ek1_${mac.digest('hex')}`;
}

/**
 * The erasure keys an erasure answers for a name of hers, two (NAME_ERASURE_KEYS) in the order of their values: its canonical's, and its canonical's joined
 * (joinedUnspaced), its other writing, or its identity's padding key where the two are one, so that their number tells nothing of her name.
 */
export function erasureKeysOf(keys: TagKeys, identity: Pick<Identity, 'id' | 'canonical'>): string[] {
    const joined = joinedUnspaced(identity.canonical);
    return [erasureKey(keys, identity.canonical), joined === identity.canonical ? erasurePaddingKey(keys, identity.id) : erasureKey(keys, joined)].sort();
}

/** The key of a piece, a word as piecesOfWord gives it: refused for an empty one and for one holding a lone surrogate. */
export function pieceKey(keys: TagKeys, piece: string): string {
    refuseBlank(piece, 'piece');
    const mac = createHmac('sha256', keys.erase);
    part(mac, 'ec1');
    part(mac, TAG_SCHEMA);
    part(mac, piece);
    return `ec1_${mac.digest('hex')}`;
}

/** The digits of a padding key's place, as many for each of MOST_PIECES's places. */
const PLACE_DIGITS = String(MOST_PIECES - 1).length;

/**
 * A key of a piece's form that no piece gives, the `place`th of an identity past its pieces': a piece's message with the empty piece, which no
 * word gives, then the identity's id and the place in PLACE_DIGITS digits, five parts that read back as no piece's three. Its message is as
 * long for every name and its identity's alone, so that neither the time its padding takes nor a key two lists share tells her name's length or pieces.
 */
export function paddingKey(keys: TagKeys, id: string, place: number): string {
    const mac = createHmac('sha256', keys.erase);
    part(mac, 'ec1');
    part(mac, TAG_SCHEMA);
    part(mac, '');
    part(mac, id);
    part(mac, String(place).padStart(PLACE_DIGITS, '0'));
    return `ec1_${mac.digest('hex')}`;
}

const NO_NAME: ReadonlySet<string> = new Set([...TITLES, ...GENERATIONAL_SUFFIXES]);

/** The pieces a word of a name gives: its person's canonical, each of its words of 3 code points or more and no title nor generational suffix. */
export function piecesOfWord(word: string): string[] {
    return canonicalName(word, 'PERSON').split(' ').filter((piece) => [...piece].length >= MIN_PIECE_CODE_POINTS && !NO_NAME.has(piece));
}

/** The pieces of a name's canonical, each once, in the order of its words. */
const piecesOf = (canonical: string): string[] => [...new Set(canonical.split(' ').flatMap((word) => piecesOfWord(word)))];

/**
 * The keys that hold a name, each a row may keep: its erasure keys as her erasure's handles answer them (erasureKeysOf: its canonical's and its joined writing's,
 * a padding key standing on no row) and the keys of its pieces; none of an identity of another class, which has none.
 */
export function keysHolding(keys: TagKeys, identity: Pick<Identity, 'id' | 'class' | 'canonical'>): string[] {
    return identity.class === 'name' ? [...erasureKeysOf(keys, identity), ...piecesOf(identity.canonical).map((piece) => pieceKey(keys, piece))] : [];
}

/**
 * The pieces' keys an erasure answers for a name of hers, MOST_PIECES whatever its words, in the order of their values: the keys of its pieces
 * no name before it in the call gave, which `given` takes, and its identity's padding keys, so that a piece two of her names share is no key fewer.
 */
export function erasurePieceKeys(keys: TagKeys, identity: Pick<Identity, 'id' | 'canonical'>, given: Set<string>): string[] {
    const pieces = piecesOf(identity.canonical).filter((piece) => !given.has(piece));
    for (const piece of pieces) given.add(piece);
    const padding = Array.from({ length: MOST_PIECES - pieces.length }, (_, place) => paddingKey(keys, identity.id, place));
    return [...pieces.map((piece) => pieceKey(keys, piece)), ...padding].sort();
}
