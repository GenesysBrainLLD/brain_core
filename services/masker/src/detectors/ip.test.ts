// The IP rule (detectors/ip.ts): IPv4 by its four octets of 0 to 255, IPv6 by its groups with one "::" at most; its canonical one for an
// address's every written form and two for two addresses; and none on what the shape alone does not tell -- a version, a section, a dotted
// date, a time, a MAC address, a path of a programming language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIP } from 'node:net';
import { detectIpAddresses, ipv4Canonical, ipv6Canonical } from './ip.ts';
import { modelValueCanonical } from '../pipeline/modelValues.ts';
import { assertLinear } from '../testing/cost.ts';

const read = (text: string) => detectIpAddresses(text).map((s) => [text.slice(s.start, s.end), s.canonical, s.type, s.category]);

test('@lesson an IPv4 address is four octets of 0 to 255: each read whole, its leading zeros its own value; an octet past 255 is no address', () => {
    assert.deepEqual(read('The server at 203.0.113.45 answered.'), [['203.0.113.45', 'ip4:203.0.113.45', 'IDENTIFIER', 'ip_address']]);
    assert.deepEqual(read('Gateway 192.168.001.010, then 0.0.0.0 and 255.255.255.255.'),
        [['192.168.001.010', 'ip4:192.168.1.10', 'IDENTIFIER', 'ip_address'], ['0.0.0.0', 'ip4:0.0.0.0', 'IDENTIFIER', 'ip_address'], ['255.255.255.255', 'ip4:255.255.255.255', 'IDENTIFIER', 'ip_address']]);
    for (const none of ['Host 192.168.1.256 is none.', 'Host 256.1.1.1 is none.', 'Host 1.2.3.1000 is none.', 'Host 1.2.3 is none.']) assert.deepEqual(read(none), [], none);
    assert.equal(ipv4Canonical('192.168.1.256'), undefined);
    assert.equal(ipv4Canonical('192.168.1.255'), 'ip4:192.168.1.255');
});

test('@lesson an IPv6 address by its groups, one "::" at most, an IPv4 tail: one canonical for its every form, two for two addresses', () => {
    const forms = ['2001:DB8::1', '2001:db8:0:0:0:0:0:1', '2001:0db8:0000:0000:0000:0000:0000:0001', '2001:db8::0:1'];
    for (const form of forms) assert.equal(ipv6Canonical(form), 'ip6:2001:db8:0:0:0:0:0:1', form);
    assert.equal(ipv6Canonical('::ffff:192.0.2.1'), ipv6Canonical('::ffff:c000:201'));
    assert.notEqual(ipv6Canonical('2001:db8::1'), ipv6Canonical('2001:db8::2'));
    assert.notEqual(ipv6Canonical('::ffff:192.0.2.1'), ipv4Canonical('192.0.2.1'), 'an IPv4 address and the one that maps it: two, declared');
    assert.deepEqual(read('Ping fe80::1 or 2001:db8::8a2e:370:7334.'),
        [['fe80::1', 'ip6:fe80:0:0:0:0:0:0:1', 'IDENTIFIER', 'ip_address'], ['2001:db8::8a2e:370:7334', 'ip6:2001:db8:0:0:0:8a2e:370:7334', 'IDENTIFIER', 'ip_address']]);
    for (const none of ['1::2::3', '2001:db8:0:0:0:0:0:0:1', '12345::1', 'g::1', '1:2:3:4:5:6:7']) assert.equal(ipv6Canonical(none), undefined, none);
    // A mapped IPv4 address is the IPv6 address's tail, no address of its own.
    assert.deepEqual(read('Mapped ::ffff:192.0.2.1 here.').map(([written]) => written), ['::ffff:192.0.2.1']);
});

