// The IP address, a rule with its check: an IPv4 address is four decimal octets of 0 to 255 joined by dots; an IPv6 address eight groups
// of one to four hexadecimal digits joined by colons, one run of zero groups written "::" at most, its last two groups an IPv4 address where
// the whole address ends with one, never the half before "::" (RFC 4291, section 2.2). Each is an IDENTIFIER of the category ip_address, its
// canonical one for an address in every form it is written in and two for two addresses, by its octets' or its groups' values
// ("192.168.001.010" is 192.168.1.10, "2001:DB8::1" 2001:db8:0:0:0:0:0:1); an IPv4 address and the IPv6 address that maps it are two
// identities, a declared limit; a defanged dot ("192.0.2[.]1") stays in the address's key, apart from the plain address's. Four numbers
// joined by dots are a version or a section as often as an address: a dotted quad after a word that names a version, a build or a part of
// a document is none, nor one glued to a letter ("v10.0.0.1"), inside a longer dotted run, or after a word's slash outside a URL's path
// ("Chrome/120.0.0.0"; "router/192.168.0.1" too, a declared limit). A run of colons and hexadecimal groups is an IPv6 address only whole
// and with a digit: no time ("12:30:45"), MAC address ("00:1a:2b:3c:4d:5e") or path of hexadecimal names ("ace::bad").

import type { DetectorSpan } from './types.ts';

/** The words before a dotted quad that make it a version, a build or a part of a document, in any case, a dot or a colon after them. */
const NOT_AN_ADDRESS = /(?:^|[^\p{L}\p{N}])(?:v|ver|version|versions|release|releases|build|builds|rev|revision|firmware|patch|update|section|sections|sec|clause|clauses|chapter|chapters|paragraph|paragraphs|para|article|articles|art|figure|figures|fig|table|tables|item|items|rule|rules|step|steps|appendix|annex|part|parts|no|oid)[.:]?\s*$|\u00A7\s*$/iu;
/** How far back the word before a dotted quad is read. */
const BEFORE = 24;

/** Four dotted octets standing alone, each dot written or defanged: no letter, digit, underscore or dot before them, and none after. */
/** A dot of an IPv4 address, written or defanged in brackets, as a threat report writes an indicator it does not mean to be followed. */
const DOT = String.raw`(?:\.|\[\.\])`;
const IPV4 = new RegExp(String.raw`(?<![\p{L}\p{N}_.])(?<!\[\.\])(\d{1,3})${DOT}(\d{1,3})${DOT}(\d{1,3})${DOT}(\d{1,3})(?![\p{L}\p{N}_]|${DOT}\d)`, 'gu');
const LETTER = /\p{L}/u;
const BLANK = /\s/u;
/**
 * A run an IPv6 address may be: hexadecimal digits, colons and the dots of an IPv4 tail, read whole and once, its colons counted after; a
 * pattern that asked for two colons inside the run tried every split of a long one.
 */
const IPV6_RUN = /(?<![\p{L}\p{N}_:.])[0-9A-Fa-f:.]+/gu;

/** The values of four octets, or undefined where one passes 255. */
function octets(parts: readonly string[]): number[] | undefined {
    const values = parts.map(Number);
    return values.every((v) => v <= 255) ? values : undefined;
}

/**
 * The canonical of an IPv4 address written as four dotted octets, or undefined where it is none: its octets' values, each dot as written --
 * a defanged one, "[.]", kept in its place, so that "192.0.2[.]1" is an identity apart from "192.0.2.1" and the round trip gives it back
 * defanged, never live.
 */
export function ipv4Canonical(written: string): string | undefined {
    const dots = written.match(/\.|\[\.\]/g) ?? [];
    const parts = written.split(/\.|\[\.\]/);
    if (parts.length !== 4 || dots.length !== 3 || !parts.every((p) => /^\d{1,3}$/.test(p))) return undefined;
    const values = octets(parts);
    return values === undefined ? undefined : `ip4:${values.map((v, i) => `${i === 0 ? '' : dots[i - 1]}${v}`).join('')}`;
}

/**
 * The eight groups of an IPv6 address as written, or undefined where it is none. Its dotted part is the address's last 32 bits alone, at
 * the end of the whole address (RFC 4291, section 2.2), never of the half before "::": "192.0.2.1::1", which node:net refuses, is none,
 * never one identity with "c000:201::1". Its octets are written as node:net reads them, with no leading zero: "::ffff:1.2.3.004" is none.
 */
