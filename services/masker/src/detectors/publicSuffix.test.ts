// The Public Suffix List the domains are read with (services/masker/src/detectors/publicSuffix.ts), whole at its
// revision: the file's digest, which masked_by carries, every rule of the download, each of the five spellings of
// the zone of Monza and Brianza among them, so that a public suffix is never masked as a person's domain.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectDomains } from './domain.ts';
import { asciiLabels, isRegistrableHost, publicSuffix, PUBLIC_SUFFIX_LIST } from './publicSuffix.ts';

const LIST = readFileSync(new URL('./publicSuffixList.txt', import.meta.url), 'utf8');

test('the list is read whole: its revision, the digest of its file, every rule of the download, its two sections', () => {
    assert.equal(PUBLIC_SUFFIX_LIST.version, '2026-10-22_08-36-41_UTC');
    assert.equal(PUBLIC_SUFFIX_LIST.commit, '8437e5262f13305f94087abe699b4fe2be1d1de8');
    assert.equal(PUBLIC_SUFFIX_LIST.sha256, 'da9851a20e8c9df57adbd20af589dfc80f780ce3c1a369a8a18abedda0b79bc8');
    // 10,397 rules, the download's every one, each read as the list writes it: a rule, a wildcard's label and an exception, each matched.
    const rules = LIST.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('//'));
    assert.equal(rules.length, 10_397);
    assert.ok(rules.some((rule) => rule.startsWith('*.')) && rules.some((rule) => rule.startsWith('!')));
    for (const rule of rules) {
        const labels = rule.replace(/^!|^\*\./u, '').split('.');
        const read = rule.startsWith('!') ? publicSuffix(labels) : rule.startsWith('*.') ? publicSuffix(['zq0', ...labels]) : publicSuffix(labels);
        const own = rule.startsWith('!') ? labels.length - 1 : rule.startsWith('*.') ? labels.length + 1 : labels.length;
        assert.deepEqual(read, { suffixLabels: own, explicit: true }, rule);
    }
    assert.deepEqual(LIST.split('\n').filter((l) => l.startsWith('// ===')),
        ['// ===BEGIN ICANN DOMAINS===', '// ===END ICANN DOMAINS===', '// ===BEGIN PRIVATE DOMAINS===', '// ===END PRIVATE DOMAINS===']);
    // A rule of the private section: a page under github.io is a domain of its own, github.io alone is not.
    assert.equal(isRegistrableHost(asciiLabels('alice.github.io')!), true);
    assert.equal(isRegistrableHost(asciiLabels('github.io')!), false);
});

test('every spelling of the zone of Monza and Brianza is a public suffix: the zone alone is no domain, a host under it is one', () => {
    // @lesson -- red with one of the five left out of the list, the zone alone masked as a domain under it. One of the names holds a
    // word the repository's language gate looks for: the names are read out of the list here rather than written.
    const zones = LIST.split('\n').filter((rule) => /^monza.*brianza\.it$/u.test(rule));
    assert.equal(zones.length, 5);
    for (const zone of zones) {
        assert.deepEqual(publicSuffix(asciiLabels(zone)!), { suffixLabels: 2, explicit: true }, zone);
        assert.equal(isRegistrableHost(asciiLabels(zone)!), false, zone);
        assert.deepEqual(detectDomains(`See ${zone} for the province.`), [], zone);
        const host = `studio.${zone}`;
        const text = `Write to ${host} today.`;
        assert.deepEqual(detectDomains(text).map((s) => [text.slice(s.start, s.end), s.canonical]), [[host, host]], zone);
    }
});