test('@lesson what the shape does not tell is no address: a version, a section, a dotted date or a longer dotted run; a time, a MAC address, a path of names', () => {
    const controls = [
        'Upgrade to release 10.0.0.1 tonight.', 'Version 1.2.3.4 is out.', 'Build: 4.0.10.2 passed.', 'Install v10.0.0.1 first.', 'See section 1.2.3.4 of the lease.',
        `As in ${String.fromCharCode(0xa7)} 2.1.1.3, the tenant pays.`, 'Clause 3.1.2.1 applies.', 'Paid on 11.11.2026 and 2026.11.11.', 'The run 1.2.3.4.5 is a list.',
        'Meet at 12:30:45 sharp.', 'Its MAC is 00:1a:2b:3c:4d:5e.', 'Call ace::bad in the code.', 'Use std::vector here.', 'Ratio 2:1 and 10:30.',
        // An object identifier and a product's version after its slash.
        'The OID 1.3.6.1 names the internet.', 'Seen with Chrome/120.0.0.0 on Windows.',
    ];
    for (const text of controls) assert.deepEqual(read(text), [], text);
    // The permission: the same addresses in prose are read, and in a URL after its "//".
    assert.equal(read('Blocked from 10.0.0.1 and from fe80::1.').length, 2);
    assert.equal(read('Open http://10.0.0.1/admin now.').length, 1);
    // A word's slash makes a product's version, outside a URL's path; an address after another address's slash, or in a URL's path, is
    // read.
    for (const [text, written] of [['DNS 8.8.8.8/8.8.4.4 here.', ['8.8.8.8', '8.8.4.4']], ['Range 10.0.0.1/10.0.0.255 today.', ['10.0.0.1', '10.0.0.255']],
        ['IP/netmask 192.168.1.10/255.255.255.0', ['192.168.1.10', '255.255.255.0']], ['Go to https://example.com/redirect/10.0.0.1 now.', ['10.0.0.1']],
        ['Mount smb://server/10.0.0.5/share today.', ['10.0.0.5']], ['See https://example.com and Chrome/120.0.0.0 too.', []]] as const) {
        assert.deepEqual(read(text).map(([address]) => address), written, text);
    }
});

test('the IP rule reads 18,000 characters of dotted numbers, of hexadecimal groups and colons in time linear in them', () => {
    // A pattern that asked for two colons inside a run of them tried every split of a long one: the run is read once, its colons
    // counted after.
    const fill = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    for (const [name, make] of [['colons and groups', fill('a1:')], ['colons alone', fill(':')], ['dotted quads', fill('10.0.0.1 ')],
        ['a dotted run', fill('1.')], ['addresses', fill('2001:db8::1 ')],
        // Both kinds: each IPv4 address asked of the IPv6 runs would cost their product, where one sweep reads them.
        ['both kinds', fill('::1 1.1.1.1\n')],
        // A word's slash before each, inside a URL's path and outside one: the text read once, in one sweep.
        ['versions after a word\'s slash', fill('a/1.1.1.1 ')], ['addresses in a URL\'s path', fill('http://x/1.1.1.1/')]] as const) {
        assertLinear(name, detectIpAddresses, make, 18_000, 100);
    }
});

test('@lesson an IPv6 address\'s dotted part is its last 32 bits alone, never at the end of the half before "::": forms node:net refuses are none, by the rule and by the model\'s key', () => {
    // A dotted part taken at the end of either half of "::" would key "192.0.2.1::1", which node:net refuses, as "c000:201::1", one
    // identity with it, the round trip giving one address back for the other.
    for (const none of ['192.0.2.1::1', '192.0.2.1::', '1.2.3.4::5.6.7.8', '::ffff:1.2.3.004', '1:2:3:4:5:6:7:1.2.3.4']) {
        assert.equal(isIP(none), 0, `node:net refuses ${none}`);
        assert.equal(ipv6Canonical(none), undefined, none);
        assert.doesNotMatch(modelValueCanonical('ip_address', none), /^ip6:/u, none);
    }
    assert.notEqual(modelValueCanonical('ip_address', '192.0.2.1::1'), modelValueCanonical('ip_address', 'c000:201::1'));
    // Over such a text the rule reads the IPv4 address before the colons and the IPv6 address apart: two identities.
    assert.deepEqual(read('Endpoints 192.0.2.1::1 and c000:201::1 are configured.'),
        [['192.0.2.1', 'ip4:192.0.2.1', 'IDENTIFIER', 'ip_address'], ['c000:201::1', 'ip6:c000:201:0:0:0:0:0:1', 'IDENTIFIER', 'ip_address']]);
    // The positive controls: a mapped address in its two forms, an address compressed and written whole, each one canonical.
    assert.equal(ipv6Canonical('::ffff:192.0.2.1'), ipv6Canonical('::ffff:c000:201'));
    assert.equal(ipv6Canonical('2001:db8::1'), ipv6Canonical('2001:db8:0:0:0:0:0:1'));
    assert.equal(ipv6Canonical('::1.2.3.4'), 'ip6:0:0:0:0:0:0:102:304');
});

