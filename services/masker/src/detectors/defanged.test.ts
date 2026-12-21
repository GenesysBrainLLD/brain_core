// The defanged indicators of a threat report -- an IP address or a host with a dot in brackets, "192.0.2[.]1", "evil-example[.]com" --:
// read whole by the IP rule and the domain rule, each defanged form an identity of its own, apart from the plain form, so that the round
// trip gives it back defanged and never live. The model reads them in part: left to it, their last octet or their top-level domain would
// stand in clear.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeMasked, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { mask } from '../pipeline/mask.ts';
import { modelValueCanonical } from '../pipeline/modelValues.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { detectDomains, domainKey } from './domain.ts';
import { detectEmails } from './email.ts';
import { detectIpAddresses, ipv4Canonical } from './ip.ts';

const read = (detect: (text: string) => ReadonlyArray<{ start: number; end: number; canonical?: string }>, text: string) =>
    detect(text).map((s) => [text.slice(s.start, s.end), s.canonical]);

test('@lesson a defanged IP address or host is read whole by its rule, its defanged dots kept in its key', () => {
    assert.deepEqual(read(detectIpAddresses, 'C2 at 192.0.2[.]1, then 1[.]2[.]3[.]4.'), [['192.0.2[.]1', 'ip4:192.0.2[.]1'], ['1[.]2[.]3[.]4', 'ip4:1[.]2[.]3[.]4']]);
    assert.deepEqual(read(detectDomains, 'Beacons to evil-example[.]com and www[.]evil[.]co[.]uk, hxxp://bad-host[.]net/x'),
        [['evil-example[.]com', 'evil-example[.]com'], ['www[.]evil[.]co[.]uk', 'www[.]evil[.]co[.]uk'], ['bad-host[.]net', 'bad-host[.]net']]);
    // The model's reading of them is keyed as the rule keys them.
    assert.equal(modelValueCanonical('ip_address', '192.0.2[.]1'), ipv4Canonical('192.0.2[.]1'));
    assert.equal(modelValueCanonical('domain', 'Evil-Example[.]COM'), domainKey('evil-example[.]com')!.canonical);
    // The controls: a longer defanged run is no address, nor a version's; a plain form is read and keyed plain.
    assert.deepEqual(detectIpAddresses('1[.]2[.]3[.]4[.]5 and version 10[.]0[.]0[.]1'), []);
    assert.deepEqual(read(detectIpAddresses, 'Plain 192.0.2.1.'), [['192.0.2.1', 'ip4:192.0.2.1']]);
    assert.deepEqual(read(detectDomains, 'Plain evil-example.com.'), [['evil-example.com', 'evil-example.com']]);
});

test('@lesson a defanged indicator and its plain form are two identities: the keys apart, whatever the case or the octets\' zeros of the plain form', () => {
    for (const [plain, defanged] of [['192.0.2.1', '192.0.2[.]1'], ['192.0.2.1', '192[.]0[.]2[.]1'], ['10.0.0.1', '10.0.0[.]1']]) {
        assert.notEqual(ipv4Canonical(plain!), ipv4Canonical(defanged!), defanged);
        assert.notEqual(modelValueCanonical('ip_address', plain!), modelValueCanonical('ip_address', defanged!), defanged);
    }
    for (const [plain, defanged] of [['evil-example.com', 'evil-example[.]com'], ['EVIL-EXAMPLE.COM', 'evil-example[.]com'], ['www.evil.co.uk', 'www[.]evil.co.uk']]) {
        assert.notEqual(domainKey(plain!)!.canonical, domainKey(defanged!)!.canonical, defanged);
        assert.notEqual(modelValueCanonical('domain', plain!), modelValueCanonical('domain', defanged!), defanged);
    }
});