function ipv6Groups(written: string): number[] | undefined {
    if (!/[0-9]/.test(written)) return undefined;
    const halves = written.split('::');
    if (halves.length > 2) return undefined;
    const groupsOf = (half: string, last: boolean): number[] | undefined => {
        if (half === '') return [];
        const parts = half.split(':');
        const out: number[] = [];
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i]!;
            if (i === parts.length - 1 && part.includes('.')) {
                if (!last) return undefined;
                const four = part.split('.');
                if (four.length !== 4 || !four.every((p) => /^(?:0|[1-9]\d{0,2})$/.test(p))) return undefined;
                const values = octets(four);
                if (values === undefined) return undefined;
                out.push(values[0]! * 256 + values[1]!, values[2]! * 256 + values[3]!);
            } else if (/^[0-9A-Fa-f]{1,4}$/.test(part)) {
                out.push(parseInt(part, 16));
            } else {
                return undefined;
            }
        }
        return out;
    };
    const head = groupsOf(halves[0]!, halves.length === 1);
    const tail = halves.length === 2 ? groupsOf(halves[1]!, true) : [];
    if (head === undefined || tail === undefined) return undefined;
    if (halves.length === 1) return head.length === 8 ? head : undefined;
    const zeros = 8 - head.length - tail.length;
    return zeros >= 1 ? [...head, ...new Array<number>(zeros).fill(0), ...tail] : undefined;
}

/** The canonical of an IPv6 address as written, or undefined where it is none. */
export function ipv6Canonical(written: string): string | undefined {
    const groups = ipv6Groups(written);
    return groups === undefined ? undefined : `ip6:${groups.map((g) => g.toString(16)).join(':')}`;
}

export function detectIpAddresses(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    // A dotted quad after a word's slash is a product's version -- "Chrome/120.0.0.0", "OPR/106.0.0.0" --, but in a URL's path, the run
    // of non-blank characters after a "://" -- "https://example.com/redirect/10.0.0.1" --; after another address's slash, "8.8.8.8/8.8.4.4",
    // and after a URL's "//", it is read. The text read once, in the matches' order: where the run of the last one starts, where its last
    // "://" stands.
    let swept = 0;
    let run = 0;
    let scheme = -1;
    const inAUrlsPath = (at: number): boolean => {
        for (; swept < at; swept++) {
            if (BLANK.test(text[swept]!)) run = swept + 1;
            else if (text[swept] === ':' && text.startsWith('//', swept + 1)) scheme = swept;
        }
        return scheme >= run;
    };
    for (const m of text.matchAll(IPV4)) {
        if (text[m.index - 1] === '/' && m.index >= 2 && LETTER.test(text[m.index - 2]!) && !inAUrlsPath(m.index)) continue;
        const canonical = ipv4Canonical(m[0]);
        if (canonical === undefined) continue;
        if (NOT_AN_ADDRESS.test(text.slice(Math.max(0, m.index - BEFORE), m.index))) continue;
        spans.push({ start: m.index, end: m.index + m[0].length, type: 'IDENTIFIER', detector: 'ip', category: 'ip_address', canonical });
    }
    const v6: DetectorSpan[] = [];
    for (const m of text.matchAll(IPV6_RUN)) {
        if (m[0].indexOf(':') === m[0].lastIndexOf(':')) continue;
        // A sentence's closing mark after the address is not part of it.
        let written = m[0];
        while (written.endsWith('.')) written = written.slice(0, -1);
        if (written.endsWith(':') && !written.endsWith('::')) continue;
        const end = m.index + written.length;
        if (end < text.length && /[\p{L}\p{N}_]/u.test(text[end]!)) continue;
        const canonical = ipv6Canonical(written);
        if (canonical === undefined) continue;
        v6.push({ start: m.index, end, type: 'IDENTIFIER', detector: 'ip', category: 'ip_address', canonical });
    }
    // An IPv4 address an IPv6 address ends with is its tail, no address of its own: both read in the text's order, the IPv6 runs apart
    // from one another, so one sweep finds each tail's run, where asking every run would cost a text of both kinds their product.
    const tails: DetectorSpan[] = [];
    let j = 0;
    for (const s of spans) {
        while (j < v6.length && v6[j]!.end <= s.start) j++;
        const run = v6[j];
        if (run === undefined || !(run.start <= s.start && s.end <= run.end)) tails.push(s);
    }
    return [...tails, ...v6].sort((a, b) => a.start - b.start);
}