/** A deterministic source of numbers (mulberry32), so that a failing candidate is the same at every run. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

test('@lesson the IPv6 canonical against node:net: over generated candidates it takes no form node:net refuses, and every valid address that holds a digit, one canonical for one address', () => {
    const random = seeded(1621);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!;
    const groupText = (g: number) => {
        const h = g.toString(16);
        const padded = '0'.repeat(Math.floor(random() * (5 - h.length))) + h;
        return random() < 0.5 ? padded.toUpperCase() : padded;
    };
    const octetsOf = (hi: number, lo: number) => [hi >> 8, hi & 255, lo >> 8, lo & 255];
    /** An address's eight groups written one valid way: some as a dotted tail, one run of zero groups or none as "::". */
    const written = (groups: readonly number[]): string => {
        const dotted = random() < 0.3;
        const hexed = (dotted ? groups.slice(0, 6) : groups).map(groupText);
        const tail = dotted ? octetsOf(groups[6]!, groups[7]!).join('.') : undefined;
        const zeroRuns: Array<[number, number]> = [];
        for (let i = 0; i < hexed.length; i++) {
            if (groups[i] !== 0) continue;
            let j = i;
            while (j < hexed.length && groups[j] === 0) j++;
            zeroRuns.push([i, j]);
            i = j;
        }
        const parts = tail === undefined ? hexed : [...hexed, tail];
        if (zeroRuns.length === 0 || random() < 0.3) return parts.join(':');
        const [from, to] = pick(zeroRuns);
        return `${parts.slice(0, from).join(':')}::${parts.slice(to).join(':')}`;
    };
    /** A candidate made invalid one way, as a writer or a reading can: a dotted part before "::", two of them, a group too long, an octet past 255 or with a leading zero, a group too many or too few. */
    const broken = (groups: readonly number[]): string => {
        const quad = octetsOf(groups[0]!, groups[1]!).join('.');
        switch (Math.floor(random() * 8)) {
            case 0: return `${quad}::${groups.slice(2, 2 + Math.floor(random() * 5)).map(groupText).join(':')}`;
            case 1: return `${groups.slice(0, 2).map(groupText).join(':')}::${groups[2]!.toString(16)}::${groups[3]!.toString(16)}`;
            case 2: return `${groups.slice(0, 7).map(groupText).join(':')}:1${groups[7]!.toString(16).padStart(4, '0')}`;
            case 3: return `::ffff:${quad.split('.').map((o, i) => (i === 3 ? `0${o}` : o)).join('.')}`;
            case 4: return `::ffff:${quad.split('.').map((o, i) => (i === 2 ? String(256 + Number(o)) : o)).join('.')}`;
            case 5: return [...groups, groups[0]!].map(groupText).join(':');
            case 6: return groups.slice(0, 7).map(groupText).join(':');
            default: return `${groups.slice(0, 3).map(groupText).join(':')}:${quad}:${groups.slice(5, 8).map(groupText).join(':')}`;
        }
    };
    // The canonical of an address's eight groups: one string for one address, two for two.
    const canonicalOf = (groups: readonly number[]) => `ip6:${groups.map((g) => g.toString(16)).join(':')}`;
    const disagreements: string[] = [];
    let valid = 0;
    let refused = 0;
    for (let trial = 0; trial < 3000; trial++) {
        const groups = Array.from({ length: 8 }, () => (random() < 0.4 ? 0 : random() < 0.5 ? Math.floor(random() * 16) : Math.floor(random() * 65536)));
        // Each candidate taken by the canonical exactly where node:net takes it, a digit in it.
        for (const candidate of [written(groups), written(groups), broken(groups)]) {
            if (!/[0-9]/.test(candidate)) continue;
            const node = isIP(candidate) === 6;
            const canonical = ipv6Canonical(candidate);
            if (node !== (canonical !== undefined) && disagreements.length < 5) disagreements.push(`${candidate}: node:net ${node}, the canonical ${canonical}`);
            if (node) valid++;
            else refused++;
        }
        // Each valid form of the address keyed by the canonical of its groups.
        for (const form of [written(groups), written(groups)]) {
            if (/[0-9]/.test(form) && ipv6Canonical(form) !== canonicalOf(groups) && disagreements.length < 5) disagreements.push(`${form}: ${ipv6Canonical(form)}, not ${canonicalOf(groups)}`);
        }
    }
    assert.ok(valid > 3000 && refused > 1000, `${valid} valid, ${refused} refused`);
    assert.deepEqual(disagreements, [], disagreements.join('\n'));
});
