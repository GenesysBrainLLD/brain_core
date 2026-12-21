// The addresses a client's metadata may be fetched from (addresses.ts): every sample of the probe refused by its class, and an address
// of each other block of REFUSED_IPV4 and REFUSED_IPV6 too; global unicast addresses of both families admitted beside them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refusedAddress } from './addresses.ts';

/** The probe's samples: each address, and its class as addresses.ts names it. */
const PROBE: ReadonlyArray<readonly [string, string]> = [
    ['0.0.0.0', 'this network'], ['0.1.2.3', 'this network'], ['127.0.0.1', 'loopback'], ['::1', 'loopback'],
    ['::ffff:127.0.0.1', 'an IPv4 address mapped'], ['::ffff:169.254.169.254', 'an IPv4 address mapped'],
    ['::127.0.0.1', 'an IPv4 address compatible, deprecated'],
    ['64:ff9b::7f00:1', 'NAT64'], ['64:ff9b::a9fe:a9fe', 'NAT64'], ['64:ff9b:1::a9fe:a9fe', 'NAT64, local use'],
    ['2002:7f00:1::1', '6to4'], ['2002:a9fe:a9fe::1', '6to4'], ['2001:0:4136:e378:8000:63bf:3fff:fdd2', 'Teredo'],
    ['100::1', 'discard-only'], ['198.18.0.1', 'benchmarking'], ['192.0.0.170', 'IETF protocol assignments'],
    ['240.0.0.1', 'reserved, the limited broadcast among them'], ['255.255.255.255', 'reserved, the limited broadcast among them'],
    ['::', 'unspecified'], ['169.254.169.254', 'link-local'], ['100.64.0.1', 'shared address space'], ['fd00::1', 'unique local'], ['fe80::1', 'link-local'],
];

test("every sample of the probe is refused by its class, its embedded IPv4 or not, and the probe's global sample is admitted beside them", () => {
    assert.deepEqual(PROBE.map(([address]) => [address, refusedAddress(address)]), PROBE.map(([address, name]) => [address, name]));
    assert.equal(refusedAddress('93.184.215.14'), null, 'the control: the probe\'s global address');
});

test('the probe\'s blocks, each refused; the private, documentation and multicast blocks of both families too', () => {
    for (const address of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '192.0.2.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '239.255.255.255',
        '192.88.99.1', '192.31.196.1', '192.52.193.1', '192.175.48.1', '2001:db8::1', '3fff::1', 'ff02::1', 'fe80::1%lo0', '::ffff:8.8.8.8', '64:ff9b::808:808', '5f00::1',
        '2001:2::1', '2620:4f:8000::1']) {
        assert.notEqual(refusedAddress(address), null, address);
    }
    // Outside 2000::/3, whatever the registry calls it, refused.
    assert.equal(refusedAddress('4000::1'), 'outside the global unicast space');
    assert.equal(refusedAddress('not an address'), 'no address');
});

test('global unicast addresses are admitted: IPv4 outside every block, IPv6 inside 2000::/3 outside every block, written in any form', () => {
    for (const address of ['8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '223.255.255.255', '2606:4700:4700::1111',
        '2a00:1450:4001:80b::200e', '2001:4860:4860::8888', '2001:4860:4860:0000:0000:0000:0000:8888', '2001:200::1']) {
        assert.equal(refusedAddress(address), null, address);
    }
});