test('@lesson a report\'s defanged indicators beside the plain ones, through mask() with the model reading them in part: each masked whole, the defanged and the plain two identities, the round trip byte for byte', async () => {
    const text = 'Indicators: 192.0.2[.]1 and evil-example[.]com (defanged). Seen live: 192.0.2.1 and evil-example.com.';
    // The model's readings in part: the address without its last octet, the host without its top-level domain.
    const readings: DoubleName[] = [
        { surface: '192.0.2', category: 'ip_address', score: 0.91 }, { surface: 'evil-example', category: 'domain', score: 0.95 },
    ];
    const result = await mask(text, {
        keys: TEST_KEYS, ner: nerDouble({ names: readings }), findNames: (port, t, s) => detectWindowed(port, t, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN,
        rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
    }, new AbortController().signal);
    const tags = parseTags(result.masked).filter((t) => t.kind === 'tier12');
    const ofType = (type: string) => tags.filter((t) => t.type === type).map((t) => result.masked.slice(t.start, t.end));
    for (const clear of ['192.0.2', 'evil-example', '[.]1', '[.]com']) assert.ok(!result.masked.includes(clear), `${clear} masked`);
    const [ips, hosts] = [ofType('IDENTIFIER'), ofType('DOMAIN')];
    assert.deepEqual([ips.length, hosts.length], [2, 2], result.masked);
    assert.notEqual(ips[0], ips[1], 'the defanged address and the live one: two identities');
    assert.notEqual(hosts[0], hosts[1], 'the defanged host and the live one: two identities');
    const decoded = decodeMasked(result.masked, (tag: ParsedTag) => (tag.kind === 'tier12' ? result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined : undefined));
    assert.equal(decoded, text, 'the round trip, byte for byte: the defanged given back defanged');
});

test('@lesson a defanged e-mail address is read whole by the e-mail rule, keyed apart from the live address, its local part never left in clear where the model read the address in part', async () => {
    // Were the e-mail rule to read no address whose dot is defanged, the domain rule would read the defanged host, and its span would beat
    // the model's reading of "support@paypa1": a role mailbox's local part would stand in clear.
    assert.deepEqual(read(detectEmails, 'Phishing sender: support@paypa1-secure[.]com (blocked).'), [['support@paypa1-secure[.]com', 'support@paypa1-secure[.]com']]);
    assert.deepEqual(read(detectEmails, 'Live: support@paypa1-secure.com.'), [['support@paypa1-secure.com', 'support@paypa1-secure.com']]);
    assert.notEqual(modelValueCanonical('email', 'support@paypa1-secure[.]com'), modelValueCanonical('email', 'support@paypa1-secure.com'));
    assert.equal(modelValueCanonical('email', 'Support@Paypa1-Secure[.]COM'), 'support@paypa1-secure[.]com');
    // A defanged address with its port is keyed as the rule keys the address.
    assert.equal(modelValueCanonical('ip_address', '192.0.2[.]1:8080'), ipv4Canonical('192.0.2[.]1'));
    // Through mask(), the model reading the defanged address in part, as the pinned model did; the live address beside it.
    const text = 'Phishing sender: support@paypa1-secure[.]com (blocked). Seen live: support@paypa1-secure.com today.';
    const readings: DoubleName[] = [{ surface: 'support@paypa1', category: 'email', score: 0.91 }];
    const result = await mask(text, {
        keys: TEST_KEYS, ner: nerDouble({ names: readings }), findNames: (port, t, s) => detectWindowed(port, t, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN,
        rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
    }, new AbortController().signal);
    for (const clear of ['support', 'paypa1']) assert.ok(!result.masked.includes(clear), `${clear} masked: ${result.masked}`);
    const emails = parseTags(result.masked).filter((t) => t.kind === 'tier12' && t.type === 'EMAIL').map((t) => result.masked.slice(t.start, t.end));
    assert.equal(emails.length, 2, result.masked);
    assert.notEqual(emails[0], emails[1], 'the defanged address and the live one: two identities');
    const decoded = decodeMasked(result.masked, (tag: ParsedTag) => (tag.kind === 'tier12' ? result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined : undefined));
    assert.equal(decoded, text, 'the round trip, byte for byte: the defanged address given back defanged');
});

test('@lesson an address followed by a defanged full stop is read as the address, and a defanged local part is read whole, keyed apart from the live one: the local part never in clear', async () => {
    // Read to the bracket, "x@host.tld[.]" would be no address, the domain rule's span over the host would evict the model's reading, and
    // the local part -- a person's name -- would stand in clear; read back only over its last segment, "anna[.]kowalczyk@..." would leave
    // "anna" in clear, its span evicting the model's reading of the name.
    assert.deepEqual(read(detectEmails, 'Contact: anna.kowalczyk@example.org[.]'), [['anna.kowalczyk@example.org', 'anna.kowalczyk@example.org']]);
    assert.deepEqual(read(detectEmails, 'IOC: mallory@evil-corp[.]com[.] (sender).'), [['mallory@evil-corp[.]com', 'mallory@evil-corp[.]com']]);
    assert.deepEqual(read(detectEmails, 'Sender mallory@evil-corp.com[.]x, then nothing.'), [['mallory@evil-corp.com', 'mallory@evil-corp.com']]);
    assert.deepEqual(read(detectEmails, 'IOC: anna[.]kowalczyk@evil-example[.]com'), [['anna[.]kowalczyk@evil-example[.]com', 'anna[.]kowalczyk@evil-example[.]com']]);
    assert.notEqual(modelValueCanonical('email', 'anna[.]kowalczyk@evil-example[.]com'), modelValueCanonical('email', 'anna.kowalczyk@evil-example.com'));
    assert.equal(modelValueCanonical('email', 'Anna[.]Kowalczyk@Evil-Example[.]com'), 'anna[.]kowalczyk@evil-example[.]com');
    // Through mask(), the model reading the live address whole, as the pinned model does at 1.000, and the defanged name as a person.
    for (const [text, readings] of [
        ['Contact: anna.kowalczyk@example.org[.]', [{ surface: 'anna.kowalczyk@example.org', category: 'email', score: 1 }]],
        ['IOC: anna[.]kowalczyk@evil-example[.]com seen.', [{ surface: 'anna[.]kowalczyk', category: 'person', score: 0.72 }]],
    ] as ReadonlyArray<readonly [string, DoubleName[]]>) {
        const result = await mask(text, {
            keys: TEST_KEYS, ner: nerDouble({ names: readings }), findNames: (port, t, s) => detectWindowed(port, t, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN,
            rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
        }, new AbortController().signal);
        for (const clear of ['anna', 'kowalczyk']) assert.ok(!result.masked.includes(clear), `${clear} masked: ${result.masked}`);
        const decoded = decodeMasked(result.masked, (tag: ParsedTag) => (tag.kind === 'tier12' ? result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined : undefined));
        assert.equal(decoded, text, 'the round trip, byte for byte');
    }
});
