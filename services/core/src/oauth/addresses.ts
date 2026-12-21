// The addresses the authorization server's fetch of a client's metadata document may connect to (the Client ID Metadata Document
// draft, 8.6, after RFC 6890): globally reachable unicast addresses alone, by a list of our own of the IANA special-purpose
// registries, never a library's notion of "global" -- which takes NAT64, 6to4 and an IPv4-compatible address for global, and where a
// gateway translates them they reach an internal IPv4 address. One address the name resolves to that is not admitted refuses the
// fetch, whichever the connection would have taken.
//
// IPv4: every block of the special-purpose registry is refused, this network among them (a connection to 0.0.0.0 reaches a listener
// on the loopback), and so are multicast and the registry's anycast blocks, unicast to none. IPv6 THE OTHER WAY ROUND: only the global
// unicast space, 2000::/3, is admitted, and inside it the registry's blocks are refused; everything else is refused as outside it,
// named where the registry names it, an IPv4-compatible address (::/96, deprecated by RFC 4291) by a name of our own.

import { isIPv4, isIPv6 } from 'node:net';

/** A block of addresses: its first address, its prefix's length in bits, and what the registry calls it. */
type Block = { readonly bytes: Uint8Array; readonly length: number; readonly name: string };

/** An IPv4 address's four bytes, or null for no dotted IPv4 address. */
function ipv4Bytes(text: string): Uint8Array | null {
    if (!isIPv4(text)) return null;
    return Uint8Array.from(text.split('.').map(Number));
}

/**
 * An IPv6 address's sixteen bytes, or null for no IPv6 address: its zone set aside, written as a URL writes it -- the groups in
 * lowercase hex, an embedded IPv4 address as two of them --, then expanded.
 */
function ipv6Bytes(text: string): Uint8Array | null {
    const address = text.split('%')[0] as string;
    if (!isIPv6(address)) return null;
    let canonical: string;
    try {
        canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
    } catch {
        return null;
    }
    const [head, tail] = canonical.includes('::') ? canonical.split('::') as [string, string] : [canonical, null];
    const words = (part: string): number[] => (part === '' ? [] : part.split(':').map((group) => parseInt(group, 16)));
    const front = words(head);
    const back = tail === null ? [] : words(tail);
    const all = tail === null ? front : [...front, ...new Array<number>(8 - front.length - back.length).fill(0), ...back];
    if (all.length !== 8 || all.some((word) => !Number.isInteger(word) || word < 0 || word > 0xffff)) return null;
    const bytes = new Uint8Array(16);
    all.forEach((word, i) => { bytes[2 * i] = word >> 8; bytes[2 * i + 1] = word & 0xff; });
    return bytes;
}

const block = (prefix: string, length: number, name: string): Block => {
    const bytes = ipv4Bytes(prefix) ?? ipv6Bytes(prefix);
    if (bytes === null) throw new TypeError(`${prefix} is no address`);
    return { bytes, length, name };
};

/** Whether `bytes` fall in `b`: their first `b.length` bits are its own. */
function within(bytes: Uint8Array, b: Block): boolean {
    if (bytes.length !== b.bytes.length) return false;
    for (let bit = 0; bit < b.length; bit++) {
        const mask = 0x80 >> (bit % 8);
        if ((bytes[bit >> 3]! & mask) !== (b.bytes[bit >> 3]! & mask)) return false;
    }
    return true;
}

/** The IPv4 blocks refused: the special-purpose registry's, multicast, and the registry's anycast. */
export const REFUSED_IPV4: readonly Block[] = Object.freeze([
    block('0.0.0.0', 8, 'this network'),
    block('10.0.0.0', 8, 'private use'),
    block('100.64.0.0', 10, 'shared address space'),
    block('127.0.0.0', 8, 'loopback'),
    block('169.254.0.0', 16, 'link-local'),
    block('172.16.0.0', 12, 'private use'),
    block('192.0.0.0', 24, 'IETF protocol assignments'),
    block('192.0.2.0', 24, 'documentation'),
    block('192.31.196.0', 24, 'AS112 anycast'),
    block('192.52.193.0', 24, 'AMT anycast'),
    block('192.88.99.0', 24, '6to4 relay anycast, deprecated'),
    block('192.168.0.0', 16, 'private use'),
    block('192.175.48.0', 24, 'AS112 anycast'),
    block('198.18.0.0', 15, 'benchmarking'),
    block('198.51.100.0', 24, 'documentation'),
    block('203.0.113.0', 24, 'documentation'),
    block('224.0.0.0', 4, 'multicast'),
    block('240.0.0.0', 4, 'reserved, the limited broadcast among them'),
]);

/** The IPv6 blocks refused by name, the most specific first; anything else outside GLOBAL_UNICAST is refused as outside it. */
export const REFUSED_IPV6: readonly Block[] = Object.freeze([
    block('::', 128, 'unspecified'),
    block('::1', 128, 'loopback'),
    block('::ffff:0:0', 96, 'an IPv4 address mapped'),
    block('::', 96, 'an IPv4 address compatible, deprecated'),
    block('64:ff9b::', 96, 'NAT64'),
    block('64:ff9b:1::', 48, 'NAT64, local use'),
    block('100::', 64, 'discard-only'),
    block('2001::', 32, 'Teredo'),
    block('2001::', 23, 'IETF protocol assignments'),
    block('2001:db8::', 32, 'documentation'),
    block('2002::', 16, '6to4'),
    block('2620:4f:8000::', 48, 'AS112 anycast'),
    block('3fff::', 20, 'documentation'),
    block('5f00::', 16, 'segment routing SIDs'),
    block('fc00::', 7, 'unique local'),
    block('fe80::', 10, 'link-local'),
    block('ff00::', 8, 'multicast'),
]);

/** IPv6's global unicast space, the only one admitted. */
export const GLOBAL_UNICAST = block('2000::', 3, 'global unicast');

/**
 * Why the fetch may not connect to `address`: the block it falls in, by the registry's name, or that it is outside IPv6's global
 * unicast; or that it is no address at all. Null for an address admitted.
 */
export function refusedAddress(address: string): string | null {
    const v4 = ipv4Bytes(address);
    if (v4 !== null) return REFUSED_IPV4.find((b) => within(v4, b))?.name ?? null;
    const v6 = ipv6Bytes(address);
    if (v6 === null) return 'no address';
    const named = REFUSED_IPV6.find((b) => within(v6, b));
    if (named !== undefined) return named.name;
    return within(v6, GLOBAL_UNICAST) ? null : 'outside the global unicast space';
}
